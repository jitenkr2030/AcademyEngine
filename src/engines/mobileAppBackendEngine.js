/**
 * Mobile App Backend Engine
 * Comprehensive mobile application backend with offline support and push notifications
 * 
 * Features:
 * - Push notification management
 * - Offline data synchronization
 * - Mobile-optimized API endpoints
 * - App version management
 * - Mobile user sessions
 * - Location-based services
 * - Media upload and processing
 * - Mobile analytics
 * - App crash reporting
 * - Feature flags and A/B testing
 */

const db = require('../config/database');
const notificationEngine = require('./notificationEngine');
const redis = require('redis');
const jwt = require('jsonwebtoken');

class MobileAppBackendEngine {
    constructor() {
        this.name = 'MobileAppBackendEngine';
        this.version = '1.0.0';
        this.description = 'Mobile App Backend for comprehensive mobile support';
        this.initialized = false;
        this.redisClient = null;
        this.pushNotificationService = null;
    }

    async initialize() {
        try {
            console.log('Initializing Mobile App Backend Engine...');
            
            // Initialize Redis client for caching and sessions
            this.redisClient = redis.createClient({
                host: process.env.REDIS_HOST || 'localhost',
                port: process.env.REDIS_PORT || 6379,
                password: process.env.REDIS_PASSWORD || null,
                db: process.env.REDIS_DB || 0
            });
            
            await this.redisClient.connect();
            
            // Initialize notification engine
            if (notificationEngine) {
                await notificationEngine.initialize();
            }

            // Initialize push notification service
            await this.initializePushNotificationService();

            this.initialized = true;
            console.log('Mobile App Backend Engine initialized successfully');
            return true;
        } catch (error) {
            console.error('Failed to initialize Mobile App Backend Engine:', error);
            throw error;
        }
    }

    /**
     * Initialize push notification service
     */
    async initializePushNotificationService() {
        try {
            // Initialize FCM for Android
            if (process.env.FCM_SERVER_KEY) {
                const FCM = require('fcm-node');
                this.pushNotificationService = new FCM(process.env.FCM_SERVER_KEY);
            }
            
            // Initialize APNs for iOS (placeholder)
            if (process.env.APNS_KEY_ID && process.env.APNS_TEAM_ID) {
                // APNs initialization would go here
                console.log('APNs service configured');
            }
            
            console.log('Push notification services initialized');
        } catch (error) {
            console.error('Failed to initialize push notification service:', error);
        }
    }

    /**
     * Register device for push notifications
     */
    async registerDevice(userId, deviceToken, platform, appVersion, deviceInfo = {}) {
        const result = await db.query(`
            INSERT INTO mobile_devices 
            (user_id, device_token, platform, app_version, device_info, is_active, last_seen, created_at)
            VALUES ($1, $2, $3, $4, $5, true, NOW(), NOW())
            ON CONFLICT (device_token) 
            DO UPDATE SET 
                user_id = EXCLUDED.user_id,
                platform = EXCLUDED.platform,
                app_version = EXCLUDED.app_version,
                device_info = EXCLUDED.device_info,
                is_active = EXCLUDED.is_active,
                last_seen = NOW(),
                updated_at = NOW()
            RETURNING *
        `, [userId, deviceToken, platform, appVersion, JSON.stringify(deviceInfo)]);

        // Log device registration
        await this.logMobileActivity(userId, 'device_registered', {
            deviceToken: deviceToken.substring(0, 10) + '...',
            platform,
            appVersion
        });

        return result.rows[0];
    }

    /**
     * Update device information
     */
    async updateDeviceInfo(deviceToken, deviceInfo = {}) {
        const result = await db.query(`
            UPDATE mobile_devices 
            SET device_info = $1, last_seen = NOW(), updated_at = NOW()
            WHERE device_token = $2 AND is_active = true
            RETURNING *
        `, [JSON.stringify(deviceInfo), deviceToken]);

        return result.rows[0];
    }

