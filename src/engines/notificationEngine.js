const { Pool } = require('pg');
const winston = require('winston');
const { v4: uuidv4 } = require('uuid');
const nodemailer = require('nodemailer');
const twilio = require('twilio');

class NotificationEngine {
    constructor() {
        this.pool = null;
        this.logger = winston.createLogger({
            level: 'info',
            format: winston.format.combine(
                winston.format.timestamp(),
                winston.format.json()
            ),
            transports: [
                new winston.transports.File({ filename: 'logs/notification-engine.log' }),
                new winston.transports.Console()
            ]
        });
        
        // Notification channels
        this.emailTransporter = null;
        this.smsClient = null;
        this.pushNotifications = new Map();
        this.inAppNotifications = new Map();
        
        // Delivery queues
        this.emailQueue = [];
        this.smsQueue = [];
        this.pushQueue = [];
    }

    async initialize() {
        try {
            this.pool = new Pool({
                connectionString: process.env.DATABASE_URL,
                ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false
            });

            // Initialize notification channels
            await this.initializeNotificationChannels();
            
            // Initialize database schema
            await this.initializeSchema();
            
            // Start processing queues
            this.startQueueProcessors();
            
            this.logger.info('✅ Notification Engine initialized successfully');
            return true;
        } catch (error) {
            this.logger.error('❌ Failed to initialize Notification Engine:', error);
            throw error;
        }
    }

    async initializeNotificationChannels() {
        try {
            // Initialize Email transporter
            if (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASSWORD) {
                this.emailTransporter = nodemailer.createTransporter({
                    host: process.env.SMTP_HOST,
                    port: process.env.SMTP_PORT || 587,
                    secure: process.env.SMTP_SECURE === 'true',
                    auth: {
                        user: process.env.SMTP_USER,
                        pass: process.env.SMTP_PASSWORD
                    }
                });
                this.logger.info('✅ Email notification channel initialized');
            } else {
                this.logger.warn('⚠️ Email notifications not configured');
            }

            // Initialize SMS client
            if (process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_PHONE_NUMBER) {
                this.smsClient = twilio(
                    process.env.TWILIO_ACCOUNT_SID,
                    process.env.TWILIO_AUTH_TOKEN
                );
                this.logger.info('✅ SMS notification channel initialized');
            } else {
                this.logger.warn('⚠️ SMS notifications not configured');
            }

            // Initialize push notification service (placeholder for actual implementation)
            this.logger.info('✅ Push notification service ready');
        } catch (error) {
            this.logger.error('Error initializing notification channels:', error);
        }
    }

