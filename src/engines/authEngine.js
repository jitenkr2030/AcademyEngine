/**
 * Authentication Engine
 * Core authentication and user management system
 */

const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const { getPool, getRedis } = require('../config/database');
const { 
  generateToken, 
  generateRefreshToken, 
  verifyRefreshToken,
  ValidationError,
  AuthenticationError,
  NotFoundError,
  ConflictError,
  asyncHandler
} = require('../middleware/errorHandler');

class AuthEngine {
  constructor() {
    this.pool = null;
    this.redis = null;
    this.saltRounds = 12;
  }

  async initialize() {
    try {
      this.pool = getPool();
      this.redis = getRedis();
      console.log('✅ Authentication Engine initialized');
      return true;
    } catch (error) {
      console.error('❌ Authentication Engine initialization failed:', error);
      throw error;
    }
  }

  /**
   * User Registration
   */
  async register(userData) {
    const { email, password, firstName, lastName, role = 'student', phone } = userData;

    // Validation
    if (!email || !password || !firstName || !lastName) {
      throw new ValidationError('Missing required fields: email, password, firstName, lastName');
    }

    if (!this.isValidEmail(email)) {
      throw new ValidationError('Invalid email format');
    }

    if (!this.isValidPassword(password)) {
      throw new ValidationError('Password must be at least 8 characters with uppercase, lowercase, and number');
    }

    try {
      // Check if user already exists
      const existingUser = await this.pool.query(
        'SELECT id FROM users WHERE email = $1',
        [email.toLowerCase()]
      );

      if (existingUser.rows.length > 0) {
        throw new ConflictError('User with this email already exists');
      }

      // Hash password
      const saltRounds = this.saltRounds;
      const hashedPassword = await bcrypt.hash(password, saltRounds);

      // Generate email verification token
      const emailVerificationToken = crypto.randomBytes(32).toString('hex');

      // Insert user
      const result = await this.pool.query(`
        INSERT INTO users (
          email, password_hash, first_name, last_name, role, phone,
          email_verification_token, created_at, updated_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, NOW(), NOW())
        RETURNING id, email, first_name, last_name, role, is_active, is_verified, created_at
      `, [
        email.toLowerCase(),
        hashedPassword,
        firstName,
        lastName,
        role,
        phone || null,
        emailVerificationToken
      ]);

      const user = result.rows[0];

      // Store email verification token in Redis (expires in 24 hours)
      await this.redis.setex(
        `email_verify:${emailVerificationToken}`,
        86400,
        user.id
      );

      // Generate tokens
      const accessToken = generateToken(user.id, user.role);
      const refreshToken = generateRefreshToken(user.id);

      return {
        user: {
          id: user.id,
          email: user.email,
          firstName: user.first_name,
          lastName: user.last_name,
          role: user.role,
          isActive: user.is_active,
          isVerified: user.is_verified,
          createdAt: user.created_at
        },
        tokens: {
          accessToken,
          refreshToken
        },
        message: 'Registration successful. Please verify your email.'
      };

    } catch (error) {
      if (error instanceof ConflictError) {
        throw error;
      }
      console.error('Registration error:', error);
      throw new Error('Registration failed');
    }
  }

  /**
   * User Login
   */
  async login(email, password) {
    if (!email || !password) {
      throw new ValidationError('Email and password are required');
    }

    try {
      // Get user
      const result = await this.pool.query(`
        SELECT id, email, password_hash, first_name, last_name, role, 
               is_active, is_verified, last_login
        FROM users 
        WHERE email = $1
      `, [email.toLowerCase()]);

      if (result.rows.length === 0) {
        throw new AuthenticationError('Invalid email or password');
      }

      const user = result.rows[0];

      if (!user.is_active) {
        throw new AuthenticationError('Account is inactive. Please contact support.');
      }

      // Verify password
      const isPasswordValid = await bcrypt.compare(password, user.password_hash);
      if (!isPasswordValid) {
        throw new AuthenticationError('Invalid email or password');
      }

      // Update last login
      await this.pool.query(
        'UPDATE users SET last_login = NOW() WHERE id = $1',
        [user.id]
      );

      // Generate tokens
      const accessToken = generateToken(user.id, user.role);
      const refreshToken = generateRefreshToken(user.id);

      // Store refresh token in Redis
      await this.redis.setex(
        `refresh_token:${user.id}`,
        2592000, // 30 days
        refreshToken
      );

      return {
        user: {
          id: user.id,
          email: user.email,
          firstName: user.first_name,
          lastName: user.last_name,
          role: user.role,
          isActive: user.is_active,
          isVerified: user.is_verified,
          lastLogin: user.last_login
        },
        tokens: {
          accessToken,
          refreshToken
        }
      };

    } catch (error) {
      if (error instanceof AuthenticationError) {
        throw error;
      }
      console.error('Login error:', error);
      throw new Error('Login failed');
    }
  }