    /**
     * Send push notification to device
     */
    async sendPushNotification(deviceToken, title, message, data = {}, notificationType = 'general') {
        try {
            if (!this.pushNotificationService) {
                console.warn('Push notification service not available');
                return null;
            }

            const message_data = {
                title,
                body: message,
                ...data,
                notification_type: notificationType,
                timestamp: Date.now()
            };

            // Prepare notification message
            const fcmMessage = {
                to: deviceToken,
                notification: {
                    title,
                    body: message,
                    sound: 'default',
                    badge: 1
                },
                data: message_data,
                priority: 'high',
                content_available: true
            };

            // Send notification
            const response = await this.pushNotificationService.send(fcmMessage);
            
            // Log notification sent
            await this.logNotificationDelivery(deviceToken, notificationType, 'push', 'sent');
            
            return response;
        } catch (error) {
            console.error('Failed to send push notification:', error);
            
            // Log failed delivery
            await this.logNotificationDelivery(deviceToken, notificationType, 'push', 'failed', error.message);
            
            throw error;
        }
    }

    /**
     * Send push notification to multiple devices
     */
    async sendBulkPushNotifications(deviceTokens, title, message, data = {}, notificationType = 'general') {
        const results = [];
        
        for (const deviceToken of deviceTokens) {
            try {
                const result = await this.sendPushNotification(deviceToken, title, message, data, notificationType);
                results.push({ deviceToken, success: true, result });
            } catch (error) {
                results.push({ deviceToken, success: false, error: error.message });
            }
        }
        
        return results;
    }

    /**
     * Get user's registered devices
     */
    async getUserDevices(userId) {
        const result = await db.query(`
            SELECT 
                *,
                CASE 
                    WHEN last_seen > NOW() - INTERVAL '24 hours' THEN 'active'
                    WHEN last_seen > NOW() - INTERVAL '7 days' THEN 'recent'
                    ELSE 'inactive'
                END as device_status
            FROM mobile_devices 
            WHERE user_id = $1 AND is_active = true
            ORDER BY last_seen DESC
        `, [userId]);

        return result.rows;
    }

