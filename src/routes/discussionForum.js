const express = require('express');
const multer = require('multer');
const path = require('path');
const discussionForumEngine = require('../engines/discussionForumEngine');
const { authenticate, authorize } = require('../middleware/auth');
const { validateRequest } = require('../middleware/validation');

const router = express.Router();

// Configure multer for file uploads
const storage = multer.diskStorage({
    destination: function (req, file, cb) {
        cb(null, 'uploads/forum/');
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
        const allowedTypes = /jpeg|jpg|png|gif|pdf|doc|docx|txt|zip/;
        const extname = allowedTypes.test(path.extname(file.originalname).toLowerCase());
        const mimetype = allowedTypes.test(file.mimetype);
        
        if (mimetype && extname) {
            return cb(null, true);
        } else {
            cb(new Error('File type not allowed'));
        }
    }
});

// ==================== CATEGORY MANAGEMENT ====================

// Create forum category
router.post('/categories', authenticate, authorize(['admin', 'teacher']), validateRequest([
    { field: 'name', type: 'string', required: true },
    { field: 'description', type: 'string', required: false }
]), async (req, res) => {
    try {
        const { name, description } = req.body;
        const courseId = req.body.courseId || null;
        const createdBy = req.user.id;
        
        const options = {
            parentCategoryId: req.body.parentCategoryId || null,
            sortOrder: parseInt(req.body.sortOrder) || 0,
            isLocked: req.body.isLocked || false,
            isHidden: req.body.isHidden || false,
            moderatorRoles: req.body.moderatorRoles || [],
            createdBy
        };

        const category = await discussionForumEngine.createCategory(name, description, courseId, options);
        
        res.status(201).json({
            success: true,
            message: 'Forum category created successfully',
            data: category
        });
    } catch (error) {
        console.error('Create forum category error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to create forum category',
            error: error.message
        });
    }
});

// Get forum category
router.get('/categories/:categoryId', authenticate, async (req, res) => {
    try {
        const { categoryId } = req.params;

        const category = await discussionForumEngine.getCategory(categoryId);
        
        if (!category) {
            return res.status(404).json({
                success: false,
                message: 'Category not found'
            });
        }

        res.json({
            success: true,
            data: category
        });
    } catch (error) {
        console.error('Get forum category error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to fetch forum category',
            error: error.message
        });
    }
});

// List forum categories
router.get('/categories', authenticate, async (req, res) => {
    try {
        const courseId = req.query.courseId || null;
        const includeHidden = req.query.includeHidden === 'true';

        const categories = await discussionForumEngine.listCategories(courseId, includeHidden);
        
        res.json({
            success: true,
            data: categories
        });
    } catch (error) {
        console.error('List forum categories error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to fetch forum categories',
            error: error.message
        });
    }
});

// Update forum category
router.put('/categories/:categoryId', authenticate, authorize(['admin', 'teacher']), async (req, res) => {
    try {
        const { categoryId } = req.params;
        const updates = req.body;

        const category = await discussionForumEngine.updateCategory(categoryId, updates);
        
        res.json({
            success: true,
            message: 'Forum category updated successfully',
            data: category
        });
    } catch (error) {
        console.error('Update forum category error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to update forum category',
            error: error.message
        });
    }
});

// Delete forum category
router.delete('/categories/:categoryId', authenticate, authorize(['admin']), async (req, res) => {
    try {
        const { categoryId } = req.params;

        const category = await discussionForumEngine.deleteCategory(categoryId);
        
        res.json({
            success: true,
            message: 'Forum category deleted successfully',
            data: category
        });
    } catch (error) {
        console.error('Delete forum category error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to delete forum category',
            error: error.message
        });
    }
});

// ==================== POST MANAGEMENT ====================

