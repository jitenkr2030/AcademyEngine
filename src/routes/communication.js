const express = require('express');
const multer = require('multer');
const path = require('path');
const communicationEngine = require('../engines/communicationEngine');
const { authenticate, authorize } = require('../middleware/auth');
const { validateRequest } = require('../middleware/validation');

const router = express.Router();

// Configure multer for file uploads
const storage = multer.diskStorage({
    destination: function (req, file, cb) {
        cb(null, 'uploads/messages/');
    },
    filename: function (req, file, cb) {
        const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
        cb(null, file.fieldname + '-' + uniqueSuffix + path.extname(file.originalname));
    }
});

const upload = multer({
    storage: storage,
    limits: {
        fileSize: 10 * 1024 * 1024 // 10MB limit
    },
    fileFilter: (req, file, cb) => {
        // Allow common file types
        const allowedTypes = /jpeg|jpg|png|gif|pdf|doc|docx|txt|zip|mp3|mp4/;
        const extname = allowedTypes.test(path.extname(file.originalname).toLowerCase());
        const mimetype = allowedTypes.test(file.mimetype);
        
        if (mimetype && extname) {
            return cb(null, true);
        } else {
            cb(new Error('File type not allowed'));
        }
    }
});

// ==================== DIRECT MESSAGES ====================

// Send direct message
router.post('/direct-messages', authenticate, upload.single('file'), validateRequest([
    { field: 'recipientId', type: 'string', required: true },
    { field: 'content', type: 'string', required: true }
]), async (req, res) => {
    try {
        const { recipientId, content } = req.body;
        const senderId = req.user.id;
        
        let options = {
            messageType: 'text'
        };

        // Handle file upload
        if (req.file) {
            options.messageType = 'file';
            options.fileUrl = `/uploads/messages/${req.file.filename}`;
            options.fileName = req.file.originalname;
            options.fileSize = req.file.size;
        }

        // Handle reply to message
        if (req.body.replyToId) {
            options.replyToId = req.body.replyToId;
        }

        const message = await communicationEngine.sendDirectMessage(senderId, recipientId, content, options);
        
        res.status(201).json({
            success: true,
            message: 'Direct message sent successfully',
            data: message
        });
    } catch (error) {
        console.error('Send direct message error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to send direct message',
            error: error.message
        });
    }
});

// Get direct messages between two users
router.get('/direct-messages/:userId', authenticate, async (req, res) => {
    try {
        const currentUserId = req.user.id;
        const { userId } = req.params;
        const { limit = 50, offset = 0, messageId } = req.query;

        const messages = await communicationEngine.getDirectMessages(currentUserId, userId, {
            limit: parseInt(limit),
            offset: parseInt(offset),
            messageId
        });

        res.json({
            success: true,
            data: messages
        });
    } catch (error) {
        console.error('Get direct messages error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to fetch direct messages',
            error: error.message
        });
    }
});

// Edit direct message
router.put('/direct-messages/:messageId', authenticate, validateRequest([
    { field: 'content', type: 'string', required: true }
]), async (req, res) => {
    try {
        const { messageId } = req.params;
        const { content } = req.body;
        const userId = req.user.id;

        const message = await communicationEngine.editDirectMessage(messageId, userId, content);
        
        res.json({
            success: true,
            message: 'Direct message updated successfully',
            data: message
        });
    } catch (error) {
        console.error('Edit direct message error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to edit direct message',
            error: error.message
        });
    }
});

// Delete direct message
router.delete('/direct-messages/:messageId', authenticate, async (req, res) => {
    try {
        const { messageId } = req.params;
        const userId = req.user.id;

        const message = await communicationEngine.deleteDirectMessage(messageId, userId);
        
        res.json({
            success: true,
            message: 'Direct message deleted successfully',
            data: message
        });
    } catch (error) {
        console.error('Delete direct message error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to delete direct message',
            error: error.message
        });
    }
});