    async initializeSchema() {
        const schema = `
            -- Notification templates
            CREATE TABLE IF NOT EXISTS notification_templates (
                id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
                name VARCHAR(255) NOT NULL UNIQUE,
                title VARCHAR(255) NOT NULL,
                content TEXT NOT NULL,
                channels JSONB DEFAULT '["email", "sms", "push", "inapp"]',
                variables JSONB DEFAULT '[]',
                is_active BOOLEAN DEFAULT true,
                created_by UUID REFERENCES users(id),
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );

            -- User notification preferences
            CREATE TABLE IF NOT EXISTS user_notification_preferences (
                id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
                user_id UUID NOT NULL REFERENCES users(id),
                notification_type VARCHAR(100) NOT NULL,
                email_enabled BOOLEAN DEFAULT true,
                sms_enabled BOOLEAN DEFAULT false,
                push_enabled BOOLEAN DEFAULT true,
                inapp_enabled BOOLEAN DEFAULT true,
                frequency VARCHAR(20) DEFAULT 'immediate',
                quiet_hours_start TIME,
                quiet_hours_end TIME,
                timezone VARCHAR(50) DEFAULT 'UTC',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                UNIQUE(user_id, notification_type)
            );

            -- Notification queue
            CREATE TABLE IF NOT EXISTS notification_queue (
                id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
                user_id UUID NOT NULL REFERENCES users(id),
                recipient_email VARCHAR(255),
                recipient_phone VARCHAR(20),
                template_id UUID REFERENCES notification_templates(id),
                notification_type VARCHAR(100) NOT NULL,
                title VARCHAR(255),
                content TEXT NOT NULL,
                channels JSONB NOT NULL DEFAULT '[]',
                data JSONB DEFAULT '{}',
                priority INTEGER DEFAULT 1,
                status VARCHAR(50) DEFAULT 'pending',
                scheduled_at TIMESTAMP,
                sent_at TIMESTAMP,
                delivered_at TIMESTAMP,
                failed_at TIMESTAMP,
                error_message TEXT,
                retry_count INTEGER DEFAULT 0,
                max_retries INTEGER DEFAULT 3,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );

            -- Notification delivery logs
            CREATE TABLE IF NOT EXISTS notification_delivery_logs (
                id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
                notification_id UUID NOT NULL REFERENCES notification_queue(id),
                channel VARCHAR(20) NOT NULL,
                status VARCHAR(50) NOT NULL,
                sent_at TIMESTAMP,
                delivered_at TIMESTAMP,
                response_data JSONB DEFAULT '{}',
                error_message TEXT,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );

            -- Push notification tokens
            CREATE TABLE IF NOT EXISTS push_notification_tokens (
                id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
                user_id UUID NOT NULL REFERENCES users(id),
                device_type VARCHAR(20) NOT NULL,
                token VARCHAR(500) NOT NULL,
                is_active BOOLEAN DEFAULT true,
                last_used TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                UNIQUE(user_id, device_type, token)
            );

            -- Notification statistics
            CREATE TABLE IF NOT EXISTS notification_statistics (
                id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
                date DATE NOT NULL,
                notification_type VARCHAR(100) NOT NULL,
                channel VARCHAR(20) NOT NULL,
                total_sent INTEGER DEFAULT 0,
                total_delivered INTEGER DEFAULT 0,
                total_failed INTEGER DEFAULT 0,
                total_opened INTEGER DEFAULT 0,
                total_clicked INTEGER DEFAULT 0,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                UNIQUE(date, notification_type, channel)
            );

            -- Indexes for performance
            CREATE INDEX IF NOT EXISTS idx_notification_queue_user_status ON notification_queue(user_id, status);
            CREATE INDEX IF NOT EXISTS idx_notification_queue_scheduled ON notification_queue(scheduled_at) WHERE status = 'pending';
            CREATE INDEX IF NOT EXISTS idx_notification_delivery_logs_notification ON notification_delivery_logs(notification_id);
            CREATE INDEX IF NOT EXISTS idx_push_tokens_user_active ON push_notification_tokens(user_id, is_active);
            CREATE INDEX IF NOT EXISTS idx_user_preferences_user_type ON user_notification_preferences(user_id, notification_type);
        `;

        await this.pool.query(schema);
        this.logger.info('✅ Notification Engine schema initialized');
    }

    // ==================== TEMPLATE MANAGEMENT ====================

    async createTemplate(name, title, content, channels = ['email', 'sms', 'push', 'inapp'], variables = []) {
        try {
            const query = `
                INSERT INTO notification_templates (name, title, content, channels, variables)
                VALUES ($1, $2, $3, $4, $5)
                RETURNING *
            `;
            const values = [name, title, content, JSON.stringify(channels), JSON.stringify(variables)];
            const result = await this.pool.query(query, values);
            
            this.logger.info(`Notification template "${name}" created`);
            return result.rows[0];
        } catch (error) {
            this.logger.error('Error creating notification template:', error);
            throw error;
        }
    }

