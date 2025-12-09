const { Pool } = require('pg');
const winston = require('winston');
const { v4: uuidv4 } = require('uuid');

class CommunicationEngine {
    constructor() {
        this.pool = null;
        this.logger = winston.createLogger({
            level: 'info',
            format: winston.format.combine(
                winston.format.timestamp(),
                winston.format.json()
            ),
            transports: [
                new winston.transports.File({ filename: 'logs/communication-engine.log' }),
                new winston.transports.Console()
            ]
        });
        this.connectedUsers = new Map(); // Track connected users for real-time messaging
        this.messageQueues = new Map(); // Store pending messages
    }

    async initialize() {
        try {
            this.pool = new Pool({
                connectionString: process.env.DATABASE_URL,
                ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false
            });

            // Initialize database schema
            await this.initializeSchema();
            
            this.logger.info('✅ Communication Engine initialized successfully');
            return true;
        } catch (error) {
            this.logger.error('❌ Failed to initialize Communication Engine:', error);
            throw error;
        }
    }

    async initializeSchema() {
        const schema = `
            -- Direct messages table
            CREATE TABLE IF NOT EXISTS direct_messages (
                id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
                sender_id UUID NOT NULL REFERENCES users(id),
                recipient_id UUID NOT NULL REFERENCES users(id),
                content TEXT NOT NULL,
                message_type VARCHAR(50) DEFAULT 'text',
                file_url TEXT,
                file_name VARCHAR(255),
                file_size INTEGER,
                is_read BOOLEAN DEFAULT false,
                read_at TIMESTAMP,
                is_edited BOOLEAN DEFAULT false,
                edited_at TIMESTAMP,
                is_deleted BOOLEAN DEFAULT false,
                deleted_at TIMESTAMP,
                reply_to_id UUID REFERENCES direct_messages(id),
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );

            -- Group conversations table
            CREATE TABLE IF NOT EXISTS group_conversations (
                id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
                name VARCHAR(255) NOT NULL,
                description TEXT,
                created_by UUID NOT NULL REFERENCES users(id),
                is_private BOOLEAN DEFAULT false,
                max_members INTEGER DEFAULT 50,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );

            -- Group conversation members table
            CREATE TABLE IF NOT EXISTS group_conversation_members (
                id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
                conversation_id UUID NOT NULL REFERENCES group_conversations(id),
                user_id UUID NOT NULL REFERENCES users(id),
                role VARCHAR(50) DEFAULT 'member',
                joined_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                is_active BOOLEAN DEFAULT true,
                last_read_at TIMESTAMP,
                UNIQUE(conversation_id, user_id)
            );

            -- Group messages table
            CREATE TABLE IF NOT EXISTS group_messages (
                id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
                conversation_id UUID NOT NULL REFERENCES group_conversations(id),
                sender_id UUID NOT NULL REFERENCES users(id),
                content TEXT NOT NULL,
                message_type VARCHAR(50) DEFAULT 'text',
                file_url TEXT,
                file_name VARCHAR(255),
                file_size INTEGER,
                reply_to_id UUID REFERENCES group_messages(id),
                is_edited BOOLEAN DEFAULT false,
                edited_at TIMESTAMP,
                is_deleted BOOLEAN DEFAULT false,
                deleted_at TIMESTAMP,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );

            -- Message reactions table
            CREATE TABLE IF NOT EXISTS message_reactions (
                id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
                message_id UUID NOT NULL,
                message_type VARCHAR(20) NOT NULL CHECK (message_type IN ('direct', 'group')),
                user_id UUID NOT NULL REFERENCES users(id),
                emoji VARCHAR(10) NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                UNIQUE(message_id, message_type, user_id, emoji)
            );

            -- Message threads table
            CREATE TABLE IF NOT EXISTS message_threads (
                id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
                original_message_id UUID NOT NULL,
                original_message_type VARCHAR(20) NOT NULL CHECK (original_message_type IN ('direct', 'group')),
                reply_message_id UUID NOT NULL,
                reply_message_type VARCHAR(20) NOT NULL CHECK (reply_message_type IN ('direct', 'group')),
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );

            -- Online status tracking
            CREATE TABLE IF NOT EXISTS user_online_status (
                id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
                user_id UUID NOT NULL REFERENCES users(id),
                is_online BOOLEAN DEFAULT false,
                last_seen TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                device_info JSONB DEFAULT '{}',
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );

            -- Indexes for performance
            CREATE INDEX IF NOT EXISTS idx_direct_messages_sender ON direct_messages(sender_id);
            CREATE INDEX IF NOT EXISTS idx_direct_messages_recipient ON direct_messages(recipient_id);
            CREATE INDEX IF NOT EXISTS idx_direct_messages_conversation ON direct_messages(sender_id, recipient_id);
            CREATE INDEX IF NOT EXISTS idx_direct_messages_created_at ON direct_messages(created_at);
            CREATE INDEX IF NOT EXISTS idx_group_messages_conversation ON group_messages(conversation_id);
            CREATE INDEX IF NOT EXISTS idx_group_messages_created_at ON group_messages(created_at);
            CREATE INDEX IF NOT EXISTS idx_group_conversation_members_user ON group_conversation_members(user_id);
            CREATE INDEX IF NOT EXISTS idx_group_conversation_members_conversation ON group_conversation_members(conversation_id);
        `;

        await this.pool.query(schema);
        this.logger.info('✅ Communication Engine schema initialized');
    }

