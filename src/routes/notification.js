const express = require('express');
const notificationEngine = require('../engines/notificationEngine');
const { authenticate, authorize } = require('../middleware/auth');
const { validateRequest } = require('../middleware/validation');

const router = express.Router();

// ==================== TEMPLATE MANAGEMENT ====================

// Create notification template
router.post('/templates', authenticate, authorize(['admin']), validateRequest([
    { field: 'name', type: 'string', required: true },
    { field: 'title', type: 'string', required: true },
    { field: 'content', type: 'string', required: true }
]), async (req, res) => {
    try {
        const { name, title, content } = req.body;
        const channels = req.body.channels || ['email', 'sms', 'push', 'inapp'];
        const variables = req.body.variables || [];
        const createdBy = req.user.id;

        const template = await notificationEngine.createTemplate(name, title, content, channels, variables);
        
        res.status(201).json({
            success: true,
            message: 'Notification template created successfully',
            data: template
        });
    } catch (error) {
        console.error('Create notification template error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to create notification template',
            error: error.message
        });
    }
});

// Get notification template
router.get('/templates/:templateId', authenticate, async (req, res) => {
    try {
        const { templateId } = req.params;

        const template = await notificationEngine.getTemplate(templateId);
        
        if (!template) {
            return res.status(404).json({
                success: false,
                message: 'Template not found'
            });
        }

        res.json({
            success: true,
            data: template
        });
    } catch (error) {
        console.error('Get notification template error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to fetch notification template',
            error: error.message
        });
    }
});

// List notification templates
router.get('/templates', authenticate, async (req, res) => {
    try {
        const templates = await notificationEngine.listTemplates();
        
        res.json({
            success: true,
            data: templates
        });
    } catch (error) {
        console.error('List notification templates error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to fetch notification templates',
            error: error.message
        });
    }
});

// Update notification template
router.put('/templates/:templateId', authenticate, authorize(['admin']), async (req, res) => {
    try {
        const { templateId } = req.params;
        const updates = req.body;

        const template = await notificationEngine.updateTemplate(templateId, updates);
        
        res.json({
            success: true,
            message: 'Notification template updated successfully',
            data: template
        });
    } catch (error) {
        console.error('Update notification template error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to update notification template',
            error: error.message
        });
    }
});

// ==================== USER PREFERENCES ====================

// Set user notification preference
router.post('/preferences/:userId', authenticate, validateRequest([
    { field: 'notificationType', type: 'string', required: true }
]), async (req, res) => {
    try {
        const { userId } = req.params;
        const { notificationType } = req.body;

        // Users can only update their own preferences unless they're admin
        if (userId !== req.user.id && !req.user.roles.includes('admin')) {
            return res.status(403).json({
                success: false,
                message: 'Unauthorized to update other users preferences'
            });
        }

        const preferences = {
            emailEnabled: req.body.emailEnabled !== undefined ? req.body.emailEnabled : true,
            smsEnabled: req.body.smsEnabled !== undefined ? req.body.smsEnabled : false,
            pushEnabled: req.body.pushEnabled !== undefined ? req.body.pushEnabled : true,
            inappEnabled: req.body.inappEnabled !== undefined ? req.body.inappEnabled : true,
            frequency: req.body.frequency || 'immediate',
            quietHoursStart: req.body.quietHoursStart || null,
            quietHoursEnd: req.body.quietHoursEnd || null,
            timezone: req.body.timezone || 'UTC'
        };

        const preference = await notificationEngine.setUserPreference(userId, notificationType, preferences);
        
        res.json({
            success: true,
            message: 'Notification preference set successfully',
            data: preference
        });
    } catch (error) {
        console.error('Set user notification preference error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to set notification preference',
            error: error.message
        });
    }
});