// Create forum post
router.post('/posts', authenticate, upload.array('attachments', 5), validateRequest([
    { field: 'title', type: 'string', required: true },
    { field: 'content', type: 'string', required: true },
    { field: 'categoryId', type: 'string', required: true }
]), async (req, res) => {
    try {
        const { title, content, categoryId } = req.body;
        const authorId = req.user.id;
        
        const options = {
            parentPostId: req.body.parentPostId || null,
            postType: req.body.postType || 'discussion',
            tags: req.body.tags ? req.body.tags.split(',').map(tag => tag.trim()) : [],
            attachments: []
        };

        // Process uploaded files
        if (req.files) {
            for (const file of req.files) {
                options.attachments.push({
                    fileName: file.filename,
                    originalName: file.originalname,
                    filePath: `/uploads/forum/${file.filename}`,
                    fileSize: file.size,
                    mimeType: file.mimetype
                });
            }
        }

        const post = await discussionForumEngine.createPost(title, content, categoryId, authorId, options);
        
        res.status(201).json({
            success: true,
            message: 'Forum post created successfully',
            data: post
        });
    } catch (error) {
        console.error('Create forum post error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to create forum post',
            error: error.message
        });
    }
});

// Get forum post
router.get('/posts/:postId', authenticate, async (req, res) => {
    try {
        const { postId } = req.params;
        const userId = req.user.id;
        const userAgent = req.headers['user-agent'];
        const ipAddress = req.ip || req.connection.remoteAddress;

        // Record view
        await discussionForumEngine.recordPostView(postId, userId, ipAddress, userAgent);

        const post = await discussionForumEngine.getPost(postId);
        
        if (!post) {
            return res.status(404).json({
                success: false,
                message: 'Post not found'
            });
        }

        // Get post tags
        const tags = await discussionForumEngine.getPostTags(postId);
        post.tags = tags;

        // Get post attachments
        const attachments = await discussionForumEngine.getPostAttachments(postId);
        post.attachments = attachments;

        res.json({
            success: true,
            data: post
        });
    } catch (error) {
        console.error('Get forum post error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to fetch forum post',
            error: error.message
        });
    }
});

// Get forum posts
router.get('/categories/:categoryId/posts', authenticate, async (req, res) => {
    try {
        const { categoryId } = req.params;
        const {
            limit = 20,
            offset = 0,
            sortBy = 'last_activity_at',
            sortOrder = 'DESC',
            postType = null,
            includeReplies = false
        } = req.query;

        const options = {
            limit: parseInt(limit),
            offset: parseInt(offset),
            sortBy,
            sortOrder,
            postType: postType || null,
            includeReplies: includeReplies === 'true'
        };

        const posts = await discussionForumEngine.getPosts(categoryId, options);
        
        // Get tags for each post
        for (let post of posts) {
            post.tags = await discussionForumEngine.getPostTags(post.id);
        }
        
        res.json({
            success: true,
            data: posts
        });
    } catch (error) {
        console.error('Get forum posts error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to fetch forum posts',
            error: error.message
        });
    }
});

// Get post replies
router.get('/posts/:postId/replies', authenticate, async (req, res) => {
    try {
        const { postId } = req.params;
        const { limit = 50, offset = 0 } = req.query;

        const options = {
            limit: parseInt(limit),
            offset: parseInt(offset)
        };

        const replies = await discussionForumEngine.getPostReplies(postId, options);
        
        // Get tags for each reply
        for (let reply of replies) {
            reply.tags = await discussionForumEngine.getPostTags(reply.id);
        }
        
        res.json({
            success: true,
            data: replies
        });
    } catch (error) {
        console.error('Get post replies error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to fetch post replies',
            error: error.message
        });
    }
});

// Update forum post
router.put('/posts/:postId', authenticate, upload.array('attachments', 5), async (req, res) => {
    try {
        const { postId } = req.params;
        const userId = req.user.id;
        const updates = {
            title: req.body.title,
            content: req.body.content,
            tags: req.body.tags ? req.body.tags.split(',').map(tag => tag.trim()) : []
        };

        // Process new attachments
        if (req.files && req.files.length > 0) {
            updates.attachments = req.files.map(file => ({
                fileName: file.filename,
                originalName: file.originalname,
                filePath: `/uploads/forum/${file.filename}`,
                fileSize: file.size,
                mimeType: file.mimetype
            }));
        }

        const post = await discussionForumEngine.updatePost(postId, userId, updates);
        
        res.json({
            success: true,
            message: 'Forum post updated successfully',
            data: post
        });
    } catch (error) {
        console.error('Update forum post error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to update forum post',
            error: error.message
        });
    }
});