    // ==================== DIRECT MESSAGES ====================

    async sendDirectMessage(senderId, recipientId, content, options = {}) {
        try {
            const {
                messageType = 'text',
                fileUrl = null,
                fileName = null,
                fileSize = null,
                replyToId = null
            } = options;

            const query = `
                INSERT INTO direct_messages (
                    sender_id, recipient_id, content, message_type, 
                    file_url, file_name, file_size, reply_to_id
                ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
                RETURNING *
            `;

            const values = [senderId, recipientId, content, messageType, fileUrl, fileName, fileSize, replyToId];
            const result = await this.pool.query(query, values);
            const message = result.rows[0];

            // Send real-time notification if recipient is online
            await this.sendRealTimeNotification(recipientId, 'direct_message', {
                messageId: message.id,
                senderId,
                content: content.substring(0, 100) // Truncate for notification
            });

            this.logger.info(`Direct message sent from ${senderId} to ${recipientId}`);
            return message;
        } catch (error) {
            this.logger.error('Error sending direct message:', error);
            throw error;
        }
    }

    async getDirectMessages(userId1, userId2, options = {}) {
        try {
            const { limit = 50, offset = 0, messageId = null } = options;
            
            let query = `
                SELECT dm.*, 
                       sender.name as sender_name, 
                       sender.email as sender_email,
                       recipient.name as recipient_name,
                       recipient.email as recipient_email
                FROM direct_messages dm
                JOIN users sender ON dm.sender_id = sender.id
                JOIN users recipient ON dm.recipient_id = recipient.id
                WHERE ((dm.sender_id = $1 AND dm.recipient_id = $2) 
                    OR (dm.sender_id = $2 AND dm.recipient_id = $1))
                    AND dm.is_deleted = false
            `;

            const values = [userId1, userId2];
            let paramIndex = 3;

            if (messageId) {
                query += ` AND dm.id < $${paramIndex}`;
                values.push(messageId);
                paramIndex++;
            }

            query += ` ORDER BY dm.created_at DESC LIMIT $${paramIndex} OFFSET $${paramIndex + 1}`;
            values.push(limit, offset);

            const result = await this.pool.query(query, values);
            
            // Mark messages as read
            await this.markMessagesAsRead(userId2, userId1);

            return result.rows.reverse(); // Return in chronological order
        } catch (error) {
            this.logger.error('Error fetching direct messages:', error);
            throw error;
        }
    }