  /**
   * Refresh Access Token
   */
  async refreshToken(refreshToken) {
    if (!refreshToken) {
      throw new ValidationError('Refresh token is required');
    }

    try {
      const decoded = verifyRefreshToken(refreshToken);
      const userId = decoded.userId;

      // Verify refresh token exists in Redis
      const storedToken = await this.redis.get(`refresh_token:${userId}`);
      if (!storedToken || storedToken !== refreshToken) {
        throw new AuthenticationError('Invalid refresh token');
      }

      // Get user
      const result = await this.pool.query(
        'SELECT id, email, first_name, last_name, role, is_active FROM users WHERE id = $1',
        [userId]
      );

      if (result.rows.length === 0 || !result.rows[0].is_active) {
        throw new AuthenticationError('User not found or inactive');
      }

      const user = result.rows[0];

      // Generate new access token
      const newAccessToken = generateToken(user.id, user.role);

      return {
        accessToken: newAccessToken,
        user: {
          id: user.id,
          email: user.email,
          firstName: user.first_name,
          lastName: user.last_name,
          role: user.role
        }
      };

    } catch (error) {
      if (error instanceof AuthenticationError) {
        throw error;
      }
      console.error('Token refresh error:', error);
      throw new AuthenticationError('Invalid refresh token');
    }
  }

  /**
   * Logout
   */
  async logout(userId, refreshToken = null) {
    try {
      // Remove refresh token from Redis
      await this.redis.del(`refresh_token:${userId}`);

      // If specific refresh token provided, remove it
      if (refreshToken) {
        await this.redis.del(`refresh_token:${userId}:${refreshToken}`);
      }

      return { message: 'Logged out successfully' };
    } catch (error) {
      console.error('Logout error:', error);
      throw new Error('Logout failed');
    }
  }

  /**
   * Verify Email
   */
  async verifyEmail(token) {
    if (!token) {
      throw new ValidationError('Verification token is required');
    }

    try {
      // Get user ID from Redis
      const userId = await this.redis.get(`email_verify:${token}`);
      if (!userId) {
        throw new ValidationError('Invalid or expired verification token');
      }

      // Verify user email
      const result = await this.pool.query(`
        UPDATE users 
        SET is_verified = true, email_verification_token = null, updated_at = NOW()
        WHERE id = $1
        RETURNING id, email, first_name, last_name, role, is_verified
      `, [userId]);

      if (result.rows.length === 0) {
        throw new NotFoundError('User not found');
      }

      // Remove verification token from Redis
      await this.redis.del(`email_verify:${token}`);

      return {
        message: 'Email verified successfully',
        user: result.rows[0]
      };

    } catch (error) {
      if (error instanceof ValidationError || error instanceof NotFoundError) {
        throw error;
      }
      console.error('Email verification error:', error);
      throw new Error('Email verification failed');
    }
  }

  /**
   * Change Password
   */
  async changePassword(userId, currentPassword, newPassword) {
    if (!currentPassword || !newPassword) {
      throw new ValidationError('Current password and new password are required');
    }

    if (!this.isValidPassword(newPassword)) {
      throw new ValidationError('New password must be at least 8 characters with uppercase, lowercase, and number');
    }

    try {
      // Get current password hash
      const result = await this.pool.query(
        'SELECT password_hash FROM users WHERE id = $1',
        [userId]
      );

      if (result.rows.length === 0) {
        throw new NotFoundError('User not found');
      }

      // Verify current password
      const isCurrentPasswordValid = await bcrypt.compare(currentPassword, result.rows[0].password_hash);
      if (!isCurrentPasswordValid) {
        throw new AuthenticationError('Current password is incorrect');
      }

      // Hash new password
      const newPasswordHash = await bcrypt.hash(newPassword, this.saltRounds);

      // Update password
      await this.pool.query(`
        UPDATE users 
        SET password_hash = $1, updated_at = NOW()
        WHERE id = $2
      `, [newPasswordHash, userId]);

      // Invalidate all refresh tokens
      await this.redis.del(`refresh_token:${userId}`);

      return { message: 'Password changed successfully' };

    } catch (error) {
      if (error instanceof ValidationError || error instanceof AuthenticationError || error instanceof NotFoundError) {
        throw error;
      }
      console.error('Password change error:', error);
      throw new Error('Password change failed');
    }
  }

  /**
   * Reset Password
   */
  async resetPassword(email) {
    if (!email) {
      throw new ValidationError('Email is required');
    }

    try {
      // Check if user exists
      const result = await this.pool.query(
        'SELECT id, email FROM users WHERE email = $1 AND is_active = true',
        [email.toLowerCase()]
      );

      if (result.rows.length === 0) {
        // Don't reveal if user exists or not
        return { message: 'If the email exists, a reset link has been sent.' };
      }

      const user = result.rows[0];

      // Generate reset token
      const resetToken = crypto.randomBytes(32).toString('hex');

      // Store reset token in Redis (expires in 1 hour)
      await this.redis.setex(
        `password_reset:${resetToken}`,
        3600,
        user.id
      );

      // In a real implementation, send email here
      console.log(`Password reset token for ${email}: ${resetToken}`);

      return { message: 'If the email exists, a reset link has been sent.' };

    } catch (error) {
      console.error('Password reset error:', error);
      throw new Error('Password reset failed');
    }
  }