    async updateTemplate(templateId, updates) {
        try {
            const { name, title, content, channels, variables, isActive } = updates;
            const query = `
                UPDATE notification_templates 
                SET 
                    name = COALESCE($1, name),
                    title = COALESCE($2, title),
                    content = COALESCE($3, content),
                    channels = COALESCE($4, channels),
                    variables = COALESCE($5, variables),
                    is_active = COALESCE($6, is_active),
                    updated_at = CURRENT_TIMESTAMP
                WHERE id = $7
                RETURNING *
            `;
            const values = [name, title, content, channels ? JSON.stringify(channels) : null, 
                          variables ? JSON.stringify(variables) : null, isActive, templateId];
            const result = await this.pool.query(query, values);
            
            if (result.rows.length === 0) {
                throw new Error('Template not found');
            }
            
            this.logger.info(`Notification template updated: ${templateId}`);
            return result.rows[0];
        } catch (error) {
            this.logger.error('Error updating notification template:', error);
            throw error;
        }
    }

    async getTemplate(templateId) {
        try {
            const query = 'SELECT * FROM notification_templates WHERE id = $1';
            const result = await this.pool.query(query, [templateId]);
            return result.rows[0];
        } catch (error) {
            this.logger.error('Error fetching notification template:', error);
            throw error;
        }
    }

    async listTemplates() {
        try {
            const query = `
                SELECT * FROM notification_templates 
                WHERE is_active = true 
                ORDER BY name
            `;
            const result = await this.pool.query(query);
            return result.rows;
        } catch (error) {
            this.logger.error('Error listing notification templates:', error);
            throw error;
        }
    }

    // ==================== USER PREFERENCES ====================

    async setUserPreference(userId, notificationType, preferences) {
        try {
            const {
                emailEnabled = true,
                smsEnabled = false,
                pushEnabled = true,
                inappEnabled = true,
                frequency = 'immediate',
                quietHoursStart = null,
                quietHoursEnd = null,
                timezone = 'UTC'
            } = preferences;

            const query = `
                INSERT INTO user_notification_preferences 
                (user_id, notification_type, email_enabled, sms_enabled, push_enabled, 
                 inapp_enabled, frequency, quiet_hours_start, quiet_hours_end, timezone)
                VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
                ON CONFLICT (user_id, notification_type)
                DO UPDATE SET 
                    email_enabled = EXCLUDED.email_enabled,
                    sms_enabled = EXCLUDED.sms_enabled,
                    push_enabled = EXCLUDED.push_enabled,
                    inapp_enabled = EXCLUDED.inapp_enabled,
                    frequency = EXCLUDED.frequency,
                    quiet_hours_start = EXCLUDED.quiet_hours_start,
                    quiet_hours_end = EXCLUDED.quiet_hours_end,
                    timezone = EXCLUDED.timezone,
                    updated_at = CURRENT_TIMESTAMP
                RETURNING *
            `;
            
            const values = [userId, notificationType, emailEnabled, smsEnabled, pushEnabled, 
                          inappEnabled, frequency, quietHoursStart, quietHoursEnd, timezone];
            const result = await this.pool.query(query, values);
            
            this.logger.info(`Notification preferences updated for user ${userId}, type ${notificationType}`);
            return result.rows[0];
        } catch (error) {
            this.logger.error('Error setting user notification preference:', error);
            throw error;
        }
    }

    async getUserPreference(userId, notificationType) {
        try {
            const query = `
                SELECT * FROM user_notification_preferences 
                WHERE user_id = $1 AND notification_type = $2
            `;
            const result = await this.pool.query(query, [userId, notificationType]);
            return result.rows[0];
        } catch (error) {
            this.logger.error('Error fetching user notification preference:', error);
            throw error;
        }
    }

    async getUserPreferences(userId) {
        try {
            const query = `
                SELECT * FROM user_notification_preferences 
                WHERE user_id = $1
            `;
            const result = await this.pool.query(query, [userId]);
            return result.rows;
        } catch (error) {
            this.logger.error('Error fetching user notification preferences:', error);
            throw error;
        }
    }