    async markMessagesAsRead(readerId, senderId) {
        try {
            const query = `
                UPDATE direct_messages 
                SET is_read = true, read_at = CURRENT_TIMESTAMP
                WHERE recipient_id = $1 AND sender_id = $2 AND is_read = false
            `;
            await this.pool.query(query, [readerId, senderId]);
        } catch (error) {
            this.logger.error('Error marking messages as read:', error);
            throw error;
        }
    }

    async editDirectMessage(messageId, userId, newContent) {
        try {
            const query = `
                UPDATE direct_messages 
                SET content = $1, is_edited = true, edited_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
                WHERE id = $2 AND sender_id = $3
                RETURNING *
            `;
            const result = await this.pool.query(query, [newContent, messageId, userId]);
            
            if (result.rows.length === 0) {
                throw new Error('Message not found or unauthorized');
            }

            return result.rows[0];
        } catch (error) {
            this.logger.error('Error editing direct message:', error);
            throw error;
        }
    }

    async deleteDirectMessage(messageId, userId) {
        try {
            const query = `
                UPDATE direct_messages 
                SET is_deleted = true, deleted_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
                WHERE id = $1 AND sender_id = $2
                RETURNING *
            `;
            const result = await this.pool.query(query, [messageId, userId]);
            
            if (result.rows.length === 0) {
                throw new Error('Message not found or unauthorized');
            }

            return result.rows[0];
        } catch (error) {
            this.logger.error('Error deleting direct message:', error);
            throw error;
        }
    }

    // ==================== GROUP CONVERSATIONS ====================

    async createGroupConversation(name, description, createdBy, options = {}) {
        try {
            const { isPrivate = false, maxMembers = 50, memberIds = [] } = options;

            const query = `
                INSERT INTO group_conversations (name, description, created_by, is_private, max_members)
                VALUES ($1, $2, $3, $4, $5)
                RETURNING *
            `;

            const result = await this.pool.query(query, [name, description, createdBy, isPrivate, maxMembers]);
            const conversation = result.rows[0];

            // Add creator as admin member
            await this.addGroupMember(conversation.id, createdBy, 'admin');

            // Add other members if specified
            for (const memberId of memberIds) {
                await this.addGroupMember(conversation.id, memberId, 'member');
            }

            this.logger.info(`Group conversation "${name}" created by user ${createdBy}`);
            return conversation;
        } catch (error) {
            this.logger.error('Error creating group conversation:', error);
            throw error;
        }
    }

    async addGroupMember(conversationId, userId, role = 'member') {
        try {
            const query = `
                INSERT INTO group_conversation_members (conversation_id, user_id, role)
                VALUES ($1, $2, $3)
                ON CONFLICT (conversation_id, user_id) 
                DO UPDATE SET is_active = true
                RETURNING *
            `;
            const result = await this.pool.query(query, [conversationId, userId, role]);
            return result.rows[0];
        } catch (error) {
            this.logger.error('Error adding group member:', error);
            throw error;
        }
    }

    async removeGroupMember(conversationId, userId) {
        try {
            const query = `
                UPDATE group_conversation_members 
                SET is_active = false
                WHERE conversation_id = $1 AND user_id = $2
                RETURNING *
            `;
            const result = await this.pool.query(query, [conversationId, userId]);
            return result.rows[0];
        } catch (error) {
            this.logger.error('Error removing group member:', error);
            throw error;
        }
    }

    async getUserConversations(userId) {
        try {
            const query = `
                SELECT 
                    gc.*,
                    COUNT(gcm.user_id) as member_count,
                    MAX(gm.created_at) as last_message_at,
                    u.name as creator_name
                FROM group_conversations gc
                JOIN group_conversation_members gcm ON gc.id = gcm.conversation_id
                LEFT JOIN group_messages gm ON gc.id = gm.conversation_id
                JOIN users u ON gc.created_by = u.id
                WHERE gcm.user_id = $1 AND gcm.is_active = true
                GROUP BY gc.id, u.name
                ORDER BY last_message_at DESC NULLS LAST, gc.updated_at DESC
            `;
            const result = await this.pool.query(query, [userId]);
            return result.rows;
        } catch (error) {
            this.logger.error('Error fetching user conversations:', error);
            throw error;
        }
    }

