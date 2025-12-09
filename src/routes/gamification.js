const express = require('express');
const router = express.Router();
const GamificationEngine = require('../engines/gamificationEngine');
const { requireAuth, requireRole, requirePermission } = require('../middleware/auth');

// Get user gamification profile
router.get('/profile/:userId', requireAuth, async (req, res) => {
  try {
    // Users can only view their own profile unless they have admin privileges
    if (req.user.role === 'student' && req.user.id !== parseInt(req.params.userId)) {
      return res.status(403).json({
        success: false,
        message: 'Access denied'
      });
    }

    const profile = await GamificationEngine.getUserProfile(req.params.userId);
    
    res.json({
      success: true,
      data: profile
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Get own gamification profile
router.get('/profile', requireAuth, async (req, res) => {
  try {
    const profile = await GamificationEngine.getUserProfile(req.user.id);
    
    res.json({
      success: true,
      data: profile
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Award points to a user (admin/instructor only)
router.post('/points/award', requireAuth, requireRole(['instructor', 'admin', 'super_admin']), async (req, res) => {
  try {
    const { userId, points, reason, category = 'general', metadata = {} } = req.body;
    
    if (!userId || !points || !reason) {
      return res.status(400).json({
        success: false,
        message: 'User ID, points, and reason are required'
      });
    }

    const result = await GamificationEngine.awardPoints(userId, points, reason, category, metadata);
    
    res.json({
      success: true,
      data: result,
      message: 'Points awarded successfully'
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: error.message
    });
  }
});

// Get leaderboard
router.get('/leaderboard', requireAuth, async (req, res) => {
  try {
    const { 
      type = 'points', 
      timeframe = 'all', 
      limit = 50, 
      offset = 0 
    } = req.query;

    const leaderboard = await GamificationEngine.getLeaderboard(
      type, 
      timeframe, 
      parseInt(limit), 
      parseInt(offset)
    );
    
    res.json({
      success: true,
      data: {
        leaderboard,
        type,
        timeframe
      }
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Get user badges
router.get('/badges/:userId', requireAuth, async (req, res) => {
  try {
    // Users can only view their own badges unless they have admin privileges
    if (req.user.role === 'student' && req.user.id !== parseInt(req.params.userId)) {
      return res.status(403).json({
        success: false,
        message: 'Access denied'
      });
    }

    const badges = await GamificationEngine.getUserBadges(req.params.userId);
    
    res.json({
      success: true,
      data: badges
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Get available badges for a user
router.get('/badges/available/:userId', requireAuth, async (req, res) => {
  try {
    // Users can only view their own available badges
    if (req.user.id !== parseInt(req.params.userId)) {
      return res.status(403).json({
        success: false,
        message: 'Access denied'
      });
    }

    const badges = await GamificationEngine.getAvailableBadges(req.params.userId);
    
    res.json({
      success: true,
      data: badges
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Create a new badge (admin/instructor only)
router.post('/badges', requireAuth, requireRole(['instructor', 'admin', 'super_admin']), async (req, res) => {
  try {
    const badgeData = {
      ...req.body,
      createdBy: req.user.id
    };
    
    const badge = await GamificationEngine.createBadge(badgeData);
    res.status(201).json({
      success: true,
      data: badge
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: error.message
    });
  }
});

// Award badge to user
router.post('/badges/award', requireAuth, requireRole(['instructor', 'admin', 'super_admin']), async (req, res) => {
  try {
    const { userId, badgeId, reason = 'Achievement unlocked' } = req.body;
    
    if (!userId || !badgeId) {
      return res.status(400).json({
        success: false,
        message: 'User ID and Badge ID are required'
      });
    }

    const userBadge = await GamificationEngine.awardBadge(userId, badgeId, reason);
    
    res.json({
      success: true,
      data: userBadge,
      message: 'Badge awarded successfully'
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: error.message
    });
  }
});

// Process activity and award points
router.post('/activity', requireAuth, async (req, res) => {
  try {
    const { activityType, metadata = {} } = req.body;
    
    if (!activityType) {
      return res.status(400).json({
        success: false,
        message: 'Activity type is required'
      });
    }

    const result = await GamificationEngine.processActivity(req.user.id, activityType, metadata);
    
    res.json({
      success: true,
      data: result
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Get user achievements
router.get('/achievements/:userId', requireAuth, async (req, res) => {
  try {
    // Users can only view their own achievements unless they have admin privileges
    if (req.user.role === 'student' && req.user.id !== parseInt(req.params.userId)) {
      return res.status(403).json({
        success: false,
        message: 'Access denied'
      });
    }

    const achievements = await GamificationEngine.getUserAchievements(req.params.userId);
    
    res.json({
      success: true,
      data: achievements
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Update achievement progress
router.post('/achievements/:achievementId/progress', requireAuth, async (req, res) => {
  try {
    const { progress } = req.body;
    
    if (typeof progress !== 'number' || progress < 0) {
      return res.status(400).json({
        success: false,
        message: 'Progress must be a positive number'
      });
    }

    const result = await GamificationEngine.updateAchievementProgress(
      req.user.id, 
      req.params.achievementId, 
      progress
    );
    
    res.json({
      success: true,
      data: result
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: error.message
    });
  }
});

// Get user's recent activity
router.get('/activity/:userId', requireAuth, async (req, res) => {
  try {
    const { limit = 20 } = req.query;
    
    // Users can only view their own activity unless they have admin privileges
    if (req.user.role === 'student' && req.user.id !== parseInt(req.params.userId)) {
      return res.status(403).json({
        success: false,
        message: 'Access denied'
      });
    }

    const activities = await GamificationEngine.getUserActivity(req.params.userId, parseInt(limit));
    
    res.json({
      success: true,
      data: activities
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Get gamification statistics (admin/instructor only)
router.get('/stats', requireAuth, requireRole(['instructor', 'admin', 'super_admin']), async (req, res) => {
  try {
    const stats = await GamificationEngine.getStats();
    
    res.json({
      success: true,
      data: stats
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Initialize default gamification data (admin only)
router.post('/initialize', requireAuth, requireRole(['admin', 'super_admin']), async (req, res) => {
  try {
    await GamificationEngine.initializeDefaultData();
    
    res.json({
      success: true,
      message: 'Default gamification data initialized successfully'
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Get streak information for a user
router.get('/streak/:userId', requireAuth, async (req, res) => {
  try {
    // Users can only view their own streak unless they have admin privileges
    if (req.user.role === 'student' && req.user.id !== parseInt(req.params.userId)) {
      return res.status(403).json({
        success: false,
        message: 'Access denied'
      });
    }

    const profile = await GamificationEngine.getUserProfile(req.params.userId);
    
    res.json({
      success: true,
      data: {
        currentStreak: profile.streak_days,
        lastActivity: profile.last_activity_date,
        totalPoints: profile.total_points
      }
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Check if user should level up
router.post('/level-check', requireAuth, async (req, res) => {
  try {
    const levelUp = await GamificationEngine.checkLevelUp(req.user.id);
    
    res.json({
      success: true,
      data: {
        levelUp,
        currentProfile: await GamificationEngine.getUserProfile(req.user.id)
      }
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

module.exports = router;