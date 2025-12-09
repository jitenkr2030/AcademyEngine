/**
 * Authentication Middleware
 * JWT-based authentication with role-based access control
 */

const jwt = require('jsonwebtoken');
const { getPool } = require('../config/database');

const JWT_SECRET = process.env.JWT_SECRET || 'academyengine-secret-key';
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || '7d';

// Authenticate JWT token
const authenticateToken = async (req, res, next) => {
  try {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1]; // Bearer TOKEN

    if (!token) {
      return res.status(401).json({
        error: 'Access denied',
        message: 'No token provided'
      });
    }

    const decoded = jwt.verify(token, JWT_SECRET);
    
    // Get user details from database
    const pool = getPool();
    const result = await pool.query(
      'SELECT id, email, first_name, last_name, role, is_active, is_verified FROM users WHERE id = $1',
      [decoded.userId]
    );

    if (result.rows.length === 0) {
      return res.status(401).json({
        error: 'Access denied',
        message: 'User not found'
      });
    }

    const user = result.rows[0];
    
    if (!user.is_active) {
      return res.status(401).json({
        error: 'Access denied',
        message: 'Account is inactive'
      });
    }

    req.user = user;
    next();
  } catch (error) {
    if (error.name === 'TokenExpiredError') {
      return res.status(401).json({
        error: 'Access denied',
        message: 'Token expired'
      });
    }
    
    if (error.name === 'JsonWebTokenError') {
      return res.status(401).json({
        error: 'Access denied',
        message: 'Invalid token'
      });
    }

    console.error('Authentication error:', error);
    return res.status(500).json({
      error: 'Authentication failed',
      message: 'Internal server error'
    });
  }
};

// Optional authentication (doesn't fail if no token)
const optionalAuth = async (req, res, next) => {
  try {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];

    if (!token) {
      req.user = null;
      return next();
    }

    const decoded = jwt.verify(token, JWT_SECRET);
    const pool = getPool();
    const result = await pool.query(
      'SELECT id, email, first_name, last_name, role, is_active, is_verified FROM users WHERE id = $1',
      [decoded.userId]
    );

    if (result.rows.length > 0 && result.rows[0].is_active) {
      req.user = result.rows[0];
    } else {
      req.user = null;
    }

    next();
  } catch (error) {
    req.user = null;
    next();
  }
};

// Role-based access control
const requireRole = (roles) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        error: 'Authentication required',
        message: 'Please login to access this resource'
      });
    }

    const userRole = req.user.role;
    const allowedRoles = Array.isArray(roles) ? roles : [roles];

    if (!allowedRoles.includes(userRole)) {
      return res.status(403).json({
        error: 'Insufficient permissions',
        message: `Access denied. Required role: ${allowedRoles.join(' or ')}`
      });
    }

    next();
  };
};

// Check if user owns resource or has admin privileges
const requireOwnershipOrRole = (resourceUserIdField, adminRoles = ['admin', 'super_admin']) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        error: 'Authentication required',
        message: 'Please login to access this resource'
      });
    }

    const resourceUserId = req.body[resourceUserIdField] || req.params[resourceUserIdField];
    const userRole = req.user.role;

    // Allow if user owns the resource or has admin privileges
    if (req.user.id === resourceUserId || adminRoles.includes(userRole)) {
      return next();
    }

    return res.status(403).json({
      error: 'Insufficient permissions',
      message: 'You can only access your own resources'
    });
  };
};

// Institution-based access control
const requireInstitutionAccess = async (req, res, next) => {
  try {
    if (!req.user) {
      return res.status(401).json({
        error: 'Authentication required',
        message: 'Please login to access this resource'
      });
    }

    const institutionId = req.params.institutionId || req.body.institutionId;
    
    if (!institutionId) {
      return res.status(400).json({
        error: 'Institution ID required',
        message: 'Institution ID is required for this operation'
      });
    }

    const pool = getPool();
    const result = await pool.query(
      'SELECT * FROM user_institutions WHERE user_id = $1 AND institution_id = $2',
      [req.user.id, institutionId]
    );

    if (result.rows.length === 0 && !['admin', 'super_admin'].includes(req.user.role)) {
      return res.status(403).json({
        error: 'Institution access denied',
        message: 'You do not have access to this institution'
      });
    }

    req.institutionAccess = result.rows[0];
    next();
  } catch (error) {
    console.error('Institution access check failed:', error);
    return res.status(500).json({
      error: 'Access check failed',
      message: 'Internal server error'
    });
  }
};

// Generate JWT token
const generateToken = (userId, role = 'student') => {
  return jwt.sign(
    { userId, role },
    JWT_SECRET,
    { expiresIn: JWT_EXPIRES_IN }
  );
};

// Generate refresh token
const generateRefreshToken = (userId) => {
  return jwt.sign(
    { userId, type: 'refresh' },
    JWT_SECRET,
    { expiresIn: '30d' }
  );
};

// Verify refresh token
const verifyRefreshToken = (token) => {
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    if (decoded.type !== 'refresh') {
      throw new Error('Invalid token type');
    }
    return decoded;
  } catch (error) {
    throw new Error('Invalid refresh token');
  }
};

// Middleware to check if user is instructor for specific course
const requireCourseInstructor = async (req, res, next) => {
  try {
    if (!req.user) {
      return res.status(401).json({
        error: 'Authentication required',
        message: 'Please login to access this resource'
      });
    }

    const courseId = req.params.courseId || req.body.courseId;
    
    if (!courseId) {
      return res.status(400).json({
        error: 'Course ID required',
        message: 'Course ID is required for this operation'
      });
    }

    const pool = getPool();
    const result = await pool.query(
      'SELECT instructor_id FROM courses WHERE id = $1',
      [courseId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        error: 'Course not found',
        message: 'The specified course does not exist'
      });
    }

    const course = result.rows[0];
    
    // Allow if user is the instructor or has admin privileges
    if (course.instructor_id === req.user.id || ['admin', 'super_admin'].includes(req.user.role)) {
      return next();
    }

    return res.status(403).json({
      error: 'Course access denied',
      message: 'You must be the course instructor to perform this action'
    });
  } catch (error) {
    console.error('Course instructor check failed:', error);
    return res.status(500).json({
      error: 'Access check failed',
      message: 'Internal server error'
    });
  }
};

module.exports = {
  authenticateToken,
  optionalAuth,
  requireRole,
  requireOwnershipOrRole,
  requireInstitutionAccess,
  requireCourseInstructor,
  generateToken,
  generateRefreshToken,
  verifyRefreshToken
};