const { Pool } = require('pg');

// Initialize database connection
const pool = new Pool({
  connectionString: process.env.DATABASE_URL
});

class GamificationEngine {
  // Award points to a user
  static async awardPoints(userId, points, reason, category = 'general', metadata = {}) {
    const client = await pool.connect();
    
    try {
      await client.query('BEGIN');

      // Create points transaction record
      const transactionQuery = `
        INSERT INTO gamification_points_transactions (
          user_id, points, reason, category, metadata, created_at
        ) VALUES ($1, $2, $3, $4, $5, NOW())
        RETURNING *;
      `;

      const transactionResult = await client.query(transactionQuery, [
        userId, points, reason, category, metadata
      ]);

      // Update user's total points
      const updateQuery = `
        UPDATE gamification_profiles 
        SET total_points = total_points + $1, 
            updated_at = NOW()
        WHERE user_id = $2
        RETURNING *;
      `;

      const updateResult = await client.query(updateQuery, [points, userId]);

      // Check for level up
      const levelUpResult = await this.checkLevelUp(userId);

      await client.query('COMMIT');

      return {
        transaction: transactionResult.rows[0],
        profile: updateResult.rows[0],
        levelUp: levelUpResult
      };
    } catch (error) {
      await client.query('ROLLBACK');
      throw new Error(`Failed to award points: ${error.message}`);
    } finally {
      client.release();
    }
  }

  // Check if user should level up
  static async checkLevelUp(userId) {
    // Get current profile
    const profileQuery = 'SELECT * FROM gamification_profiles WHERE user_id = $1;';
    const profileResult = await pool.query(profileQuery, [userId]);

    if (profileResult.rows.length === 0) {
      return null;
    }

    const profile = profileResult.rows[0];
    
    // Get all levels to find next threshold
    const levelsQuery = 'SELECT * FROM gamification_levels ORDER BY required_points ASC;';
    const levelsResult = await pool.query(levelsQuery);
    
    let nextLevel = null;
    let shouldLevelUp = false;

    for (const level of levelsResult.rows) {
      if (profile.total_points >= level.required_points && level.id !== profile.current_level_id) {
        if (!nextLevel || level.required_points > profile.total_points) {
          nextLevel = level;
        }
        shouldLevelUp = true;
      }
    }

    if (shouldLevelUp && nextLevel) {
      // Update user's level
      await pool.query(
        'UPDATE gamification_profiles SET current_level_id = $1, updated_at = NOW() WHERE user_id = $2',
        [nextLevel.id, userId]
      );

      return {
        oldLevel: profile.current_level_id,
        newLevel: nextLevel,
        pointsRequired: nextLevel.required_points,
        pointsEarned: profile.total_points
      };
    }

    return null;
  }

  // Award badge to user
  static async awardBadge(userId, badgeId, reason = 'Achievement unlocked') {
    const client = await pool.connect();
    
    try {
      await client.query('BEGIN');

      // Check if user already has this badge
      const existingQuery = `
        SELECT * FROM gamification_user_badges 
        WHERE user_id = $1 AND badge_id = $2;
      `;
      
      const existingResult = await client.query(existingQuery, [userId, badgeId]);
      
      if (existingResult.rows.length > 0) {
        throw new Error('User already has this badge');
      }

      // Award the badge
      const insertQuery = `
        INSERT INTO gamification_user_badges (
          user_id, badge_id, reason, awarded_at, created_at
        ) VALUES ($1, $2, $3, NOW(), NOW())
        RETURNING *;
      `;

      const result = await client.query(insertQuery, [userId, badgeId, reason]);

      // Check for badge-related achievements or points
      await this.checkBadgeAchievements(userId, badgeId);

      await client.query('COMMIT');
      return result.rows[0];
    } catch (error) {
      await client.query('ROLLBACK');
      throw new Error(`Failed to award badge: ${error.message}`);
    } finally {
      client.release();
    }
  }

