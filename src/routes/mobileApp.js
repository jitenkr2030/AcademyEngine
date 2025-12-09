/**
 * Mobile App Backend Routes
 * Mobile-optimized API endpoints with offline support and push notifications
 */

const express = require('express');
const router = express.Router();
const mobileAppBackendEngine = require('../engines/mobileAppBackendEngine');
const auth = require('../middleware/auth');
const upload = require('../middleware/upload');

// Apply authentication to all routes
router.use(auth.authenticate);

// Register device for push notifications
router.post('/devices/register', async (req, res) => {
    try {
        const userId = req.user.userId;
        const { deviceToken, platform, appVersion, deviceInfo } = req.body;
        
        if (!deviceToken || !platform || !appVersion) {
            return res.status(400).json({
                success: false,
                message: 'deviceToken, platform, and appVersion are required'
            });
        }
        
        const device = await mobileAppBackendEngine.registerDevice(
            userId,
            deviceToken,
            platform,
            appVersion,
            deviceInfo
        );
        
        res.json({
            success: true,
            message: 'Device registered successfully',
            data: device
        });
    } catch (error) {
        console.error('Register device error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to register device',
            error: error.message
        });
    }
});

// Update device information
router.put('/devices/:deviceToken', async (req, res) => {
    try {
        const { deviceToken } = req.params;
        const { deviceInfo } = req.body;
        
        const device = await mobileAppBackendEngine.updateDeviceInfo(deviceToken, deviceInfo);
        
        if (!device) {
            return res.status(404).json({
                success: false,
                message: 'Device not found'
            });
        }
        
        res.json({
            success: true,
            message: 'Device updated successfully',
            data: device
        });
    } catch (error) {
        console.error('Update device error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to update device',
            error: error.message
        });
    }
});

// Get user's registered devices
router.get('/devices', async (req, res) => {
    try {
        const userId = req.user.userId;
        
        const devices = await mobileAppBackendEngine.getUserDevices(userId);
        
        res.json({
            success: true,
            data: devices
        });
    } catch (error) {
        console.error('Get user devices error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to get user devices',
            error: error.message
        });
    }
});

// Create mobile session
router.post('/sessions', async (req, res) => {
    try {
        const userId = req.user.userId;
        const { deviceToken, sessionData } = req.body;
        
        if (!deviceToken) {
            return res.status(400).json({
                success: false,
                message: 'deviceToken is required'
            });
        }
        
        const session = await mobileAppBackendEngine.createMobileSession(
            userId,
            deviceToken,
            sessionData
        );
        
        res.json({
            success: true,
            message: 'Mobile session created successfully',
            data: session
        });
    } catch (error) {
        console.error('Create mobile session error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to create mobile session',
            error: error.message
        });
    }
});

// Validate mobile session
router.get('/sessions/:sessionId/validate', async (req, res) => {
    try {
        const { sessionId } = req.params;
        
        const session = await mobileAppBackendEngine.validateMobileSession(sessionId);
        
        if (!session) {
            return res.status(401).json({
                success: false,
                message: 'Invalid or expired session'
            });
        }
        
        res.json({
            success: true,
            message: 'Session is valid',
            data: {
                sessionId,
                userId: session.userId,
                expiresAt: session.expiresAt
            }
        });
    } catch (error) {
        console.error('Validate session error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to validate session',
            error: error.message
        });
    }
});

// Revoke mobile session
router.delete('/sessions/:sessionId', async (req, res) => {
    try {
        const { sessionId } = req.params;
        
        const session = await mobileAppBackendEngine.revokeMobileSession(sessionId);
        
        if (!session) {
            return res.status(404).json({
                success: false,
                message: 'Session not found'
            });
        }
        
        res.json({
            success: true,
            message: 'Session revoked successfully'
        });
    } catch (error) {
        console.error('Revoke session error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to revoke session',
            error: error.message
        });
    }
});