    /**
     * Create mobile session
     */
    async createMobileSession(userId, deviceToken, sessionData = {}) {
        const sessionId = `mobile_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
        const expiresAt = new Date(Date.now() + (30 * 24 * 60 * 60 * 1000)); // 30 days

        // Store session in Redis
        await this.redisClient.setEx(
            `mobile_session:${sessionId}`,
            30 * 24 * 60 * 60, // 30 days in seconds
            JSON.stringify({
                userId,
                deviceToken,
                ...sessionData,
                createdAt: new Date().toISOString(),
                expiresAt: expiresAt.toISOString()
            })
        );

        // Create session record in database
        const result = await db.query(`
            INSERT INTO mobile_sessions 
            (session_id, user_id, device_token, expires_at, session_data, is_active, created_at)
            VALUES ($1, $2, $3, $4, $5, true, NOW())
            RETURNING *
        `, [sessionId, userId, deviceToken, expiresAt, JSON.stringify(sessionData)]);

        await this.logMobileActivity(userId, 'session_created', {
            sessionId,
            deviceToken: deviceToken.substring(0, 10) + '...'
        });

        return {
            sessionId,
            expiresAt,
            session: result.rows[0]
        };
    }

    /**
     * Validate mobile session
     */
    async validateMobileSession(sessionId) {
        // Check Redis first
        const sessionData = await this.redisClient.get(`mobile_session:${sessionId}`);
        if (sessionData) {
            const session = JSON.parse(sessionData);
            if (new Date(session.expiresAt) > new Date()) {
                return session;
            }
        }

        // Fallback to database
        const result = await db.query(`
            SELECT * FROM mobile_sessions 
            WHERE session_id = $1 AND is_active = true AND expires_at > NOW()
        `, [sessionId]);

        if (result.rows.length === 0) {
            return null;
        }

        const session = result.rows[0];
        
        // Update last seen
        await db.query(`
            UPDATE mobile_sessions 
            SET last_seen = NOW() 
            WHERE session_id = $1
        `, [sessionId]);

        return session;
    }

    /**
     * Revoke mobile session
     */
    async revokeMobileSession(sessionId) {
        // Remove from Redis
        await this.redisClient.del(`mobile_session:${sessionId}`);

        // Update database
        const result = await db.query(`
            UPDATE mobile_sessions 
            SET is_active = false, revoked_at = NOW()
            WHERE session_id = $1
            RETURNING *
        `, [sessionId]);

        if (result.rows.length > 0) {
            await this.logMobileActivity(result.rows[0].user_id, 'session_revoked', { sessionId });
        }

        return result.rows[0];
    }

    /**
     * Get offline data for synchronization
     */
    async getOfflineData(userId, lastSyncTimestamp = null) {
        const syncData = {};

        // Get updated grades since last sync
        if (!lastSyncTimestamp) {
            lastSyncTimestamp = new Date(Date.now() - (7 * 24 * 60 * 60 * 1000)); // Default 7 days
        }

        const grades = await db.query(`
            SELECT 
                g.*,
                su.name as subject_name,
                ac.assessment_type,
                ac.description as assessment_description
            FROM grades g
            JOIN subjects su ON su.id = g.subject_id
            JOIN assessment_components ac ON ac.id = g.assessment_component_id
            WHERE g.student_id = $1 AND g.updated_at > $2
            ORDER BY g.updated_at DESC
        `, [userId, lastSyncTimestamp]);
        syncData.grades = grades.rows;

        // Get updated attendance records
        const attendance = await db.query(`
            SELECT 
                ar.*,
                c.name as class_name,
                t.first_name as teacher_first_name,
                t.last_name as teacher_last_name
            FROM attendance_records ar
            LEFT JOIN classes c ON c.id = ar.class_id
            LEFT JOIN teachers t ON t.id = ar.teacher_id
            WHERE ar.student_id = $1 AND ar.updated_at > $2
            ORDER BY ar.updated_at DESC
        `, [userId, lastSyncTimestamp]);
        syncData.attendance = attendance.rows;

        // Get updated assignments
        const assignments = await db.query(`
            SELECT 
                a.*,
                su.name as subject_name,
                c.name as class_name
            FROM assignments a
            JOIN subjects su ON su.id = a.subject_id
            JOIN classes c ON c.id = a.class_id
            WHERE a.class_id = (
                SELECT current_class_id FROM students WHERE id = $1
            ) AND a.updated_at > $2
            ORDER BY a.updated_at DESC
        `, [userId, lastSyncTimestamp]);
        syncData.assignments = assignments.rows;

        // Get new notifications
        const notifications = await db.query(`
            SELECT * FROM notifications 
            WHERE user_id = $1 AND created_at > $2 AND is_read = false
            ORDER BY created_at DESC
        `, [userId, lastSyncTimestamp]);
        syncData.notifications = notifications.rows;

        // Get announcements
        const announcements = await db.query(`
            SELECT * FROM announcements 
            WHERE created_at > $2 AND (target_audience = 'all' OR target_audience = 'students')
            ORDER BY created_at DESC
        `, [userId, lastSyncTimestamp]);
        syncData.announcements = announcements.rows;

        syncData.lastSyncTimestamp = new Date().toISOString();

        return syncData;
    }

    /**
     * Upload media file
     */
    async uploadMedia(userId, file, mediaType = 'general', metadata = {}) {
        try {
            const fileName = `${Date.now()}_${file.originalname}`;
            const filePath = `uploads/mobile/${mediaType}/${fileName}`;
            
            // In a real implementation, you would upload to cloud storage
            // For now, we'll simulate the upload process
            
            const mediaRecord = await db.query(`
                INSERT INTO mobile_media 
                (user_id, file_name, file_path, file_size, mime_type, media_type, metadata, is_processed, created_at)
                VALUES ($1, $2, $3, $4, $5, $6, $7, false, NOW())
                RETURNING *
            `, [
                userId,
                file.originalname,
                filePath,
                file.size,
                file.mimetype,
                mediaType,
                JSON.stringify(metadata)
            ]);

            // Process media asynchronously (image compression, thumbnail generation, etc.)
            this.processMediaAsync(mediaRecord.rows[0]);

            await this.logMobileActivity(userId, 'media_uploaded', {
                fileName: file.originalname,
                fileSize: file.size,
                mediaType
            });

            return mediaRecord.rows[0];
        } catch (error) {
            console.error('Media upload error throw error;
        }
    }

    /**
     * Process media asynchronously
     */
    async processMediaAsync(mediaRecord) {
        try {
            // Simulate media processing
            await new Promise(resolve => setTimeout(resolve, 2000));
            
           :', error);
            // Update processing status
            await db.query(`
                UPDATE mobile_media 
                SET is_processed = true, processed_at = NOW()
                WHERE id = $1
            `, [mediaRecord.id]);
            
            console.log(`Media processed: ${mediaRecord.file_name}`);
        } catch (error) {
            console.error('Media processing error:', error);
        }
    }

    /**
     * Track app usage analytics
     */
    async trackAppUsage(userId, sessionId, event, properties = {}) {
        const result = await db.query(`
            INSERT INTO mobile_analytics 
            (user_id, session_id, event, properties, timestamp, created_at)
            VALUES ($1, $2, $3, $4, NOW(), NOW())
            RETURNING *
        `, [userId, sessionId, event, JSON.stringify(properties)]);

        // Cache recent events in Redis for real-time analytics
        await this.redisClient.lpush(
            `mobile_analytics:${userId}`,
            JSON.stringify({
                event,
                properties,
                timestamp: new Date().toISOString()
            })
        );
        
        // Keep only last 100 events in cache
        await this.redisClient.ltrim(`mobile_analytics:${userId}`, 0, 99);

        return result.rows[0];
    }

    /**
     * Get app usage analytics
     */
    async getAppAnalytics(userId, timeframe = '7d') {
        const result = await db.query(`
            SELECT 
                event,
                COUNT(*) as count,
                DATE_TRUNC('day', created_at) as date
            FROM mobile_analytics 
            WHERE user_id = $1 AND created_at >= NOW() - INTERVAL $2
            GROUP BY event, DATE_TRUNC('day', created_at)
            ORDER BY date DESC, count DESC
        `, [userId, timeframe]);

        return result.rows;
    }

    /**
     * Report app crash
     */
    async reportCrash(userId, sessionId, crashData) {
        const result = await db.query(`
            INSERT INTO mobile_crashes 
            (user_id, session_id, app_version, platform, crash_type, stack_trace, device_info, created_at)
            VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())
            RETURNING *
        `, [
            userId,
            sessionId,
            crashData.appVersion,
            crashData.platform,
            crashData.crashType,
            crashData.stackTrace,
            JSON.stringify(crashData.deviceInfo)
        ]);

        await this.logMobileActivity(userId, 'app_crash', {
            crashType: crashData.crashType,
            appVersion: crashData.appVersion
        });

        return result.rows[0];
    }

    /**
     * Check for app updates
     */
    async checkForUpdates(currentVersion, platform) {
        const result = await db.query(`
            SELECT * FROM app_versions 
            WHERE platform = $1 AND version > $2 AND is_active = true
            ORDER BY version DESC
            LIMIT 1
        `, [platform, currentVersion]);

        return result.rows[0] || null;
    }

    /**
     * Submit app feedback
     */
    async submitFeedback(userId, feedbackType, rating, message, deviceInfo = {}) {
        const result = await db.query(`
            INSERT INTO mobile_feedback 
            (user_id, feedback_type, rating, message, device_info, created_at)
            VALUES ($1, $2, $3, $4, $5, NOW())
            RETURNING *
        `, [userId, feedbackType, rating, message, JSON.stringify(deviceInfo)]);

        await this.logMobileActivity(userId, 'feedback_submitted', {
            feedbackType,
            rating
        });

        return result.rows[0];
    }

    /**
     * Get feature flags for user
     */
    async getFeatureFlags(userId, platform) {
        // Check cache first
        const cachedFlags = await this.redisClient.get(`feature_flags:${userId}:${platform}`);
        if (cachedFlags) {
            return JSON.parse(cachedFlags);
        }

        const result = await db.query(`
            SELECT 
                ff.*,
                CASE 
                    WHEN ff.target_audience = 'all' THEN true
                    WHEN ff.target_audience = 'beta' AND EXISTS (
                        SELECT 1 FROM users WHERE id = $1 AND is_beta_tester = true
                    ) THEN true
                    ELSE false
                END as enabled
            FROM feature_flags ff
            WHERE ff.platform = $2 AND ff.is_active = true
            ORDER BY ff.priority DESC
        `, [userId, platform]);

        const flags = {};
        result.rows.forEach(flag => {
            flags[flag.flag_name] = {
                enabled: flag.enabled,
                value: flag.flag_value,
                config: flag.flag_config
            };
        });

        // Cache for 1 hour
        await this.redisClient.setEx(
            `feature_flags:${userId}:${platform}`,
            3600,
            JSON.stringify(flags)
        );

        return flags;
    }

    /**
     * Log mobile activity
     */
    async logMobileActivity(userId, activityType, details = {}) {
        try {
            await db.query(`
                INSERT INTO mobile_activity_logs
                (user_id, activity_type, details, ip_address, user_agent, created_at)
                VALUES ($1, $2, $3, $4, $5, NOW())
            `, [
                userId,
                activityType,
                JSON.stringify(details),
                null, // IP would be captured from request
                null  // User agent would be captured from request
            ]);
        } catch (error) {
            console.error('Failed to log mobile activity:', error);
        }
    }

    /**
     * Log notification delivery
     */
    async logNotificationDelivery(deviceToken, notificationType, channel, status, errorMessage = null) {
        try {
            await db.query(`
                INSERT INTO notification_delivery_logs
                (device_token, notification_type, channel, status, error_message, delivered_at, created_at)
                VALUES ($1, $2, $3, $4, $5, NOW(), NOW())
            `, [deviceToken, notificationType, channel, status, errorMessage]);
        } catch (error) {
            console.error('Failed to log notification delivery:', error);
        }
    }

    /**
     * Get mobile analytics summary
     */
    async getMobileAnalyticsSummary(timeframe = '30d') {
        const analytics = {};

        // Active users
        const activeUsers = await db.query(`
            SELECT COUNT(DISTINCT user_id) as active_users
            FROM mobile_activity_logs
            WHERE created_at >= NOW() - INTERVAL $1
        `, [timeframe]);
        analytics.active_users = activeUsers.rows[0];

        // Platform distribution
        const platformDist = await db.query(`
            SELECT 
                platform,
                COUNT(DISTINCT user_id) as user_count
            FROM mobile_devices
            WHERE last_seen >= NOW() - INTERVAL $1
            GROUP BY platform
        `, [timeframe]);
        analytics.platform_distribution = platformDist.rows;

        // Crash reports
        const crashes = await db.query(`
            SELECT 
                COUNT(*) as total_crashes,
                COUNT(DISTINCT user_id) as affected_users
            FROM mobile_crashes
            WHERE created_at >= NOW() - INTERVAL $1
        `, [timeframe]);
        analytics.crashes = crashes.rows[0];

        // Push notification delivery rate
        const deliveryStats = await db.query(`
            SELECT 
                COUNT(CASE WHEN status = 'sent' THEN 1 END) as sent,
                COUNT(CASE WHEN status = 'failed' THEN 1 END) as failed,
                ROUND(
                    COUNT(CASE WHEN status = 'sent' THEN 1 END)::decimal / 
                    NULLIF(COUNT(*), 0) * 100, 2
                ) as delivery_rate
            FROM notification_delivery_logs
            WHERE created_at >= NOW() - INTERVAL $1
        `, [timeframe]);
        analytics.notification_delivery = deliveryStats.rows[0];

        return analytics;
    }
}

module.exports = new MobileAppBackendEngine();