    // ==================== PUSH NOTIFICATION TOKENS ====================

    async registerPushToken(userId, deviceType, token) {
        try {
            const query = `
                INSERT INTO push_notification_tokens (user_id, device_type, token)
                VALUES ($1, $2, $3)
                ON CONFLICT (user_id, device_type, token)
                DO UPDATE SET 
                    is_active = true,
                    last_used = CURRENT_TIMESTAMP
                RETURNING *
            `;
            const result = await this.pool.query(query, [userId, deviceType, token]);
            
            this.logger.info(`Push token registered for user ${userId}, device ${deviceType}`);
            return result.rows[0];
        } catch (error) {
            this.logger.error('Error registering push token:', error);
            throw error;
        }
    }

    async unregisterPushToken(userId, deviceType, token) {
        try {
            const query = `
                UPDATE push_notification_tokens 
                SET is_active = false
                WHERE user_id = $1 AND device_type = $2 AND token = $3
                RETURNING *
            `;
            const result = await this.pool.query(query, [userId, deviceType, token]);
            
            this.logger.info(`Push token unregistered for user ${userId}`);
            return result.rows[0];
        } catch (error) {
            this.logger.error('Error unregistering push token:', error);
            throw error;
        }
    }

    async getUserPushTokens(userId) {
        try {
            const query = `
                SELECT * FROM push_notification_tokens 
                WHERE user_id = $1 AND is_active = true
            `;
            const result = await this.pool.query(query, [userId]);
            return result.rows;
        } catch (error) {
            this.logger.error('Error fetching user push tokens:', error);
            throw error;
        }
    }

    // ==================== NOTIFICATION QUEUE & SEND ====================

    async sendNotification(userId, notificationType, data = {}, options = {}) {
        try {
            const {
                templateId = null,
                title = null,
                content = null,
                channels = null,
                priority = 1,
                scheduledAt = null,
                forceSend = false
            } = options;

            // Get user preferences
            const userPrefs = await this.getUserPreference(userId, notificationType);
            if (!userPrefs && !forceSend) {
                this.logger.warn(`No notification preferences found for user ${userId}, type ${notificationType}`);
                return null;
            }

            // Use template if provided
            let notificationTitle = title;
            let notificationContent = content;
            let templateChannels = channels;

            if (templateId) {
                const template = await this.getTemplate(templateId);
                if (template) {
                    notificationTitle = this.processTemplate(template.title, data);
                    notificationContent = this.processTemplate(template.content, data);
                    templateChannels = template.channels;
                }
            }

            // Apply user preferences to determine actual channels
            const activeChannels = this.determineActiveChannels(
                userPrefs || {}, 
                templateChannels || channels || ['email', 'sms', 'push', 'inapp']
            );

            if (activeChannels.length === 0 && !forceSend) {
                this.logger.info(`No active channels for user ${userId}, type ${notificationType}`);
                return null;
            }

            // Get user contact information
            const user = await this.getUserContactInfo(userId);
            
            // Queue notification
            const notificationId = await this.queueNotification({
                userId,
                recipientEmail: user?.email,
                recipientPhone: user?.phone,
                templateId,
                notificationType,
                title: notificationTitle,
                content: notificationContent,
                channels: activeChannels,
                data,
                priority,
                scheduledAt
            });

            // If scheduled for immediate delivery, process immediately
            if (!scheduledAt) {
                await this.processNotificationQueue();
            }

            this.logger.info(`Notification queued for user ${userId}, type ${notificationType}, channels: ${activeChannels.join(', ')}`);
            return notificationId;
        } catch (error) {
            this.logger.error('Error sending notification:', error);
            throw error;
        }
    }