// Bulk mark direct messages as read
router.put('/direct-messages/bulk/read', authenticate, validateRequest([
    { field: 'messageIds', type: 'array', required: true },
    { field: 'senderId', type: 'string', required: true }
]), async (req, res) => {
    try {
        const { messageIds, senderId } = req.body;
        const userId = req.user.id;

        await communicationEngine.bulkMarkAsRead(userId, messageIds, 'direct');
        
        res.json({
            success: true,
            message: 'Messages marked as read successfully'
        });
    } catch (error) {
        console.error('Bulk mark read error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to mark messages as read',
            error: error.message
        });
    }
});

// ==================== GROUP CONVERSATIONS ====================

// Create group conversation
router.post('/groups', authenticate, validateRequest([
    { field: 'name', type: 'string', required: true },
    { field: 'description', type: 'string', required: false }
]), async (req, res) => {
    try {
        const { name, description } = req.body;
        const createdBy = req.user.id;
        
        let options = {
            isPrivate: req.body.isPrivate || false,
            maxMembers: parseInt(req.body.maxMembers) || 50,
            memberIds: req.body.memberIds || []
        };

        const conversation = await communicationEngine.createGroupConversation(
            name, description, createdBy, options
        );
        
        res.status(201).json({
            success: true,
            message: 'Group conversation created successfully',
            data: conversation
        });
    } catch (error) {
        console.error('Create group conversation error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to create group conversation',
            error: error.message
        });
    }
});

// Get user conversations
router.get('/groups', authenticate, async (req, res) => {
    try {
        const userId = req.user.id;
        
        const conversations = await communicationEngine.getUserConversations(userId);
        
        res.json({
            success: true,
            data: conversations
        });
    } catch (error) {
        console.error('Get user conversations error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to fetch conversations',
            error: error.message
        });
    }
});

// Add member to group
router.post('/groups/:conversationId/members', authenticate, validateRequest([
    { field: 'userId', type: 'string', required: true },
    { field: 'role', type: 'string', required: false }
]), async (req, res) => {
    try {
        const { conversationId } = req.params;
        const { userId, role = 'member' } = req.body;

        const member = await communicationEngine.addGroupMember(conversationId, userId, role);
        
        res.status(201).json({
            success: true,
            message: 'Member added to group successfully',
            data: member
        });
    } catch (error) {
        console.error('Add group member error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to add member to group',
            error: error.message
        });
    }
});

// Remove member from group
router.delete('/groups/:conversationId/members/:userId', authenticate, async (req, res) => {
    try {
        const { conversationId, userId } = req.params;

        const member = await communicationEngine.removeGroupMember(conversationId, userId);
        
        res.json({
            success: true,
            message: 'Member removed from group successfully',
            data: member
        });
    } catch (error) {
        console.error('Remove group member error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to remove member from group',
            error: error.message
        });
    }
});

// Send group message
router.post('/groups/:conversationId/messages', authenticate, upload.single('file'), validateRequest([
    { field: 'content', type: 'string', required: true }
]), async (req, res) => {
    try {
        const { conversationId } = req.params;
        const { content } = req.body;
        const senderId = req.user.id;
        
        let options = {
            messageType: 'text'
        };

        // Handle file upload
        if (req.file) {
            options.messageType = 'file';
            options.fileUrl = `/uploads/messages/${req.file.filename}`;
            options.fileName = req.file.originalname;
            options.fileSize = req.file.size;
        }

        // Handle reply to message
        if (req.body.replyToId) {
            options.replyToId = req.body.replyToId;
        }

        const message = await communicationEngine.sendGroupMessage(conversationId, senderId, content, options);
        
        res.status(201).json({
            success: true,
            message: 'Group message sent successfully',
            data: message
        });
    } catch (error) {
        console.error('Send group message error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to send group message',
            error: error.message
        });
    }
});

// Get group messages
router.get('/groups/:conversationId/messages', authenticate, async (req, res) => {
    try {
        const { conversationId } = req.params;
        const { limit = 50, offset = 0, messageId } = req.query;

        const messages = await communicationEngine.getGroupMessages(conversationId, {
            limit: parseInt(limit),
            offset: parseInt(offset),
            messageId
        });

        res.json({
            success: true,
            data: messages
        });
    } catch (error) {
        console.error('Get group messages error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to fetch group messages',
            error: error.message
        });
    }
});