// Delete forum post
router.delete('/posts/:postId', authenticate, async (req, res) => {
    try {
        const { postId } = req.params;
        const userId = req.user.id;

        const post = await discussionForumEngine.deletePost(postId, userId);
        
        res.json({
            success: true,
            message: 'Forum post deleted successfully',
            data: post
        });
    } catch (error) {
        console.error('Delete forum post error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to delete forum post',
            error: error.message
        });
    }
});

// ==================== VOTING SYSTEM ====================

// Vote on post
router.post('/posts/:postId/vote', authenticate, validateRequest([
    { field: 'voteType', type: 'string', required: true }
]), async (req, res) => {
    try {
        const { postId } = req.params;
        const { voteType } = req.body;
        const userId = req.user.id;

        const result = await discussionForumEngine.votePost(postId, userId, voteType);
        
        res.json({
            success: true,
            message: `Vote ${result.action} successfully`,
            data: result
        });
    } catch (error) {
        console.error('Vote on post error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to vote on post',
            error: error.message
        });
    }
});

// Get post votes
router.get('/posts/:postId/votes', authenticate, async (req, res) => {
    try {
        const { postId } = req.params;

        const votes = await discussionForumEngine.getPostVotes(postId);
        
        res.json({
            success: true,
            data: votes
        });
    } catch (error) {
        console.error('Get post votes error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to fetch post votes',
            error: error.message
        });
    }
});

// ==================== TAGS MANAGEMENT ====================

// Add tag to post
router.post('/posts/:postId/tags', authenticate, validateRequest([
    { field: 'tag', type: 'string', required: true }
]), async (req, res) => {
    try {
        const { postId } = req.params;
        const { tag } = req.body;

        const result = await discussionForumEngine.addTagToPost(postId, tag);
        
        res.status(201).json({
            success: true,
            message: 'Tag added to post successfully',
            data: result
        });
    } catch (error) {
        console.error('Add tag to post error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to add tag to post',
            error: error.message
        });
    }
});

// Remove tag from post
router.delete('/posts/:postId/tags/:tag', authenticate, async (req, res) => {
    try {
        const { postId, tag } = req.params;

        const result = await discussionForumEngine.removeTagFromPost(postId, tag);
        
        res.json({
            success: true,
            message: 'Tag removed from post successfully',
            data: result
        });
    } catch (error) {
        console.error('Remove tag from post error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to remove tag from post',
            error: error.message
        });
    }
});

// Search posts by tag
router.get('/search/tag/:tagName', authenticate, async (req, res) => {
    try {
        const { tagName } = req.params;
        const categoryId = req.query.categoryId || null;

        const posts = await discussionForumEngine.searchByTag(tagName, categoryId);
        
        res.json({
            success: true,
            data: posts
        });
    } catch (error) {
        console.error('Search posts by tag error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to search posts by tag',
            error: error.message
        });
    }
});

// ==================== ATTACHMENTS ====================

// Delete attachment
router.delete('/attachments/:attachmentId', authenticate, async (req, res) => {
    try {
        const { attachmentId } = req.params;
        const userId = req.user.id;

        const attachment = await discussionForumEngine.deleteAttachment(attachmentId, userId);
        
        res.json({
            success: true,
            message: 'Attachment deleted successfully',
            data: attachment
        });
    } catch (error) {
        console.error('Delete attachment error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to delete attachment',
            error: error.message
        });
    }
});

// ==================== VIEWS & ANALYTICS ====================

// Get post views
router.get('/posts/:postId/views', authenticate, async (req, res) => {
    try {
        const { postId } = req.params;
        const timeRange = req.query.timeRange || '24 hours';

        const views = await discussionForumEngine.getPostViews(postId, timeRange);
        
        res.json({
            success: true,
            data: views
        });
    } catch (error) {
        console.error('Get post views error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to fetch post views',
            error: error.message
        });
    }
});