    async queueNotification(notificationData) {
        try {
            const {
                userId,
                recipientEmail,
                recipientPhone,
                templateId,
                notificationType,
                title,
                content,
                channels,
                data,
                priority,
                scheduledAt
            } = notificationData;

            const query = `
                INSERT INTO notification_queue (
                    user_id, recipient_email, recipient_phone, template_id, 
                    notification_type, title, content, channels, data, 
                    priority, scheduled_at
                ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
                RETURNING id
            `;
            const values = [
                userId, recipientEmail, recipientPhone, templateId, notificationType,
                title, content, JSON.stringify(channels), JSON.stringify(data),
                priority, scheduledAt
            ];
            const result = await this.pool.query(query, values);
            
            return result.rows[0].id;
        } catch (error) {
            this.logger.error('Error queuing notification:', error);
            throw error;
        }
    }

    async processNotificationQueue() {
        try {
            const query = `
                SELECT * FROM notification_queue 
                WHERE status = 'pending' 
                AND (scheduled_at IS NULL OR scheduled_at <= CURRENT_TIMESTAMP)
                ORDER BY priority DESC, created_at ASC
                LIMIT 50
            `;
            const result = await this.pool.query(query);
            
            for (const notification of result.rows) {
                await this.processNotification(notification);
            }
            
            this.logger.info(`Processed ${result.rows.length} notifications from queue`);
        } catch (error) {
            this.logger.error('Error processing notification queue:', error);
        }
    }

    async processNotification(notification) {
        try {
            // Update status to processing
            await this.updateNotificationStatus(notification.id, 'processing');
            
            const channels = notification.channels;
            const results = {};
            
            for (const channel of channels) {
                try {
                    let result;
                    switch (channel) {
                        case 'email':
                            result = await this.sendEmailNotification(notification);
                            break;
                        case 'sms':
                            result = await this.sendSMSNotification(notification);
                            break;
                        case 'push':
                            result = await this.sendPushNotification(notification);
                            break;
                        case 'inapp':
                            result = await this.sendInAppNotification(notification);
                            break;
                        default:
                            this.logger.warn(`Unknown notification channel: ${channel}`);
                            continue;
                    }
                    
                    results[channel] = result;
                    await this.logDelivery(notification.id, channel, 'sent', result);
                    
                    // Update statistics
                    await this.updateStatistics(notification.notification_type, channel, 'sent');
                    
                } catch (channelError) {
                    this.logger.error(`Error sending ${channel} notification:`, channelError);
                    results[channel] = { success: false, error: channelError.message };
                    await this.logDelivery(notification.id, channel, 'failed', null, channelError.message);
                    await this.updateStatistics(notification.notification_type, channel, 'failed');
                }
            }
            
            // Check if all channels failed
            const allFailed = Object.values(results).every(result => !result.success);
            if (allFailed) {
                await this.handleFailedNotification(notification, results);
            } else {
                await this.updateNotificationStatus(notification.id, 'sent');
            }
            
        } catch (error) {
            this.logger.error('Error processing notification:', error);
            await this.updateNotificationStatus(notification.id, 'failed', error.message);
        }
    }

    // ==================== NOTIFICATION CHANNELS ====================

    async sendEmailNotification(notification) {
        try {
            if (!this.emailTransporter || !notification.recipient_email) {
                return { success: false, error: 'Email not configured or recipient email missing' };
            }

            const mailOptions = {
                from: process.env.FROM_EMAIL || 'noreply@academyengine.com',
                to: notification.recipient_email,
                subject: notification.title || 'Notification',
                html: this.formatEmailContent(notification.content, notification.data)
            };

            const result = await this.emailTransporter.sendMail(mailOptions);
            this.logger.info(`Email notification sent to ${notification.recipient_email}`);
            
            return { success: true, messageId: result.messageId };
        } catch (error) {
            this.logger.error('Error sending email notification:', error);
            return { success: false, error: error.message };
        }
    }