// Get offline data for synchronization
router.get('/sync', async (req, res) => {
    try {
        const userId = req.user.userId;
        const { lastSync } = req.query;
        
        const lastSyncTimestamp = lastSync ? new Date(lastSync) : null;
        const syncData = await mobileAppBackendEngine.getOfflineData(userId, lastSyncTimestamp);
        
        res.json({
            success: true,
            data: syncData
        });
    } catch (error) {
        console.error('Get offline data error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to get offline data',
            error: error.message
        });
    }
});

// Upload media file
router.post('/media/upload', upload.single('file'), async (req, res) => {
    try {
        const userId = req.user.userId;
        const { mediaType, metadata } = req.body;
        
        if (!req.file) {
            return res.status(400).json({
                success: false,
                message: 'No file uploaded'
            });
        }
        
        const mediaRecord = await mobileAppBackendEngine.uploadMedia(
            userId,
            req.file,
            mediaType || 'general',
            metadata ? JSON.parse(metadata) : {}
        );
        
        res.json({
            success: true,
            message: 'Media uploaded successfully',
            data: mediaRecord
        });
    } catch (error) {
        console.error('Upload media error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to upload media',
            error: error.message
        });
    }
});

// Track app usage analytics
router.post('/analytics/track', async (req, res) => {
    try {
        const userId = req.user.userId;
        const { sessionId, event, properties } = req.body;
        
        if (!event) {
            return res.status(400).json({
                success: false,
                message: 'Event is required'
            });
        }
        
        const analytics = await mobileAppBackendEngine.trackAppUsage(
            userId,
            sessionId,
            event,
            properties || {}
        );
        
        res.json({
            success: true,
            message: 'Analytics tracked successfully',
            data: analytics
        });
    } catch (error) {
        console.error('Track analytics error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to track analytics',
            error: error.message
        });
    }
});

// Get app usage analytics
router.get('/analytics', async (req, res) => {
    try {
        const userId = req.user.userId;
        const { timeframe = '7d' } = req.query;
        
        const analytics = await mobileAppBackendEngine.getAppAnalytics(userId, timeframe);
        
        res.json({
            success: true,
            data: analytics
        });
    } catch (error) {
        console.error('Get analytics error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to get analytics',
            error: error.message
        });
    }
});

// Report app crash
router.post('/crash-report', async (req, res) => {
    try {
        const userId = req.user.userId;
        const { sessionId, crashData } = req.body;
        
        if (!crashData) {
            return res.status(400).json({
                success: false,
                message: 'crashData is required'
            });
        }
        
        const crashReport = await mobileAppBackendEngine.reportCrash(
            userId,
            sessionId,
            crashData
        );
        
        res.json({
            success: true,
            message: 'Crash report submitted successfully',
            data: crashReport
        });
    } catch (error) {
        console.error('Report crash error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to report crash',
            error: error.message
        });
    }
});

// Check for app updates
router.get('/updates/check', async (req, res) => {
    try {
        const { currentVersion, platform } = req.query;
        
        if (!currentVersion || !platform) {
            return res.status(400).json({
                success: false,
                message: 'currentVersion and platform are required'
            });
        }
        
        const update = await mobileAppBackendEngine.checkForUpdates(currentVersion, platform);
        
        res.json({
            success: true,
            data: {
                updateAvailable: !!update,
                update: update
            }
        });
    } catch (error) {
        console.error('Check updates error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to check for updates',
            error: error.message
        });
    }
});

// Submit app feedback
router.post('/feedback', async (req, res) => {
    try {
        const userId = req.user.userId;
        const { feedbackType, rating, message, deviceInfo } = req.body;
        
        if (!feedbackType || !message) {
            return res.status(400).json({
                success: false,
                message: 'feedbackType and message are required'
            });
        }
        
        const feedback = await mobileAppBackendEngine.submitFeedback(
            userId,
            feedbackType,
            rating,
            message,
            deviceInfo
        );
        
        res.json({
            success: true,
            message: 'Feedback submitted successfully',
            data: feedback
        });
    } catch (error) {
        console.error('Submit feedback error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to submit feedback',
            error: error.message
        });
    }
});