// ==================== SEARCH ====================

// Search posts
router.get('/search', authenticate, async (req, res) => {
    try {
        const { query } = req.query;
        
        if (!query || query.trim().length < 2) {
            return res.status(400).json({
                success: false,
                message: 'Search query must be at least 2 characters long'
            });
        }

        const options = {
            categoryId: req.query.categoryId || null,
            authorId: req.query.authorId || null,
            tags: req.query.tags ? req.query.tags.split(',').map(tag => tag.trim()) : [],
            dateFrom: req.query.dateFrom || null,
            dateTo: req.query.dateTo || null,
            limit: parseInt(req.query.limit) || 20,
            offset: parseInt(req.query.offset) || 0
        };

        const posts = await discussionForumEngine.searchPosts(query.trim(), options);
        
        res.json({
            success: true,
            data: posts
        });
    } catch (error) {
        console.error('Search posts error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to search posts',
            error: error.message
        });
    }
});

// ==================== SUBSCRIPTIONS ====================

// Subscribe to category
router.post('/categories/:categoryId/subscribe', authenticate, validateRequest([
    { field: 'subscriptionType', type: 'string', required: false }
]), async (req, res) => {
    try {
        const { categoryId } = req.params;
        const userId = req.user.id;
        const subscriptionType = req.body.subscriptionType || 'all';

        const subscription = await discussionForumEngine.subscribeToCategory(userId, categoryId, subscriptionType);
        
        res.status(201).json({
            success: true,
            message: 'Subscribed to category successfully',
            data: subscription
        });
    } catch (error) {
        console.error('Subscribe to category error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to subscribe to category',
            error: error.message
        });
    }
});

// Subscribe to post
router.post('/posts/:postId/subscribe', authenticate, validateRequest([
    { field: 'subscriptionType', type: 'string', required: false }
]), async (req, res) => {
    try {
        const { postId } = req.params;
        const userId = req.user.id;
        const subscriptionType = req.body.subscriptionType || 'replies';

        const subscription = await discussionForumEngine.subscribeToPost(userId, postId, subscriptionType);
        
        res.status(201).json({
            success: true,
            message: 'Subscribed to post successfully',
            data: subscription
        });
    } catch (error) {
        console.error('Subscribe to post error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to subscribe to post',
            error: error.message
        });
    }
});

// Unsubscribe from category
router.delete('/categories/:categoryId/subscribe', authenticate, async (req, res) => {
    try {
        const { categoryId } = req.params;
        const userId = req.user.id;

        const subscription = await discussionForumEngine.unsubscribeFromCategory(userId, categoryId);
        
        res.json({
            success: true,
            message: 'Unsubscribed from category successfully',
            data: subscription
        });
    } catch (error) {
        console.error('Unsubscribe from category error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to unsubscribe from category',
            error: error.message
        });
    }
});

// Unsubscribe from post
router.delete('/posts/:postId/subscribe', authenticate, async (req, res) => {
    try {
        const { postId } = req.params;
        const userId = req.user.id;

        const subscription = await discussionForumEngine.unsubscribeFromPost(userId, postId);
        
        res.json({
            success: true,
            message: 'Unsubscribed from post successfully',
            data: subscription
        });
    } catch (error) {
        console.error('Unsubscribe from post error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to unsubscribe from post',
            error: error.message
        });
    }
});

// Get user subscriptions
router.get('/subscriptions', authenticate, async (req, res) => {
    try {
        const userId = req.user.id;

        const subscriptions = await discussionForumEngine.getUserSubscriptions(userId);
        
        res.json({
            success: true,
            data: subscriptions
        });
    } catch (error) {
        console.error('Get user subscriptions error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to fetch user subscriptions',
            error: error.message
        });
    }
});

// ==================== MODERATION ====================