    async sendSMSNotification(notification) {
        try {
            if (!this.smsClient || !notification.recipient_phone) {
                return { success: false, error: 'SMS not configured or recipient phone missing' };
            }

            const message = `${notification.title || 'Notification'}: ${notification.content}`;
            const result = await this.smsClient.messages.create({
                body: message,
                from: process.env.TWILIO_PHONE_NUMBER,
                to: notification.recipient_phone
            });

            this.logger.info(`SMS notification sent to ${notification.recipient_phone}`);
            return { success: true, messageId: result.sid };
        } catch (error) {
            this.logger.error('Error sending SMS notification:', error);
            return { success: false, error: error.message };
        }
    }

    async sendPushNotification(notification) {
        try {
            const tokens = await this.getUserPushTokens(notification.user_id);
            if (tokens.length === 0) {
                return { success: false, error: 'No push tokens found' };
            }

            // This would integrate with Firebase/Apple Push Notification service
            // For now, we'll simulate the process
            for (const token of tokens) {
                // Simulate push notification sending
                this.logger.info(`Push notification sent to ${token.device_type} device: ${token.token}`);
            }

            return { success: true, deviceCount: tokens.length };
        } catch (error) {
            this.logger.error('Error sending push notification:', error);
            return { success: false, error: error.message };
        }
    }

    async sendInAppNotification(notification) {
        try {
            // Store in-app notification for real-time delivery
            if (!this.inAppNotifications.has(notification.user_id)) {
                this.inAppNotifications.set(notification.user_id, []);
            }
            
            const notificationData = {
                id: notification.id,
                title: notification.title,
                content: notification.content,
                data: notification.data,
                timestamp: new Date().toISOString(),
                read: false
            };
            
            this.inAppNotifications.get(notification.user_id).push(notificationData);
            
            this.logger.info(`In-app notification sent to user ${notification.user_id}`);
            return { success: true };
        } catch (error) {
            this.logger.error('Error sending in-app notification:', error);
            return { success: false, error: error.message };
        }
    }

    // ==================== NOTIFICATION TRACKING ====================

    async logDelivery(notificationId, channel, status, responseData = null, errorMessage = null) {
        try {
            const query = `
                INSERT INTO notification_delivery_logs 
                (notification_id, channel, status, sent_at, delivered_at, response_data, error_message)
                VALUES ($1, $2, $3, 
                        CASE WHEN $4 = 'sent' THEN CURRENT_TIMESTAMP ELSE NULL END,
                        CASE WHEN $4 = 'delivered' THEN CURRENT_TIMESTAMP ELSE NULL END,
                        $5, $6)
            `;
            const values = [
                notificationId, channel, status, 
                status === 'sent' ? 'sent' : null,
                responseData ? JSON.stringify(responseData) : null,
                errorMessage
            ];
            await this.pool.query(query, values);
        } catch (error) {
            this.logger.error('Error logging delivery:', error);
        }
    }

    async updateStatistics(notificationType, channel, action) {
        try {
            const query = `
                INSERT INTO notification_statistics (date, notification_type, channel, total_${action})
                VALUES (CURRENT_DATE, $1, $2, 1)
                ON CONFLICT (date, notification_type, channel)
                DO UPDATE SET total_${action} = notification_statistics.total_${action} + 1
            `;
            await this.pool.query(query, [notificationType, channel]);
        } catch (error) {
            this.logger.error('Error updating statistics:', error);
        }
    }

    // ==================== UTILITY METHODS ====================

    processTemplate(template, data) {
        return template.replace(/\{\{(\w+)\}\}/g, (match, key) => {
            return data[key] || match;
        });
    }

    formatEmailContent(content, data) {
        const processedContent = this.processTemplate(content, data);
        return `
            <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
                <div style="background: #f8f9fa; padding: 20px; border-radius: 8px;">
                    <h2>AcademyEngine Notification</h2>
                    <div style="background: white; padding: 20px; border-radius: 8px; margin: 20px 0;">
                        ${processedContent.replace(/\n/g, '<br>')}
                    </div>
                    <p style="color: #666; font-size: 14px;">
                        This is an automated notification from AcademyEngine.<br>
                        Sent at: ${new Date().toLocaleString()}
                    </p>
                </div>
            </div>
        `;
    }