// Get user notification preference
router.get('/preferences/:userId/:notificationType', authenticate, async (req, res) => {
    try {
        const { userId, notificationType } = req.params;

        // Users can only view their own preferences unless they're admin
        if (userId !== req.user.id && !req.user.roles.includes('admin')) {
            return res.status(403).json({
                success: false,
                message: 'Unauthorized to view other users preferences'
            });
        }

        const preference = await notificationEngine.getUserPreference(userId, notificationType);
        
        res.json({
            success: true,
            data: preference
        });
    } catch (error) {
        console.error('Get user notification preference error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to fetch notification preference',
            error: error.message
        });
    }
});

// Get all user notification preferences
router.get('/preferences/:userId', authenticate, async (req, res) => {
    try {
        const { userId } = req.params;

        // Users can only view their own preferences unless they're admin
        if (userId !== req.user.id && !req.user.roles.includes('admin')) {
            return res.status(403).json({
                success: false,
                message: 'Unauthorized to view other users preferences'
            });
        }

        const preferences = await notificationEngine.getUserPreferences(userId);
        
        res.json({
            success: true,
            data: preferences
        });
    } catch (error) {
        console.error('Get user notification preferences error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to fetch notification preferences',
            error: error.message
        });
    }
});

// ==================== PUSH NOTIFICATION TOKENS ====================

// Register push notification token
router.post('/push-tokens', authenticate, validateRequest([
    { field: 'deviceType', type: 'string', required: true },
    { field: 'token', type: 'string', required: true }
]), async (req, res) => {
    try {
        const { deviceType, token } = req.body;
        const userId = req.user.id;

        const pushToken = await notificationEngine.registerPushToken(userId, deviceType, token);
        
        res.status(201).json({
            success: true,
            message: 'Push notification token registered successfully',
            data: pushToken
        });
    } catch (error) {
        console.error('Register push token error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to register push notification token',
            error: error.message
        });
    }
});

// Unregister push notification token
router.delete('/push-tokens', authenticate, validateRequest([
    { field: 'deviceType', type: 'string', required: true },
    { field: 'token', type: 'string', required: true }
]), async (req, res) => {
    try {
        const { deviceType, token } = req.body;
        const userId = req.user.id;

        const pushToken = await notificationEngine.unregisterPushToken(userId, deviceType, token);
        
        res.json({
            success: true,
            message: 'Push notification token unregistered successfully',
            data: pushToken
        });
    } catch (error) {
        console.error('Unregister push token error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to unregister push notification token',
            error: error.message
        });
    }
});

// Get user push tokens
router.get('/push-tokens', authenticate, async (req, res) => {
    try {
        const userId = req.user.id;

        const tokens = await notificationEngine.getUserPushTokens(userId);
        
        res.json({
            success: true,
            data: tokens
        });
    } catch (error) {
        console.error('Get user push tokens error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to fetch push notification tokens',
            error: error.message
        });
    }
});

// ==================== SEND NOTIFICATIONS ====================

// Send single notification
router.post('/send', authenticate, validateRequest([
    { field: 'userId', type: 'string', required: true },
    { field: 'notificationType', type: 'string', required: true }
]), async (req, res) => {
    try {
        const { userId, notificationType } = req.body;
        const data = req.body.data || {};
        const options = {
            templateId: req.body.templateId || null,
            title: req.body.title || null,
            content: req.body.content || null,
            channels: req.body.channels || null,
            priority: req.body.priority || 1,
            scheduledAt: req.body.scheduledAt || null,
            forceSend: req.body.forceSend || false
        };

        const notificationId = await notificationEngine.sendNotification(userId, notificationType, data, options);
        
        res.status(201).json({
            success: true,
            message: 'Notification sent successfully',
            data: { notificationId }
        });
    } catch (error) {
        console.error('Send notification error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to send notification',
            error: error.message
        });
    }
});