  // Create a new badge
  static async createBadge(badgeData) {
    const {
      name,
      description,
      icon,
      category,
      criteria,
      pointsReward = 0,
      rarity = 'common',
      isActive = true
    } = badgeData;

    const client = await pool.connect();
    
    try {
      await client.query('BEGIN');

      const query = `
        INSERT INTO gamification_badges (
          name, description, icon, category, criteria, 
          points_reward, rarity, is_active, created_at, updated_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW(), NOW())
        RETURNING *;
      `;

      const values = [
        name, description, icon, category, criteria,
        pointsReward, rarity, isActive
      ];

      const result = await client.query(query, values);
      
      // Award points for badge creation if configured
      if (pointsReward > 0) {
        await this.awardPoints(
          badgeData.createdBy, 
          pointsReward, 
          `Badge created: ${name}`,
          'badge_creation'
        );
      }

      await client.query('COMMIT');
      return result.rows[0];
    } catch (error) {
      await client.query('ROLLBACK');
      throw new Error(`Failed to create badge: ${error.message}`);
    } finally {
      client.release();
    }
  }

  // Get user gamification profile
  static async getUserProfile(userId) {
    const query = `
      SELECT 
        gp.*,
        gl.name as current_level_name,
        gl.description as current_level_description,
        gl.icon as current_level_icon,
        gl.benefits as current_level_benefits,
        COUNT(gub.id) as badge_count,
        SUM(gb.points_reward) as total_badge_points
      FROM gamification_profiles gp
      LEFT JOIN gamification_levels gl ON gp.current_level_id = gl.id
      LEFT JOIN gamification_user_badges gub ON gp.user_id = gub.user_id
      LEFT JOIN gamification_badges gb ON gub.badge_id = gb.id
      WHERE gp.user_id = $1
      GROUP BY gp.id, gl.id;
    `;

    const result = await pool.query(query, [userId]);
    
    if (result.rows.length === 0) {
      // Create profile if it doesn't exist
      return await this.createUserProfile(userId);
    }

    return result.rows[0];
  }

  // Create user profile
  static async createUserProfile(userId) {
    // Get the first level (beginner)
    const levelQuery = 'SELECT * FROM gamification_levels ORDER BY required_points ASC LIMIT 1;';
    const levelResult = await pool.query(levelQuery);
    
    const defaultLevelId = levelResult.rows.length > 0 ? levelResult.rows[0].id : null;

    const query = `
      INSERT INTO gamification_profiles (
        user_id, total_points, current_level_id, streak_days,
        created_at, updated_at
      ) VALUES ($1, 0, $2, 0, NOW(), NOW())
      RETURNING *;
    `;

    const result = await pool.query(query, [userId, defaultLevelId]);
    return result.rows[0];
  }

  // Get leaderboard
  static async getLeaderboard(type = 'points', timeframe = 'all', limit = 50, offset = 0) {
    let query = `
      SELECT 
        u.id,
        u.name,
        u.email,
        gp.total_points,
        gp.streak_days,
        gl.name as level_name,
        gl.icon as level_icon,
        COUNT(gub.id) as badge_count,
        ROW_NUMBER() OVER (ORDER BY gp.total_points DESC) as rank
      FROM users u
      INNER JOIN gamification_profiles gp ON u.id = gp.user_id
      LEFT JOIN gamification_levels gl ON gp.current_level_id = gl.id
      LEFT JOIN gamification_user_badges gub ON u.id = gub.user_id
      WHERE u.role = 'student'
    `;

    const values = [];
    
    // Add timeframe filter for recent activity
    if (timeframe !== 'all') {
      let timeFilter = '';
      switch (timeframe) {
        case 'daily':
          timeFilter = `AND gp.updated_at >= NOW() - INTERVAL '1 day'`;
          break;
        case 'weekly':
          timeFilter = `AND gp.updated_at >= NOW() - INTERVAL '1 week'`;
          break;
        case 'monthly':
          timeFilter = `AND gp.updated_at >= NOW() - INTERVAL '1 month'`;
          break;
      }
      query += ` ${timeFilter}`;
    }

    // Add grouping and ordering based on type
    if (type === 'badges') {
      query += ` GROUP BY u.id, u.name, u.email, gp.total_points, gp.streak_days, gl.name, gl.icon
                 ORDER BY badge_count DESC, gp.total_points DESC`;
    } else if (type === 'streak') {
      query += ` GROUP BY u.id, u.name, u.email, gp.total_points, gp.streak_days, gl.name, gl.icon
                 ORDER BY gp.streak_days DESC, gp.total_points DESC`;
    } else {
      query += ` GROUP BY u.id, u.name, u.email, gp.total_points, gp.streak_days, gl.name, gl.icon
                 ORDER BY gp.total_points DESC`;
    }

    query += ` LIMIT $1 OFFSET $2;`;
    values.push(limit, offset);

    const result = await pool.query(query, values);
    return result.rows;
  }