    determineActiveChannels(userPrefs, templateChannels) {
        const activeChannels = [];
        
        for (const channel of templateChannels) {
            switch (channel) {
                case 'email':
                    if (userPrefs.email_enabled !== false) activeChannels.push('email');
                    break;
                case 'sms':
                    if (userPrefs.sms_enabled) activeChannels.push('sms');
                    break;
                case 'push':
                    if (userPrefs.push_enabled !== false) activeChannels.push('push');
                    break;
                case 'inapp':
                    if (userPrefs.inapp_enabled !== false) activeChannels.push('inapp');
                    break;
            }
        }
        
        return activeChannels;
    }

    async getUserContactInfo(userId) {
        try {
            const query = 'SELECT email, phone FROM users WHERE id = $1';
            const result = await this.pool.query(query, [userId]);
            return result.rows[0];
        } catch (error) {
            this.logger.error('Error fetching user contact info:', error);
            return null;
        }
    }

    async updateNotificationStatus(notificationId, status, errorMessage = null) {
        try {
            const query = `
                UPDATE notification_queue 
                SET status = $1, 
                    ${status === 'sent' ? 'sent_at' : status === 'failed' ? 'failed_at' : 'updated_at'} = CURRENT_TIMESTAMP,
                    error_message = $2,
                    updated_at = CURRENT_TIMESTAMP
                WHERE id = $3
            `;
            await this.pool.query(query, [status, errorMessage, notificationId]);
        } catch (error) {
            this.logger.error('Error updating notification status:', error);
        }
    }

    async handleFailedNotification(notification, results) {
        try {
            // Increment retry count
            const retryQuery = `
                UPDATE notification_queue 
                SET retry_count = retry_count + 1,
                    updated_at = CURRENT_TIMESTAMP
                WHERE id = $1
                RETURNING retry_count, max_retries
            `;
            const retryResult = await this.pool.query(retryQuery, [notification.id]);
            
            const { retry_count, max_retries } = retryResult.rows[0];
            
            if (retry_count >= max_retries) {
                await this.updateNotificationStatus(notification.id, 'failed', 'Max retries exceeded');
            }
        } catch (error) {
            this.logger.error('Error handling failed notification:', error);
        }
    }

    // ==================== IN-APP NOTIFICATION RETRIEVAL ====================

    async getInAppNotifications(userId, limit = 20) {
        try {
            const notifications = this.inAppNotifications.get(userId) || [];
            const recentNotifications = notifications.slice(-limit);
            
            // Remove retrieved notifications from queue
            this.inAppNotifications.set(userId, notifications.slice(0, Math.max(0, notifications.length - limit)));
            
            return recentNotifications;
        } catch (error) {
            this.logger.error('Error retrieving in-app notifications:', error);
            throw error;
        }
    }

    async markInAppNotificationAsRead(userId, notificationId) {
        try {
            const notifications = this.inAppNotifications.get(userId) || [];
            const notification = notifications.find(n => n.id === notificationId);
            if (notification) {
                notification.read = true;
            }
        } catch (error) {
            this.logger.error('Error marking in-app notification as read:', error);
        }
    }

    // ==================== BULK OPERATIONS ====================

    async sendBulkNotification(userIds, notificationType, data = {}, options = {}) {
        try {
            const notificationIds = [];
            
            for (const userId of userIds) {
                const notificationId = await this.sendNotification(userId, notificationType, data, options);
                if (notificationId) {
                    notificationIds.push(notificationId);
                }
            }
            
            this.logger.info(`Bulk notification sent to ${userIds.length} users, ${notificationIds.length} queued`);
            return notificationIds;
        } catch (error) {
            this.logger.error('Error sending bulk notification:', error);
            throw error;
        }
    }