// Edit group message
router.put('/groups/messages/:messageId', authenticate, validateRequest([
    { field: 'content', type: 'string', required: true }
]), async (req, res) => {
    try {
        const { messageId } = req.params;
        const { content } = req.body;
        const userId = req.user.id;

        const message = await communicationEngine.editGroupMessage(messageId, userId, content);
        
        res.json({
            success: true,
            message: 'Group message updated successfully',
            data: message
        });
    } catch (error) {
        console.error('Edit group message error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to edit group message',
            error: error.message
        });
    }
});

// Delete group message
router.delete('/groups/messages/:messageId', authenticate, async (req, res) => {
    try {
        const { messageId } = req.params;
        const userId = req.user.id;

        const message = await communicationEngine.deleteGroupMessage(messageId, userId);
        
        res.json({
            success: true,
            message: 'Group message deleted successfully',
            data: message
        });
    } catch (error) {
        console.error('Delete group message error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to delete group message',
            error: error.message
        });
    }
});

// ==================== MESSAGE REACTIONS ====================

// Add message reaction
router.post('/messages/:messageId/reactions', authenticate, validateRequest([
    { field: 'emoji', type: 'string', required: true },
    { field: 'messageType', type: 'string', required: true }
]), async (req, res) => {
    try {
        const { messageId } = req.params;
        const { emoji, messageType } = req.body;
        const userId = req.user.id;

        const reaction = await communicationEngine.addMessageReaction(messageId, messageType, userId, emoji);
        
        res.status(201).json({
            success: true,
            message: 'Reaction added successfully',
            data: reaction
        });
    } catch (error) {
        console.error('Add message reaction error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to add reaction',
            error: error.message
        });
    }
});

// Remove message reaction
router.delete('/messages/:messageId/reactions', authenticate, validateRequest([
    { field: 'emoji', type: 'string', required: true },
    { field: 'messageType', type: 'string', required: true }
]), async (req, res) => {
    try {
        const { messageId } = req.params;
        const { emoji, messageType } = req.body;
        const userId = req.user.id;

        const reaction = await communicationEngine.removeMessageReaction(messageId, messageType, userId, emoji);
        
        res.json({
            success: true,
            message: 'Reaction removed successfully',
            data: reaction
        });
    } catch (error) {
        console.error('Remove message reaction error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to remove reaction',
            error: error.message
        });
    }
});

// Get message reactions
router.get('/messages/:messageId/reactions', authenticate, async (req, res) => {
    try {
        const { messageId } = req.params;
        const { messageType } = req.query;

        const reactions = await communicationEngine.getMessageReactions(messageId, messageType);
        
        res.json({
            success: true,
            data: reactions
        });
    } catch (error) {
        console.error('Get message reactions error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to fetch reactions',
            error: error.message
        });
    }
});

// ==================== ONLINE STATUS ====================

// Update user online status
router.put('/online-status', authenticate, async (req, res) => {
    try {
        const { isOnline, deviceInfo } = req.body;
        const userId = req.user.id;

        const status = await communicationEngine.updateUserOnlineStatus(userId, isOnline, deviceInfo);
        
        res.json({
            success: true,
            message: 'Online status updated successfully',
            data: status
        });
    } catch (error) {
        console.error('Update online status error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to update online status',
            error: error.message
        });
    }
});

// Get user online status
router.get('/online-status/:userId', authenticate, async (req, res) => {
    try {
        const { userId } = req.params;

        const status = await communicationEngine.getUserOnlineStatus(userId);
        
        res.json({
            success: true,
            data: status
        });
    } catch (error) {
        console.error('Get user online status error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to fetch user online status',
            error: error.message
        });
    }
});