    async sendGroupMessage(conversationId, senderId, content, options = {}) {
        try {
            const {
                messageType = 'text',
                fileUrl = null,
                fileName = null,
                fileSize = null,
                replyToId = null
            } = options;

            // Verify sender is member of conversation
            const memberQuery = `
                SELECT 1 FROM group_conversation_members 
                WHERE conversation_id = $1 AND user_id = $2 AND is_active = true
            `;
            const memberResult = await this.pool.query(memberQuery, [conversationId, senderId]);
            if (memberResult.rows.length === 0) {
                throw new Error('User is not a member of this conversation');
            }

            const query = `
                INSERT INTO group_messages (
                    conversation_id, sender_id, content, message_type,
                    file_url, file_name, file_size, reply_to_id
                ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
                RETURNING *
            `;

            const values = [conversationId, senderId, content, messageType, fileUrl, fileName, fileSize, replyToId];
            const result = await this.pool.query(query, values);
            const message = result.rows[0];

            // Update conversation's updated_at timestamp
            await this.pool.query('UPDATE group_conversations SET updated_at = CURRENT_TIMESTAMP WHERE id = $1', [conversationId]);

            // Get all active members for real-time notification
            const membersQuery = `
                SELECT user_id FROM group_conversation_members 
                WHERE conversation_id = $1 AND is_active = true AND user_id != $2
            `;
            const membersResult = await this.pool.query(membersQuery, [conversationId, senderId]);
            
            // Send real-time notifications
            for (const member of membersResult.rows) {
                await this.sendRealTimeNotification(member.user_id, 'group_message', {
                    conversationId,
                    messageId: message.id,
                    senderId,
                    content: content.substring(0, 100)
                });
            }

            this.logger.info(`Group message sent in conversation ${conversationId} by ${senderId}`);
            return message;
        } catch (error) {
            this.logger.error('Error sending group message:', error);
            throw error;
        }
    }

    async getGroupMessages(conversationId, options = {}) {
        try {
            const { limit = 50, offset = 0, messageId = null } = options;
            
            let query = `
                SELECT gm.*, 
                       u.name as sender_name, 
                       u.email as sender_email
                FROM group_messages gm
                JOIN users u ON gm.sender_id = u.id
                WHERE gm.conversation_id = $1 AND gm.is_deleted = false
            `;

            const values = [conversationId];
            let paramIndex = 2;

            if (messageId) {
                query += ` AND gm.id < $${paramIndex}`;
                values.push(messageId);
                paramIndex++;
            }

            query += ` ORDER BY gm.created_at DESC LIMIT $${paramIndex} OFFSET $${paramIndex + 1}`;
            values.push(limit, offset);

            const result = await this.pool.query(query, values);
            return result.rows.reverse(); // Return in chronological order
        } catch (error) {
            this.logger.error('Error fetching group messages:', error);
            throw error;
        }
    }

    async editGroupMessage(messageId, userId, newContent) {
        try {
            const query = `
                UPDATE group_messages 
                SET content = $1, is_edited = true, edited_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
                WHERE id = $2 AND sender_id = $3
                RETURNING *
            `;
            const result = await this.pool.query(query, [newContent, messageId, userId]);
            
            if (result.rows.length === 0) {
                throw new Error('Message not found or unauthorized');
            }

            return result.rows[0];
        } catch (error) {
            this.logger.error('Error editing group message:', error);
            throw error;
        }
    }