  // Update user streak
  static async updateStreak(userId, activityDate = new Date()) {
    const client = await pool.connect();
    
    try {
      await client.query('BEGIN');

      // Get current profile
      const profileQuery = 'SELECT * FROM gamification_profiles WHERE user_id = $1;';
      const profileResult = await pool.query(profileQuery, [userId]);
      
      if (profileResult.rows.length === 0) {
        await this.createUserProfile(userId);
        return await this.updateStreak(userId, activityDate);
      }

      const profile = profileResult.rows[0];
      const today = new Date(activityDate);
      today.setHours(0, 0, 0, 0);
      
      const lastActivity = new Date(profile.last_activity_date || 0);
      lastActivity.setHours(0, 0, 0, 0);
      
      const diffTime = today.getTime() - lastActivity.getTime();
      const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

      let newStreak = profile.streak_days;
      let streakBroken = false;

      if (diffDays === 1) {
        // Continue streak
        newStreak = profile.streak_days + 1;
      } else if (diffDays > 1) {
        // Streak broken, restart
        newStreak = 1;
        streakBroken = true;
      }
      // If diffDays === 0, same day, don't update streak

      // Update profile
      const updateQuery = `
        UPDATE gamification_profiles 
        SET streak_days = $1, last_activity_date = $2, updated_at = NOW()
        WHERE user_id = $3
        RETURNING *;
      `;

      const updateResult = await client.query(updateQuery, [
        newStreak, activityDate, userId
      ]);

      // Award streak bonus points
      if (!streakBroken && newStreak > 1) {
        const bonusPoints = Math.min(newStreak * 5, 100); // Cap at 100 points
        await this.awardPoints(
          userId, 
          bonusPoints, 
          `Streak bonus: ${newStreak} days`,
          'streak'
        );
      }

      // Check for streak milestones
      const streakMilestones = [7, 30, 100, 365];
      if (streakMilestones.includes(newStreak)) {
        await this.awardPoints(
          userId, 
          newStreak * 10, 
          `Streak milestone: ${newStreak} days!`,
          'milestone'
        );
      }

      await client.query('COMMIT');
      return updateResult.rows[0];
    } catch (error) {
      await client.query('ROLLBACK');
      throw new Error(`Failed to update streak: ${error.message}`);
    } finally {
      client.release();
    }
  }

  // Get user badges
  static async getUserBadges(userId) {
    const query = `
      SELECT 
        gb.*,
        gub.reason,
        gub.awarded_at
      FROM gamification_user_badges gub
      INNER JOIN gamification_badges gb ON gub.badge_id = gb.id
      WHERE gub.user_id = $1
      ORDER BY gub.awarded_at DESC;
    `;

    const result = await pool.query(query, [userId]);
    return result.rows;
  }

  // Get available badges (not yet earned by user)
  static async getAvailableBadges(userId) {
    const query = `
      SELECT gb.*
      FROM gamification_badges gb
      WHERE gb.is_active = true
        AND gb.id NOT IN (
          SELECT badge_id FROM gamification_user_badges WHERE user_id = $1
        )
      ORDER BY gb.rarity, gb.points_reward DESC;
    `;

    const result = await pool.query(query, [userId]);
    return result.rows;
  }