// Moderate post
router.post('/posts/:postId/moderate', authenticate, authorize(['admin', 'teacher']), validateRequest([
    { field: 'action', type: 'string', required: true }
]), async (req, res) => {
    try {
        const { postId } = req.params;
        const { action } = req.body;
        const reason = req.body.reason || null;
        const moderatorId = req.user.id;

        const post = await discussionForumEngine.moderatePost(postId, moderatorId, action, reason);
        
        res.json({
            success: true,
            message: `Post ${action}ed successfully`,
            data: post
        });
    } catch (error) {
        console.error('Moderate post error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to moderate post',
            error: error.message
        });
    }
});

// Get moderation log
router.get('/moderation/log', authenticate, authorize(['admin', 'teacher']), async (req, res) => {
    try {
        const categoryId = req.query.categoryId || null;
        const limit = parseInt(req.query.limit) || 50;

        const logs = await discussionForumEngine.getModerationLog(categoryId, limit);
        
        res.json({
            success: true,
            data: logs
        });
    } catch (error) {
        console.error('Get moderation log error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to fetch moderation log',
            error: error.message
        });
    }
});

// ==================== REPORTING ====================

// Report post
router.post('/posts/:postId/report', authenticate, validateRequest([
    { field: 'reason', type: 'string', required: true }
]), async (req, res) => {
    try {
        const { postId } = req.params;
        const { reason } = req.body;
        const description = req.body.description || null;
        const reporterId = req.user.id;

        const report = await discussionForumEngine.reportPost(postId, reporterId, reason, description);
        
        res.status(201).json({
            success: true,
            message: 'Post reported successfully',
            data: report
        });
    } catch (error) {
        console.error('Report post error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to report post',
            error: error.message
        });
    }
});

// Get post reports
router.get('/reports', authenticate, authorize(['admin', 'teacher']), async (req, res) => {
    try {
        const status = req.query.status || 'pending';
        const limit = parseInt(req.query.limit) || 50;

        const reports = await discussionForumEngine.getPostReports(status, limit);
        
        res.json({
            success: true,
            data: reports
        });
    } catch (error) {
        console.error('Get post reports error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to fetch post reports',
            error: error.message
        });
    }
});

// Resolve post report
router.put('/reports/:reportId/resolve', authenticate, authorize(['admin', 'teacher']), async (req, res) => {
    try {
        const { reportId } = req.params;
        const resolutionNotes = req.body.resolutionNotes || null;
        const moderatorId = req.user.id;

        const report = await discussionForumEngine.resolvePostReport(reportId, moderatorId, resolutionNotes);
        
        res.json({
            success: true,
            message: 'Report resolved successfully',
            data: report
        });
    } catch (error) {
        console.error('Resolve post report error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to resolve report',
            error: error.message
        });
    }
});

// ==================== ANALYTICS & STATISTICS ====================

// Get trending posts
router.get('/trending', authenticate, async (req, res) => {
    try {
        const categoryId = req.query.categoryId || null;
        const timeRange = req.query.timeRange || '7 days';
        const limit = parseInt(req.query.limit) || 10;

        const posts = await discussionForumEngine.getTrendingPosts(categoryId, timeRange, limit);
        
        res.json({
            success: true,
            data: posts
        });
    } catch (error) {
        console.error('Get trending posts error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to fetch trending posts',
            error: error.message
        });
    }
});

// Get forum statistics
router.get('/statistics', authenticate, async (req, res) => {
    try {
        const categoryId = req.query.categoryId || null;
        const dateRange = req.query.dateRange || '30 days';

        const stats = await discussionForumEngine.getForumStatistics(categoryId, dateRange);
        
        res.json({
            success: true,
            data: stats
        });
    } catch (error) {
        console.error('Get forum statistics error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to fetch forum statistics',
            error: error.message
        });
    }
});

// ==================== HEALTH CHECK ====================

// Get discussion forum engine health status
router.get('/health', async (req, res) => {
    try {
        const healthStatus = discussionForumEngine.getHealthStatus();
        
        res.json({
            success: true,
            data: healthStatus
        });
    } catch (error) {
        console.error('Discussion forum engine health check error:', error);
        res.status(500).json({
            success: false,
            message: 'Health check failed',
            error: error.message
        });
    }
});

module.exports = router;