    async deleteGroupMessage(messageId, userId) {
        try {
            const query = `
                UPDATE group_messages 
                SET is_deleted = true, deleted_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
                WHERE id = $1 AND sender_id = $2
                RETURNING *
            `;
            const result = await this.pool.query(query, [messageId, userId]);
            
            if (result.rows.length === 0) {
                throw new Error('Message not found or unauthorized');
            }

            return result.rows[0];
        } catch (error) {
            this.logger.error('Error deleting group message:', error);
            throw error;
        }
    }

    // ==================== MESSAGE REACTIONS ====================

    async addMessageReaction(messageId, messageType, userId, emoji) {
        try {
            const query = `
                INSERT INTO message_reactions (message_id, message_type, user_id, emoji)
                VALUES ($1, $2, $3, $4)
                ON CONFLICT (message_id, message_type, user_id, emoji)
                DO NOTHING
                RETURNING *
            `;
            const result = await this.pool.query(query, [messageId, messageType, userId, emoji]);
            return result.rows[0];
        } catch (error) {
            this.logger.error('Error adding message reaction:', error);
            throw error;
        }
    }

    async removeMessageReaction(messageId, messageType, userId, emoji) {
        try {
            const query = `
                DELETE FROM message_reactions 
                WHERE message_id = $1 AND message_type = $2 AND user_id = $3 AND emoji = $4
                RETURNING *
            `;
            const result = await this.pool.query(query, [messageId, messageType, userId, emoji]);
            return result.rows[0];
        } catch (error) {
            this.logger.error('Error removing message reaction:', error);
            throw error;
        }
    }

    async getMessageReactions(messageId, messageType) {
        try {
            const query = `
                SELECT emoji, COUNT(*) as count,
                       array_agg(u.name) as users
                FROM message_reactions mr
                JOIN users u ON mr.user_id = u.id
                WHERE mr.message_id = $1 AND mr.message_type = $2
                GROUP BY emoji
                ORDER BY count DESC
            `;
            const result = await this.pool.query(query, [messageId, messageType]);
            return result.rows;
        } catch (error) {
            this.logger.error('Error fetching message reactions:', error);
            throw error;
        }
    }

    // ==================== ONLINE STATUS ====================

    async updateUserOnlineStatus(userId, isOnline, deviceInfo = {}) {
        try {
            const query = `
                INSERT INTO user_online_status (user_id, is_online, device_info)
                VALUES ($1, $2, $3)
                ON CONFLICT (user_id)
                DO UPDATE SET 
                    is_online = $2,
                    last_seen = CURRENT_TIMESTAMP,
                    device_info = $3,
                    updated_at = CURRENT_TIMESTAMP
                RETURNING *
            `;
            const result = await this.pool.query(query, [userId, isOnline, deviceInfo]);
            
            if (isOnline) {
                this.connectedUsers.set(userId, { deviceInfo, connectedAt: new Date() });
            } else {
                this.connectedUsers.delete(userId);
            }

            return result.rows[0];
        } catch (error) {
            this.logger.error('Error updating user online status:', error);
            throw error;
        }
    }

    async getUserOnlineStatus(userId) {
        try {
            const query = `
                SELECT * FROM user_online_status WHERE user_id = $1
            `;
            const result = await this.pool.query(query, [userId]);
            return result.rows[0] || null;
        } catch (error) {
            this.logger.error('Error fetching user online status:', error);
            throw error;
        }
    }