  // Check for badge achievements
  static async checkBadgeAchievements(userId, badgeId) {
    const client = await pool.connect();
    
    try {
      await client.query('BEGIN');

      // Get badge details
      const badgeQuery = 'SELECT * FROM gamification_badges WHERE id = $1;';
      const badgeResult = await client.query(badgeQuery, [badgeId]);
      
      if (badgeResult.rows.length === 0) {
        throw new Error('Badge not found');
      }

      const badge = badgeResult.rows[0];
      
      // Award points for badge if configured
      if (badge.points_reward > 0) {
        await this.awardPoints(
          userId,
          badge.points_reward,
          `Badge reward: ${badge.name}`,
          'badge_reward'
        );
      }

      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  // Get gamification statistics
  static async getStats() {
    const queries = {
      totalUsers: 'SELECT COUNT(*) as count FROM gamification_profiles;',
      totalPoints: 'SELECT SUM(total_points) as total FROM gamification_profiles;',
      totalBadges: 'SELECT COUNT(*) as count FROM gamification_user_badges;',
      averageStreak: 'SELECT AVG(streak_days) as average FROM gamification_profiles;',
      topLevel: `
        SELECT gl.name, COUNT(gp.user_id) as user_count
        FROM gamification_levels gl
        LEFT JOIN gamification_profiles gp ON gl.id = gp.current_level_id
        GROUP BY gl.id
        ORDER BY user_count DESC
        LIMIT 1;
      `,
      popularBadges: `
        SELECT gb.name, COUNT(gub.id) as award_count
        FROM gamification_badges gb
        LEFT JOIN gamification_user_badges gub ON gb.id = gub.badge_id
        GROUP BY gb.id
        ORDER BY award_count DESC
        LIMIT 5;
      `
    };

    const results = {};
    
    for (const [key, query] of Object.entries(queries)) {
      const result = await pool.query(query);
      results[key] = result.rows[0];
    }

    return results;
  }

  // Process activity and award points
  static async processActivity(userId, activityType, metadata = {}) {
    const client = await pool.connect();
    
    try {
      await client.query('BEGIN');

      let points = 0;
      let reason = '';
      let category = 'activity';

      // Define activity point values
      const activityPoints = {
        'course_completed': 100,
        'lesson_completed': 10,
        'assessment_passed': 25,
        'assessment_perfect_score': 50,
        'daily_login': 5,
        'streak_maintained': 15,
        'help_provided': 20,
        'discussion_participated': 5,
        'content_created': 30,
        'quality_content': 50
      };

      if (activityPoints[activityType]) {
        points = activityPoints[activityType];
        reason = this.getActivityReason(activityType, metadata);
        
        await this.awardPoints(userId, points, reason, category, metadata);
      }

      // Update streak
      await this.updateStreak(userId);

      await client.query('COMMIT');
      return { points, activityType, metadata };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  // Get human-readable reason for activity
  static getActivityReason(activityType, metadata) {
    const reasons = {
      'course_completed': `Completed course: ${metadata.courseTitle || 'Unknown'}`,
      'lesson_completed': `Completed lesson: ${metadata.lessonTitle || 'Unknown'}`,
      'assessment_passed': `Passed assessment: ${metadata.assessmentTitle || 'Unknown'}`,
      'assessment_perfect_score': `Perfect score on: ${metadata.assessmentTitle || 'Unknown'}`,
      'daily_login': 'Daily login bonus',
      'streak_maintained': 'Maintained learning streak',
      'help_provided': `Helped other students in: ${metadata.courseTitle || 'General'}`,
      'discussion_participated': 'Participated in discussion',
      'content_created': `Created content: ${metadata.contentType || 'Educational material'}`,
      'quality_content': `Created quality content: ${metadata.contentType || 'Educational material'}`
    };

    return reasons[activityType] || `Activity: ${activityType}`;
  }

  // Get achievements for a user
  static async getUserAchievements(userId) {
    const query = `
      SELECT 
        ga.*,
        gau.status,
       gau.progress,
        gau.completed_at
      FROM gamification_achievements ga
      LEFT JOIN gamification_user_achievements gau ON ga.id = gau.achievement_id AND gau.user_id = $1
      WHERE ga.is_active = true
      ORDER BY ga.category, ga.difficulty, ga.required_progress;
    `;

    const result = await pool.query(query, [userId]);
    return result.rows;
  }

  // Update achievement progress
  static async updateAchievementProgress(userId, achievementId, progress) {
    const client = await pool.connect();
    
    try {
      await client.query('BEGIN');

      // Get achievement details
      const achievementQuery = 'SELECT * FROM gamification_achievements WHERE id = $1;';
      const achievementResult = await client.query(achievementQuery, [achievementId]);
      
      if (achievementResult.rows.length === 0) {
        throw new Error('Achievement not found');
      }

      const achievement = achievementResult.rows[0];
      const isCompleted = progress >= achievement.required_progress;

      // Update or create user achievement record
      const upsertQuery = `
        INSERT INTO gamification_user_achievements (
          user_id, achievement_id, status, progress, updated_at
        ) VALUES ($1, $2, $3, $4, NOW())
        ON CONFLICT (user_id, achievement_id)
        DO UPDATE SET 
          status = $3, 
          progress = $4, 
          completed_at = CASE WHEN $3 = 'completed' THEN NOW() ELSE gau.completed_at END,
          updated_at = NOW()
        RETURNING *;
      `;

      const status = isCompleted ? 'completed' : 'in_progress';
      const result = await client.query(upsertQuery, [
        userId, achievementId, status, Math.min(progress, achievement.required_progress)
      ]);

      // Award points if achievement just completed
      if (isCompleted) {
        const userAchievement = await pool.query(
          'SELECT * FROM gamification_user_achievements WHERE user_id = $1 AND achievement_id = $2',
          [userId, achievementId]
        );

        if (userAchievement.rows.length > 0 && !userAchievement.rows[0].completed_at) {
          // This is a new completion
          await this.awardPoints(
            userId,
            achievement.points_reward,
            `Achievement completed: ${achievement.name}`,
            'achievement'
          );
        }
      }

      await client.query('COMMIT');
      return result.rows[0];
    } catch (error) {
      await client.query('ROLLBACK');
      throw new Error(`Failed to update achievement progress: ${error.message}`);
    } finally {
      client.release();
    }
  }

  // Get user's recent activity
  static async getUserActivity(userId, limit = 20) {
    const query = `
      SELECT * FROM gamification_points_transactions
      WHERE user_id = $1
      ORDER BY created_at DESC
      LIMIT $2;
    `;

    const result = await pool.query(query, [userId, limit]);
    return result.rows;
  }

  // Initialize default gamification data
  static async initializeDefaultData() {
    const client = await pool.connect();
    
    try {
      await client.query('BEGIN');

      // Create default levels if they don't exist
      const levelsCheck = 'SELECT COUNT(*) as count FROM gamification_levels;';
      const levelsResult = await client.query(levelsCheck);
      
      if (parseInt(levelsResult.rows[0].count) === 0) {
        const defaultLevels = [
          { name: 'Beginner', required_points: 0, description: 'Just getting started', icon: '🌱', benefits: {} },
          { name: 'Learner', required_points: 100, description: 'Making progress', icon: '📚', benefits: {} },
          { name: 'Student', required_points: 300, description: 'Dedicated learner', icon: '🎓', benefits: {} },
          { name: 'Scholar', required_points: 600, description: 'Knowledge seeker', icon: '📖', benefits: {} },
          { name: 'Expert', required_points: 1000, description: 'Subject matter expert', icon: '🏆', benefits: {} },
          { name: 'Master', required_points: 2000, description: 'Learning master', icon: '👑', benefits: {} }
        ];

        for (const level of defaultLevels) {
          await client.query(`
            INSERT INTO gamification_levels (name, required_points, description, icon, benefits, created_at)
            VALUES ($1, $2, $3, $4, $5, NOW())
          `, [level.name, level.required_points, level.description, level.icon, level.benefits]);
        }
      }

      // Create default badges if they don't exist
      const badgesCheck = 'SELECT COUNT(*) as count FROM gamification_badges;';
      const badgesResult = await client.query(badgesCheck);
      
      if (parseInt(badgesResult.rows[0].count) === 0) {
        const defaultBadges = [
          {
            name: 'First Steps',
            description: 'Complete your first lesson',
            icon: '👶',
            category: 'learning',
            criteria: { type: 'lesson_completed', count: 1 },
            points_reward: 25,
            rarity: 'common'
          },
          {
            name: 'Course Completer',
            description: 'Complete your first course',
            icon: '🎯',
            category: 'learning',
            criteria: { type: 'course_completed', count: 1 },
            points_reward: 100,
            rarity: 'rare'
          },
          {
            name: 'Perfect Score',
            description: 'Get 100% on an assessment',
            icon: '💯',
            category: 'performance',
            criteria: { type: 'perfect_assessment', count: 1 },
            points_reward: 50,
            rarity: 'epic'
          },
          {
            name: 'Helpful Friend',
            description: 'Help 10 other students',
            icon: '🤝',
            category: 'community',
            criteria: { type: 'help_provided', count: 10 },
            points_reward: 75,
            rarity: 'rare'
          }
        ];

        for (const badge of defaultBadges) {
          await this.createBadge(badge);
        }
      }

      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
}

module.exports = GamificationEngine;