    async retryFailedNotifications(olderThanHours = 24) {
        try {
            const query = `
                UPDATE notification_queue 
                SET status = 'pending', 
                    retry_count = 0,
                    updated_at = CURRENT_TIMESTAMP
                WHERE status = 'failed' 
                AND retry_count < max_retries
                AND created_at > CURRENT_TIMESTAMP - INTERVAL '${olderThanHours} hours'
            `;
            const result = await this.pool.query(query);
            
            this.logger.info(`Reset ${result.rowCount} failed notifications for retry`);
            return result.rowCount;
        } catch (error) {
            this.logger.error('Error retrying failed notifications:', error);
            throw error;
        }
    }

    // ==================== ANALYTICS & REPORTING ====================

    async getNotificationAnalytics(dateRange = 30) {
        try {
            const query = `
                SELECT 
                    notification_type,
                    channel,
                    SUM(total_sent) as total_sent,
                    SUM(total_delivered) as total_delivered,
                    SUM(total_failed) as total_failed,
                    SUM(total_opened) as total_opened,
                    SUM(total_clicked) as total_clicked,
                    CASE 
                        WHEN SUM(total_sent) > 0 THEN 
                            ROUND((SUM(total_delivered)::float / SUM(total_sent)::float) * 100, 2)
                        ELSE 0 
                    END as delivery_rate
                FROM notification_statistics 
                WHERE date >= CURRENT_DATE - INTERVAL '${dateRange} days'
                GROUP BY notification_type, channel
                ORDER BY total_sent DESC
            `;
            const result = await this.pool.query(query);
            return result.rows;
        } catch (error) {
            this.logger.error('Error fetching notification analytics:', error);
            throw error;
        }
    }

    async getUserNotificationHistory(userId, limit = 50) {
        try {
            const query = `
                SELECT 
                    nq.*,
                    array_agg(ndl.channel) as delivered_channels,
                    array_agg(ndl.status) as delivery_status
                FROM notification_queue nq
                LEFT JOIN notification_delivery_logs ndl ON nq.id = ndl.notification_id
                WHERE nq.user_id = $1
                GROUP BY nq.id
                ORDER BY nq.created_at DESC
                LIMIT $2
            `;
            const result = await this.pool.query(query, [userId, limit]);
            return result.rows;
        } catch (error) {
            this.logger.error('Error fetching user notification history:', error);
            throw error;
        }
    }

    // ==================== QUEUE PROCESSING ====================

    startQueueProcessors() {
        // Process notification queue every 30 seconds
        setInterval(async () => {
            try {
                await this.processNotificationQueue();
            } catch (error) {
                this.logger.error('Error in notification queue processor:', error);
            }
        }, 30000);

        // Retry failed notifications every 5 minutes
        setInterval(async () => {
            try {
                await this.retryFailedNotifications();
            } catch (error) {
                this.logger.error('Error in retry processor:', error);
            }
        }, 300000);

        this.logger.info('✅ Notification queue processors started');
    }

    // ==================== CLEANUP & HEALTH ====================

    async cleanup() {
        try {
            if (this.pool) {
                await this.pool.end();
            }
            
            // Clear in-memory data
            this.inAppNotifications.clear();
            this.pushNotifications.clear();
            
            this.logger.info('Notification Engine cleaned up');
        } catch (error) {
            this.logger.error('Error during cleanup:', error);
        }
    }

    getHealthStatus() {
        return {
            engine: 'Notification',
            status: 'healthy',
            emailConfigured: !!this.emailTransporter,
            smsConfigured: !!this.smsClient,
            pendingNotifications: this.inAppNotifications.size,
            queueProcessors: 'active',
            timestamp: new Date().toISOString()
        };
    }
}

module.exports = new NotificationEngine();