// Send bulk notifications
router.post('/send/bulk', authenticate, authorize(['admin', 'teacher']), validateRequest([
    { field: 'userIds', type: 'array', required: true },
    { field: 'notificationType', type: 'string', required: true }
]), async (req, res) => {
    try {
        const { userIds, notificationType } = req.body;
        const data = req.body.data || {};
        const options = {
            templateId: req.body.templateId || null,
            title: req.body.title || null,
            content: req.body.content || null,
            channels: req.body.channels || null,
            priority: req.body.priority || 1,
            scheduledAt: req.body.scheduledAt || null
        };

        const notificationIds = await notificationEngine.sendBulkNotification(userIds, notificationType, data, options);
        
        res.status(201).json({
            success: true,
            message: `Bulk notification sent to ${userIds.length} users`,
            data: { 
                totalUsers: userIds.length,
                queuedNotifications: notificationIds.length,
                notificationIds 
            }
        });
    } catch (error) {
        console.error('Send bulk notification error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to send bulk notification',
            error: error.message
        });
    }
});

// ==================== IN-APP NOTIFICATIONS ====================

// Get in-app notifications
router.get('/in-app', authenticate, async (req, res) => {
    try {
        const userId = req.user.id;
        const limit = parseInt(req.query.limit) || 20;

        const notifications = await notificationEngine.getInAppNotifications(userId, limit);
        
        res.json({
            success: true,
            data: notifications
        });
    } catch (error) {
        console.error('Get in-app notifications error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to fetch in-app notifications',
            error: error.message
        });
    }
});

// Mark in-app notification as read
router.put('/in-app/:notificationId/read', authenticate, async (req, res) => {
    try {
        const { notificationId } = req.params;
        const userId = req.user.id;

        await notificationEngine.markInAppNotificationAsRead(userId, notificationId);
        
        res.json({
            success: true,
            message: 'Notification marked as read successfully'
        });
    } catch (error) {
        console.error('Mark in-app notification as read error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to mark notification as read',
            error: error.message
        });
    }
});

// ==================== ANALYTICS & REPORTING ====================

// Get notification analytics
router.get('/analytics', authenticate, authorize(['admin', 'teacher']), async (req, res) => {
    try {
        const dateRange = parseInt(req.query.dateRange) || 30;

        const analytics = await notificationEngine.getNotificationAnalytics(dateRange);
        
        res.json({
            success: true,
            data: analytics
        });
    } catch (error) {
        console.error('Get notification analytics error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to fetch notification analytics',
            error: error.message
        });
    }
});

// Get user notification history
router.get('/history/:userId', authenticate, async (req, res) => {
    try {
        const { userId } = req.params;
        const limit = parseInt(req.query.limit) || 50;

        // Users can only view their own history unless they're admin
        if (userId !== req.user.id && !req.user.roles.includes('admin')) {
            return res.status(403).json({
                success: false,
                message: 'Unauthorized to view other users notification history'
            });
        }

        const history = await notificationEngine.getUserNotificationHistory(userId, limit);
        
        res.json({
            success: true,
            data: history
        });
    } catch (error) {
        console.error('Get user notification history error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to fetch notification history',
            error: error.message
        });
    }
});

// ==================== QUEUE MANAGEMENT ====================

// Get queue status
router.get('/queue/status', authenticate, authorize(['admin']), async (req, res) => {
    try {
        const query = `
            SELECT 
                status,
                COUNT(*) as count,
                MIN(created_at) as oldest,
                MAX(created_at) as newest
            FROM notification_queue 
            GROUP BY status
            ORDER BY 
                CASE status 
                    WHEN 'pending' THEN 1 
                    WHEN 'processing' THEN 2 
                    WHEN 'sent' THEN 3 
                    WHEN 'failed' THEN 4 
                    ELSE 5 
                END
        `;
        
        // Since we can't access the pool directly from the route, we'll provide a basic response
        res.json({
            success: true,
            data: {
                message: 'Queue status monitoring available in logs',
                lastUpdated: new Date().toISOString()
            }
        });
    } catch (error) {
        console.error('Get queue status error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to fetch queue status',
            error: error.message
        });
    }
});