// Get online friends
router.get('/online-friends', authenticate, async (req, res) => {
    try {
        const userId = req.user.id;

        const onlineFriends = await communicationEngine.getOnlineFriends(userId);
        
        res.json({
            success: true,
            data: onlineFriends
        });
    } catch (error) {
        console.error('Get online friends error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to fetch online friends',
            error: error.message
        });
    }
});

// Get pending notifications
router.get('/notifications', authenticate, async (req, res) => {
    try {
        const userId = req.user.id;

        const notifications = await communicationEngine.getPendingNotifications(userId);
        
        res.json({
            success: true,
            data: notifications
        });
    } catch (error) {
        console.error('Get pending notifications error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to fetch pending notifications',
            error: error.message
        });
    }
});

// ==================== SEARCH & ANALYTICS ====================

// Search messages
router.get('/search', authenticate, async (req, res) => {
    try {
        const { query } = req.query;
        const userId = req.user.id;
        
        if (!query || query.trim().length < 2) {
            return res.status(400).json({
                success: false,
                message: 'Search query must be at least 2 characters long'
            });
        }

        const options = {
            limit: parseInt(req.query.limit) || 20,
            conversationId: req.query.conversationId || null,
            messageType: req.query.messageType || null
        };

        const results = await communicationEngine.searchMessages(userId, query.trim(), options);
        
        res.json({
            success: true,
            data: results
        });
    } catch (error) {
        console.error('Search messages error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to search messages',
            error: error.message
        });
    }
});

// Get conversation statistics
router.get('/groups/:conversationId/stats', authenticate, async (req, res) => {
    try {
        const { conversationId } = req.params;

        const stats = await communicationEngine.getConversationStats(conversationId);
        
        res.json({
            success: true,
            data: stats
        });
    } catch (error) {
        console.error('Get conversation stats error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to fetch conversation statistics',
            error: error.message
        });
    }
});

// Get user messaging statistics
router.get('/users/:userId/stats', authenticate, async (req, res) => {
    try {
        const { userId } = req.params;
        const dateRange = parseInt(req.query.dateRange) || 30;

        const stats = await communicationEngine.getUserMessagingStats(userId, dateRange);
        
        res.json({
            success: true,
            data: stats
        });
    } catch (error) {
        console.error('Get user messaging stats error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to fetch user messaging statistics',
            error: error.message
        });
    }
});

// ==================== EXPORT & BULK OPERATIONS ====================

// Export conversation
router.get('/groups/:conversationId/export', authenticate, async (req, res) => {
    try {
        const { conversationId } = req.params;
        const { format = 'json' } = req.query;

        const exportData = await communicationEngine.exportConversation(conversationId, format);
        
        if (format === 'csv') {
            res.setHeader('Content-Type', 'text/csv');
            res.setHeader('Content-Disposition', `attachment; filename="conversation-${conversationId}.csv"`);
            res.send(exportData);
        } else {
            res.json({
                success: true,
                data: exportData
            });
        }
    } catch (error) {
        console.error('Export conversation error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to export conversation',
            error: error.message
        });
    }
});

// Bulk mark group messages as read
router.put('/groups/messages/bulk/read', authenticate, validateRequest([
    { field: 'messageIds', type: 'array', required: true }
]), async (req, res) => {
    try {
        const { messageIds } = req.body;
        const userId = req.user.id;

        await communicationEngine.bulkMarkAsRead(userId, messageIds, 'group');
        
        res.json({
            success: true,
            message: 'Group messages marked as read successfully'
        });
    } catch (error) {
        console.error('Bulk mark group messages read error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to mark group messages as read',
            error: error.message
        });
    }
});

// ==================== HEALTH CHECK ====================

// Get communication engine health status
router.get('/health', async (req, res) => {
    try {
        const healthStatus = communicationEngine.getHealthStatus();
        
        res.json({
            success: true,
            data: healthStatus
        });
    } catch (error) {
        console.error('Communication engine health check error:', error);
        res.status(500).json({
            success: false,
            message: 'Health check failed',
            error: error.message
        });
    }
});

module.exports = router;