    async getOnlineFriends(userId) {
        try {
            // Get all users who have direct messages with this user and are online
            const query = `
                SELECT DISTINCT u.id, u.name, u.email, uos.is_online, uos.last_seen
                FROM users u
                JOIN user_online_status uos ON u.id = uos.user_id
                WHERE uos.is_online = true 
                AND u.id != $1
                AND (
                    u.id IN (
                        SELECT DISTINCT sender_id FROM direct_messages WHERE recipient_id = $1
                        UNION
                        SELECT DISTINCT recipient_id FROM direct_messages WHERE sender_id = $1
                    )
                    OR u.id IN (
                        SELECT gcm.user_id 
                        FROM group_conversation_members gcm
                        WHERE gcm.user_id != $1 AND gcm.is_active = true
                        AND gcm.conversation_id IN (
                            SELECT conversation_id FROM group_conversation_members 
                            WHERE user_id = $1 AND is_active = true
                        )
                    )
                )
                ORDER BY u.name
            `;
            const result = await this.pool.query(query, [userId]);
            return result.rows;
        } catch (error) {
            this.logger.error('Error fetching online friends:', error);
            throw error;
        }
    }

    // ==================== CONVERSATION SEARCH ====================

    async searchMessages(userId, query, options = {}) {
        try {
            const { limit = 20, conversationId = null, messageType = null } = options;
            
            let searchQuery = `
                SELECT 
                    'direct' as type,
                    dm.id,
                    dm.content,
                    dm.created_at,
                    dm.sender_id,
                    dm.recipient_id,
                    sender.name as sender_name,
                    recipient.name as recipient_name
                FROM direct_messages dm
                JOIN users sender ON dm.sender_id = sender.id
                JOIN users recipient ON dm.recipient_id = recipient.id
                WHERE (dm.sender_id = $1 OR dm.recipient_id = $1)
                AND dm.content ILIKE $2
                AND dm.is_deleted = false

                UNION ALL

                SELECT 
                    'group' as type,
                    gm.id,
                    gm.content,
                    gm.created_at,
                    gm.sender_id,
                    gm.conversation_id as recipient_id,
                    u.name as sender_name,
                    gc.name as recipient_name
                FROM group_messages gm
                JOIN users u ON gm.sender_id = u.id
                JOIN group_conversations gc ON gm.conversation_id = gc.id
                JOIN group_conversation_members gcm ON gc.id = gcm.conversation_id
                WHERE gcm.user_id = $1 AND gcm.is_active = true
                AND gm.content ILIKE $2
                AND gm.is_deleted = false
            `;

            const values = [userId, `%${query}%`];
            
            if (conversationId) {
                searchQuery += ` AND (type = 'direct' OR recipient_id = $3)`;
                values.push(conversationId);
            }
            
            if (messageType) {
                searchQuery += ` AND type = $${values.length + 1}`;
                values.push(messageType);
            }

            searchQuery += ` ORDER BY created_at DESC LIMIT $${values.length + 1}`;
            values.push(limit);

            const result = await this.pool.query(searchQuery, values);
            return result.rows;
        } catch (error) {
            this.logger.error('Error searching messages:', error);
            throw error;
        }
    }

    // ==================== CONVERSATION ANALYTICS ====================

    async getConversationStats(conversationId) {
        try {
            const query = `
                SELECT 
                    COUNT(*) as total_messages,
                    COUNT(DISTINCT sender_id) as unique_senders,
                    MIN(created_at) as first_message_at,
                    MAX(created_at) as last_message_at,
                    COUNT(CASE WHEN message_type != 'text' THEN 1 END) as media_messages
                FROM group_messages
                WHERE conversation_id = $1 AND is_deleted = false
            `;
            const result = await this.pool.query(query, [conversationId]);
            return result.rows[0];
        } catch (error) {
            this.logger.error('Error fetching conversation stats:', error);
            throw error;
        }
    }

    async getUserMessagingStats(userId, dateRange = 30) {
        try {
            const query = `
                SELECT 
                    COUNT(DISTINCT conversation_id) as conversations,
                    COUNT(*) as total_messages,
                    COUNT(CASE WHEN created_at >= CURRENT_DATE - INTERVAL '${dateRange} days' THEN 1 END) as recent_messages
                FROM (
                    SELECT conversation_id, sender_id, created_at
                    FROM group_messages
                    WHERE sender_id = $1
                    UNION ALL
                    SELECT recipient_id as conversation_id, sender_id, created_at
                    FROM direct_messages
                    WHERE sender_id = $1
                ) messages
            `;
            const result = await this.pool.query(query, [userId]);
            return result.rows[0];
        } catch (error) {
            this.logger.error('Error fetching user messaging stats:', error);
            throw error;
        }
    }