// Process notification queue (manual trigger)
router.post('/queue/process', authenticate, authorize(['admin']), async (req, res) => {
    try {
        await notificationEngine.processNotificationQueue();
        
        res.json({
            success: true,
            message: 'Notification queue processing initiated'
        });
    } catch (error) {
        console.error('Process notification queue error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to process notification queue',
            error: error.message
        });
    }
});

// Retry failed notifications
router.post('/queue/retry', authenticate, authorize(['admin']), async (req, res) => {
    try {
        const olderThanHours = parseInt(req.query.olderThanHours) || 24;
        
        const retriedCount = await notificationEngine.retryFailedNotifications(olderThanHours);
        
        res.json({
            success: true,
            message: `Retried ${retriedCount} failed notifications`
        });
    } catch (error) {
        console.error('Retry failed notifications error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to retry failed notifications',
            error: error.message
        });
    }
});

// ==================== CHANNEL CONFIGURATION ====================

// Test email notification
router.post('/test/email', authenticate, authorize(['admin']), validateRequest([
    { field: 'recipientEmail', type: 'email', required: true },
    { field: 'subject', type: 'string', required: true },
    { field: 'content', type: 'string', required: true }
]), async (req, res) => {
    try {
        const { recipientEmail, subject, content } = req.body;
        
        const testNotification = {
            recipient_email: recipientEmail,
            title: subject,
            content: content,
            data: { test: true }
        };
        
        const result = await notificationEngine.sendEmailNotification(testNotification);
        
        if (result.success) {
            res.json({
                success: true,
                message: 'Test email sent successfully',
                data: result
            });
        } else {
            res.status(500).json({
                success: false,
                message: 'Failed to send test email',
                error: result.error
            });
        }
    } catch (error) {
        console.error('Test email notification error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to send test email',
            error: error.message
        });
    }
});

// Test SMS notification
router.post('/test/sms', authenticate, authorize(['admin']), validateRequest([
    { field: 'recipientPhone', type: 'string', required: true },
    { field: 'message', type: 'string', required: true }
]), async (req, res) => {
    try {
        const { recipientPhone, message } = req.body;
        
        const testNotification = {
            recipient_phone: recipientPhone,
            title: 'Test SMS',
            content: message,
            data: { test: true }
        };
        
        const result = await notificationEngine.sendSMSNotification(testNotification);
        
        if (result.success) {
            res.json({
                success: true,
                message: 'Test SMS sent successfully',
                data: result
            });
        } else {
            res.status(500).json({
                success: false,
                message: 'Failed to send test SMS',
                error: result.error
            });
        }
    } catch (error) {
        console.error('Test SMS notification error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to send test SMS',
            error: error.message
        });
    }
});

// Test push notification
router.post('/test/push', authenticate, async (req, res) => {
    try {
        const userId = req.user.id;
        const title = req.body.title || 'Test Push Notification';
        const content = req.body.content || 'This is a test push notification from AcademyEngine';
        
        const testNotification = {
            user_id: userId,
            title: title,
            content: content,
            data: { test: true, timestamp: new Date().toISOString() }
        };
        
        const result = await notificationEngine.sendPushNotification(testNotification);
        
        if (result.success) {
            res.json({
                success: true,
                message: 'Test push notification sent successfully',
                data: result
            });
        } else {
            res.status(500).json({
                success: false,
                message: 'Failed to send test push notification',
                error: result.error
            });
        }
    } catch (error) {
        console.error('Test push notification error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to send test push notification',
            error: error.message
        });
    }
});

// ==================== HEALTH CHECK ====================

// Get notification engine health status
router.get('/health', async (req, res) => {
    try {
        const healthStatus = notificationEngine.getHealthStatus();
        
        res.json({
            success: true,
            data: healthStatus
        });
    } catch (error) {
        console.error('Notification engine health check error:', error);
        res.status(500).json({
            success: false,
            message: 'Health check failed',
            error: error.message
        });
    }
});

module.exports = router;