  /**
   * Set New Password with Reset Token
   */
  async setNewPassword(token, newPassword) {
    if (!token || !newPassword) {
      throw new ValidationError('Reset token and new password are required');
    }

    if (!this.isValidPassword(newPassword)) {
      throw new ValidationError('New password must be at least 8 characters with uppercase, lowercase, and number');
    }

    try {
      // Get user ID from Redis
      const userId = await this.redis.get(`password_reset:${token}`);
      if (!userId) {
        throw new ValidationError('Invalid or expired reset token');
      }

      // Hash new password
      const newPasswordHash = await bcrypt.hash(newPassword, this.saltRounds);

      // Update password
      await this.pool.query(`
        UPDATE users 
        SET password_hash = $1, updated_at = NOW()
        WHERE id = $2
      `, [newPasswordHash, userId]);

      // Remove reset token from Redis
      await this.redis.del(`password_reset:${token}`);

      // Invalidate all refresh tokens
      await this.redis.del(`refresh_token:${userId}`);

      return { message: 'Password reset successfully' };

    } catch (error) {
      if (error instanceof ValidationError) {
        throw error;
      }
      console.error('Password reset confirmation error:', error);
      throw new Error('Password reset failed');
    }
  }

  /**
   * Get User Profile
   */
  async getProfile(userId) {
    try {
      const result = await this.pool.query(`
        SELECT id, email, first_name, last_name, role, avatar_url, phone, 
               date_of_birth, address, is_active, is_verified, last_login, created_at
        FROM users 
        WHERE id = $1
      `, [userId]);

      if (result.rows.length === 0) {
        throw new NotFoundError('User not found');
      }

      const user = result.rows[0];

      return {
        id: user.id,
        email: user.email,
        firstName: user.first_name,
        lastName: user.last_name,
        role: user.role,
        avatarUrl: user.avatar_url,
        phone: user.phone,
        dateOfBirth: user.date_of_birth,
        address: user.address,
        isActive: user.is_active,
        isVerified: user.is_verified,
        lastLogin: user.last_login,
        createdAt: user.created_at
      };

    } catch (error) {
      if (error instanceof NotFoundError) {
        throw error;
      }
      console.error('Get profile error:', error);
      throw new Error('Failed to get user profile');
    }
  }

  /**
   * Update User Profile
   */
  async updateProfile(userId, updateData) {
    const allowedFields = ['first_name', 'last_name', 'avatar_url', 'phone', 'date_of_birth', 'address'];
    const updates = [];
    const values = [];
    let paramCount = 1;

    // Build dynamic update query
    for (const [key, value] of Object.entries(updateData)) {
      if (allowedFields.includes(key) && value !== undefined) {
        updates.push(`${key} = $${paramCount}`);
        values.push(value);
        paramCount++;
      }
    }

    if (updates.length === 0) {
      throw new ValidationError('No valid fields to update');
    }

    values.push(userId);

    try {
      const result = await this.pool.query(`
        UPDATE users 
        SET ${updates.join(', ')}, updated_at = NOW()
        WHERE id = $${paramCount}
        RETURNING id, email, first_name, last_name, role, avatar_url, phone, 
                  date_of_birth, address, is_active, is_verified, created_at
      `, values);

      if (result.rows.length === 0) {
        throw new NotFoundError('User not found');
      }

      const user = result.rows[0];

      return {
        id: user.id,
        email: user.email,
        firstName: user.first_name,
        lastName: user.last_name,
        role: user.role,
        avatarUrl: user.avatar_url,
        phone: user.phone,
        dateOfBirth: user.date_of_birth,
        address: user.address,
        isActive: user.is_active,
        isVerified: user.is_verified,
        createdAt: user.created_at
      };

    } catch (error) {
      if (error instanceof ValidationError || error instanceof NotFoundError) {
        throw error;
      }
      console.error('Update profile error:', error);
      throw new Error('Failed to update user profile');
    }
  }

  /**
   * Helper Methods
   */
  isValidEmail(email) {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    return emailRegex.test(email);
  }

  isValidPassword(password) {
    const passwordRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)[a-zA-Z\d@$!%*?&]{8,}$/;
    return passwordRegex.test(password);
  }

  /**
   * Validate JWT Token
   */
  validateToken(token) {
    try {
      const jwt = require('jsonwebtoken');
      const decoded = jwt.verify(token, process.env.JWT_SECRET || 'academyengine-secret-key');
      return decoded;
    } catch (error) {
      return null;
    }
  }
}

// Export singleton instance
const authEngine = new AuthEngine();

module.exports = authEngine;