    // ==================== REAL-TIME NOTIFICATION HELPER ====================

    async sendRealTimeNotification(userId, type, data) {
        try {
            // This would integrate with WebSocket or Socket.io
            // For now, we'll store in memory for the session
            if (!this.messageQueues.has(userId)) {
                this.messageQueues.set(userId, []);
            }
            
            const notification = {
                type,
                data,
                timestamp: new Date().toISOString()
            };
            
            this.messageQueues.get(userId).push(notification);
            
            this.logger.info(`Real-time notification sent to user ${userId}: ${type}`);
        } catch (error) {
            this.logger.error('Error sending real-time notification:', error);
        }
    }

    async getPendingNotifications(userId) {
        try {
            const notifications = this.messageQueues.get(userId) || [];
            this.messageQueues.set(userId, []); // Clear after retrieving
            return notifications;
        } catch (error) {
            this.logger.error('Error fetching pending notifications:', error);
            throw error;
        }
    }

    // ==================== BULK OPERATIONS ====================

    async bulkMarkAsRead(userId, messageIds, messageType) {
        try {
            if (messageType === 'direct') {
                const query = `
                    UPDATE direct_messages 
                    SET is_read = true, read_at = CURRENT_TIMESTAMP
                    WHERE id = ANY($1) AND recipient_id = $2
                `;
                await this.pool.query(query, [messageIds, userId]);
            } else if (messageType === 'group') {
                const query = `
                    UPDATE group_conversation_members 
                    SET last_read_at = CURRENT_TIMESTAMP
                    WHERE user_id = $1 AND conversation_id = ANY(
                        SELECT DISTINCT conversation_id FROM group_messages WHERE id = ANY($2)
                    )
                `;
                await this.pool.query(query, [userId, messageIds]);
            }
            
            this.logger.info(`Bulk marked ${messageIds.length} ${messageType} messages as read for user ${userId}`);
        } catch (error) {
            this.logger.error('Error bulk marking messages as read:', error);
            throw error;
        }
    }

    async exportConversation(conversationId, format = 'json') {
        try {
            const messages = await this.getGroupMessages(conversationId, { limit: 10000 });
            
            if (format === 'json') {
                return {
                    conversationId,
                    exportDate: new Date().toISOString(),
                    messageCount: messages.length,
                    messages
                };
            } else if (format === 'csv') {
                const csvHeaders = 'ID,Sender,Content,Type,Created At\n';
                const csvRows = messages.map(msg => 
                    `${msg.id},"${msg.sender_name}","${msg.content.replace(/"/g, '""')}","${msg.message_type}","${msg.created_at}"`
                ).join('\n');
                
                return csvHeaders + csvRows;
            }
            
            throw new Error('Unsupported export format');
        } catch (error) {
            this.logger.error('Error exporting conversation:', error);
            throw error;
        }
    }

    // ==================== UTILITY METHODS ====================

    async cleanup() {
        try {
            if (this.pool) {
                await this.pool.end();
            }
            this.connectedUsers.clear();
            this.messageQueues.clear();
            this.logger.info('Communication Engine cleaned up');
        } catch (error) {
            this.logger.error('Error during cleanup:', error);
        }
    }

    getHealthStatus() {
        return {
            engine: 'Communication',
            status: 'healthy',
            connectedUsers: this.connectedUsers.size,
            pendingNotifications: Array.from(this.messageQueues.values()).reduce((sum, queue) => sum + queue.length, 0),
            database: this.pool ? 'connected' : 'disconnected',
            timestamp: new Date().toISOString()
        };
    }
}

module.exports = new CommunicationEngine();