// Get feature flags
router.get('/feature-flags', async (req, res) => {
    try {
        const userId = req.user.userId;
        const { platform } = req.query;
        
        if (!platform) {
            return res.status(400).json({
                success: false,
                message: 'platform is required'
            });
        }
        
        const flags = await mobileAppBackendEngine.getFeatureFlags(userId, platform);
        
        res.json({
            success: true,
            data: flags
        });
    } catch (error) {
        console.error('Get feature flags error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to get feature flags',
            error: error.message
        });
    }
});

// Send push notification (admin/teacher only)
router.post('/notifications/send', async (req, res) => {
    try {
        const { targetUserId, title, message, data, notificationType } = req.body;
        
        if (!targetUserId || !title || !message) {
            return res.status(400).json({
                success: false,
                message: 'targetUserId, title, and message are required'
            });
        }
        
        // Get user's devices
        const devices = await mobileAppBackendEngine.getUserDevices(targetUserId);
        const deviceTokens = devices.map(device => device.device_token);
        
        if (deviceTokens.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'No registered devices found for user'
            });
        }
        
        const results = await mobileAppBackendEngine.sendBulkPushNotifications(
            deviceTokens,
            title,
            message,
            data || {},
            notificationType || 'general'
        );
        
        const successful = results.filter(r => r.success).length;
        const failed = results.filter(r => !r.success).length;
        
        res.json({
            success: true,
            message: `Push notifications sent: ${successful} successful, ${failed} failed`,
            data: {
                total: results.length,
                successful,
                failed,
                results
            }
        });
    } catch (error) {
        console.error('Send push notification error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to send push notifications',
            error: error.message
        });
    }
});

// Mobile-optimized grades endpoint
router.get('/grades', async (req, res) => {
    try {
        const userId = req.user.userId;
        const { subjectId, limit = 20 } = req.query;
        
        let query = `
            SELECT 
                g.id,
                g.score,
                g.percentage,
                g.grade,
                g.comments,
                g.recorded_date,
                su.name as subject_name,
                ac.assessment_type,
                ac.description as assessment_description,
                ac.max_score,
                ac.assessment_date,
                ac.academic_year,
                ac.semester
            FROM grades g
            JOIN subjects su ON su.id = g.subject_id
            JOIN assessment_components ac ON ac.id = g.assessment_component_id
            WHERE g.student_id = $1
        `;
        const params = [userId];
        
        if (subjectId) {
            query += ` AND g.subject_id = $${params.length + 1}`;
            params.push(subjectId);
        }
        
        query += ` ORDER BY ac.assessment_date DESC LIMIT $${params.length + 1}`;
        params.push(parseInt(limit));
        
        const result = await mobileAppBackendEngine.db.query(query, params);
        
        res.json({
            success: true,
            data: result.rows
        });
    } catch (error) {
        console.error('Get mobile grades error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to get grades',
            error: error.message
        });
    }
});

// Mobile-optimized attendance endpoint
router.get('/attendance', async (req, res) => {
    try {
        const userId = req.user.userId;
        const { days = 30 } = req.query;
        
        const result = await mobileAppBackendEngine.db.query(`
            SELECT 
                ar.date,
                ar.status,
                ar.notes,
                c.name as class_name,
                t.first_name as teacher_first_name,
                t.last_name as teacher_last_name
            FROM attendance_records ar
            LEFT JOIN classes c ON c.id = ar.class_id
            LEFT JOIN teachers t ON t.id = ar.teacher_id
            WHERE ar.student_id = $1 
            AND ar.date >= NOW() - INTERVAL '${days} days'
            ORDER BY ar.date DESC
        `, [userId]);
        
        // Calculate summary
        const summary = {
            total_days: result.rows.length,
            present: result.rows.filter(r => r.status === 'present').length,
            absent: result.rows.filter(r => r.status === 'absent').length,
            late: result.rows.filter(r => r.status === 'late').length,
            excused: result.rows.filter(r => r.status === 'excused').length
        };
        
        summary.attendance_rate = summary.total_days > 0 
            ? Math.round((summary.present / summary.total_days) * 100) 
            : 0;
        
        res.json({
            success: true,
            data: {
                records: result.rows,
                summary
            }
        });
    } catch (error) {
        console.error('Get mobile attendance error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to get attendance',
            error: error.message
        });
    }
});

// Mobile-optimized assignments endpoint
router.get('/assignments', async (req, res) => {
    try {
        const userId = req.user.userId;
        const { status = 'all', limit = 10 } = req.query;
        
        let query = `
            SELECT 
                a.id,
                a.title,
                a.description,
                a.due_date,
                a.max_points,
                a.instructions,
                su.name as subject_name,
                c.name as class_name,
                s.submission_date,
                s.score as submission_score,
                s.feedback,
                s.status as submission_status,
                CASE 
                    WHEN s.id IS NOT NULL THEN 'submitted'
                    WHEN a.due_date < NOW() THEN 'overdue'
                    WHEN a.due_date >= NOW() THEN 'pending'
                    ELSE 'pending'
                END as assignment_status
            FROM assignments a
            JOIN subjects su ON su.id = a.subject_id
            JOIN classes c ON c.id = a.class_id
            LEFT JOIN assignment_submissions s ON s.assignment_id = a.id AND s.student_id = $1
            WHERE a.class_id = (
                SELECT current_class_id FROM students WHERE id = $1
            )
        `;
        const params = [userId];
        
        if (status === 'submitted') {
            query += ` AND s.id IS NOT NULL`;
        } else if (status === 'pending') {
            query += ` AND s.id IS NULL AND a.due_date >= NOW()`;
        } else if (status === 'overdue') {
            query += ` AND s.id IS NULL AND a.due_date < NOW()`;
        }
        
        query += ` ORDER BY a.due_date ASC LIMIT $${params.length + 1}`;
        params.push(parseInt(limit));
        
        const result = await mobileAppBackendEngine.db.query(query, params);
        
        res.json({
            success: true,
            data: result.rows
        });
    } catch (error) {
        console.error('Get mobile assignments error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to get assignments',
            error: error.message
        });
    }
});

// Mobile-optimized notifications endpoint
router.get('/notifications', async (req, res) => {
    try {
        const userId = req.user.userId;
        const { limit = 50, unreadOnly = false } = req.query;
        
        let query = `
            SELECT 
                n.id,
                n.type,
                n.title,
                n.message,
                n.data,
                n.is_read,
                n.created_at,
                n.read_at
            FROM notifications n
            WHERE n.user_id = $1
        `;
        const params = [userId];
        
        if (unreadOnly === 'true') {
            query += ` AND n.is_read = false`;
        }
        
        query += ` ORDER BY n.created_at DESC LIMIT $${params.length + 1}`;
        params.push(parseInt(limit));
        
        const result = await mobileAppBackendEngine.db.query(query, params);
        
        // Get unread count
        const unreadCount = await mobileAppBackendEngine.db.query(`
            SELECT COUNT(*) as count FROM notifications 
            WHERE user_id = $1 AND is_read = false
        `, [userId]);
        
        res.json({
            success: true,
            data: {
                notifications: result.rows,
                unread_count: parseInt(unreadCount.rows[0].count)
            }
        });
    } catch (error) {
        console.error('Get mobile notifications error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to get notifications',
            error: error.message
        });
    }
});

// Mark notification as read
router.put('/notifications/:notificationId/read', async (req, res) => {
    try {
        const userId = req.user.userId;
        const { notificationId } = req.params;
        
        const result = await mobileAppBackendEngine.db.query(`
            UPDATE notifications 
            SET is_read = true, read_at = NOW()
            WHERE id = $1 AND user_id = $2
            RETURNING *
        `, [notificationId, userId]);
        
        if (result.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'Notification not found'
            });
        }
        
        res.json({
            success: true,
            message: 'Notification marked as read',
            data: result.rows[0]
        });
    } catch (error) {
        console.error('Mark notification read error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to mark notification as read',
            error: error.message
        });
    }
});

module.exports = router;