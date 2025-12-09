const express = require('express');
const router = express.Router();

// Apply middleware to all routes
router.use((req, res, next) => {
    req.learningAnalyticsEngine = req.app.get('learningAnalyticsEngine');
    next();
});

// Track learning activity
router.post('/track', async (req, res) => {
    try {
        const {
            activity_type,
            entity_type,
            entity_id,
            duration,
            metadata,
            session_id
        } = req.body;

        const activityData = {
            user_id: req.user.id,
            activity_type,
            entity_type,
            entity_id,
            duration,
            metadata,
            session_id
        };

        // Validate required fields
        const requiredFields = ['activity_type', 'entity_type', 'entity_id'];
        const missingFields = requiredFields.filter(field => !activityData[field]);
        
        if (missingFields.length > 0) {
            return res.status(400).json({
                error: 'Missing required fields',
                fields: missingFields
            });
        }

        const activity = await req.learningAnalyticsEngine.trackActivity(activityData);
        
        res.status(201).json({
            success: true,
            data: activity,
            message: 'Activity tracked successfully'
        });
    } catch (error) {
        console.error('Track activity error:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Get student's learning analytics
router.get('/student/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const filters = {
            start_date: req.query.start_date,
            end_date: req.query.end_date,
            subject_id: req.query.subject_id,
            course_id: req.query.course_id,
            activity_types: req.query.activity_types ? req.query.activity_types.split(',') : undefined
        };

        // Remove undefined values
        Object.keys(filters).forEach(key => {
            if (filters[key] === undefined) {
                delete filters[key];
            }
        });

        const analytics = await req.learningAnalyticsEngine.getStudentAnalytics(id, filters);
        
        res.json({
            success: true,
            data: analytics,
            count: analytics.length
        });
    } catch (error) {
        console.error('Get student analytics error:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Get learning progress summary
router.get('/student/:id/progress', async (req, res) => {
    try {
        const { id } = req.params;
        const filters = {
            start_date: req.query.start_date,
            end_date: req.query.end_date,
            subject_id: req.query.subject_id,
            course_id: req.query.course_id
        };

        // Remove undefined values
        Object.keys(filters).forEach(key => {
            if (filters[key] === undefined) {
                delete filters[key];
            }
        });

        const progress = await req.learningAnalyticsEngine.getLearningProgress(id, filters);
        
        res.json({
            success: true,
            data: progress
        });
    } catch (error) {
        console.error('Get learning progress error:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Get learning patterns
router.get('/student/:id/patterns', async (req, res) => {
    try {
        const { id } = req.params;
        const filters = {
            start_date: req.query.start_date,
            end_date: req.query.end_date,
            granularity: req.query.granularity || 'day'
        };

        // Remove undefined values
        Object.keys(filters).forEach(key => {
            if (filters[key] === undefined) {
                delete filters[key];
            }
        });

        const patterns = await req.learningAnalyticsEngine.getLearningPatterns(id, filters);
        
        res.json({
            success: true,
            data: patterns,
            granularity: filters.granularity
        });
    } catch (error) {
        console.error('Get learning patterns error:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Get student engagement metrics
router.get('/student/:id/engagement', async (req, res) => {
    try {
        const { id } = req.params;
        const filters = {
            start_date: req.query.start_date,
            end_date: req.query.end_date,
            subject_id: req.query.subject_id,
            course_id: req.query.course_id
        };

        // Remove undefined values
        Object.keys(filters).forEach(key => {
            if (filters[key] === undefined) {
                delete filters[key];
            }
        });

        const engagement = await req.learningAnalyticsEngine.getStudentEngagement(id, filters);
        
        res.json({
            success: true,
            data: engagement
        });
    } catch (error) {
        console.error('Get student engagement error:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Get learning path analysis
router.get('/student/:id/learning-path/:courseId', async (req, res) => {
    try {
        const { id, courseId } = req.params;
        
        const pathAnalysis = await req.learningAnalyticsEngine.getLearningPathAnalysis(id, courseId);
        
        res.json({
            success: true,
            data: pathAnalysis,
            course_id: courseId
        });
    } catch (error) {
        console.error('Get learning path analysis error:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Get comparative analytics
router.post('/comparative', async (req, res) => {
    try {
        const { student_ids, filters = {} } = req.body;

        if (!student_ids || student_ids.length === 0) {
            return res.status(400).json({
                error: 'Student IDs are required'
            });
        }

        // Remove undefined values from filters
        Object.keys(filters).forEach(key => {
            if (filters[key] === undefined) {
                delete filters[key];
            }
        });

        const comparative = await req.learningAnalyticsEngine.getComparativeAnalytics(student_ids, filters);
        
        res.json({
            success: true,
            data: comparative,
            count: comparative.length
        });
    } catch (error) {
        console.error('Get comparative analytics error:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Get predictive analytics
router.get('/student/:id/predictive/:courseId', async (req, res) => {
    try {
        const { id, courseId } = req.params;
        
        const predictive = await req.learningAnalyticsEngine.getPredictiveAnalytics(id, courseId);
        
        res.json({
            success: true,
            data: predictive,
            student_id: id,
            course_id: courseId
        });
    } catch (error) {
        console.error('Get predictive analytics error:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Generate learning report
router.get('/student/:id/report', async (req, res) => {
    try {
        const { id } = req.params;
        const filters = {
            start_date: req.query.start_date,
            end_date: req.query.end_date,
            subject_id: req.query.subject_id,
            course_id: req.query.course_id,
            include_recommendations: req.query.include_recommendations !== 'false'
        };

        // Remove undefined values
        Object.keys(filters).forEach(key => {
            if (filters[key] === undefined) {
                delete filters[key];
            }
        });

        const report = await req.learningAnalyticsEngine.generateLearningReport(id, filters);
        
        res.json({
            success: true,
            data: report,
            student_id: id
        });
    } catch (error) {
        console.error('Generate learning report error:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Get content performance analytics
router.get('/content/performance', async (req, res) => {
    try {
        const filters = {
            content_id: req.query.content_id,
            subject_id: req.query.subject_id,
            course_id: req.query.course_id,
            start_date: req.query.start_date,
            end_date: req.query.end_date,
            limit: req.query.limit ? parseInt(req.query.limit) : 50
        };

        // Remove undefined values
        Object.keys(filters).forEach(key => {
            if (filters[key] === undefined) {
                delete filters[key];
            }
        });

        const performance = await req.learningAnalyticsEngine.getContentPerformance(filters);
        
        res.json({
            success: true,
            data: performance,
            count: performance.length
        });
    } catch (error) {
        console.error('Get content performance error:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Get class performance analytics
router.get('/class/:id/performance', async (req, res) => {
    try {
        const { id } = req.params;
        const filters = {
            start_date: req.query.start_date,
            end_date: req.query.end_date,
            subject_id: req.query.subject_id
        };

        // Remove undefined values
        Object.keys(filters).forEach(key => {
            if (filters[key] === undefined) {
                delete filters[key];
            }
        });

        const classPerformance = await req.learningAnalyticsEngine.getClassPerformance(id, filters);
        
        res.json({
            success: true,
            data: classPerformance,
            class_id: id
        });
    } catch (error) {
        console.error('Get class performance error:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Export analytics to Excel
router.post('/export', async (req, res) => {
    try {
        const { student_ids, filters = {}, include_detailed = false } = req.body;

        if (!student_ids || student_ids.length === 0) {
            return res.status(400).json({
                error: 'Student IDs are required for export'
            });
        }

        // Remove undefined values from filters
        Object.keys(filters).forEach(key => {
            if (filters[key] === undefined) {
                delete filters[key];
            }
        });

        const workbook = await req.learningAnalyticsEngine.exportAnalytics({
            student_ids,
            ...filters,
            include_detailed
        });
        
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', 'attachment; filename=learning_analytics.xlsx');
        
        await workbook.xlsx.write(res);
        res.end();
    } catch (error) {
        console.error('Export analytics error:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Get dashboard analytics (summary for teachers/admins)
router.get('/dashboard', async (req, res) => {
    try {
        const filters = {
            start_date: req.query.start_date,
            end_date: req.query.end_date,
            subject_id: req.query.subject_id,
            course_id: req.query.course_id,
            class_id: req.query.class_id
        };

        // Remove undefined values
        Object.keys(filters).forEach(key => {
            if (filters[key] === undefined) {
                delete filters[key];
            }
        });

        const dashboardData = {};

        // Get overall statistics
        if (filters.class_id) {
            const classPerformance = await req.learningAnalyticsEngine.getClassPerformance(filters.class_id, filters);
            dashboardData.class_performance = classPerformance;
        }

        // Get content performance if course is specified
        if (filters.course_id) {
            const contentPerformance = await req.learningAnalyticsEngine.getContentPerformance({
                ...filters,
                limit: 20
            });
            dashboardData.content_performance = contentPerformance;
        }

        res.json({
            success: true,
            data: dashboardData,
            filters_applied: filters
        });
    } catch (error) {
        console.error('Get dashboard analytics error:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Batch track activities
router.post('/track/batch', async (req, res) => {
    try {
        const { activities } = req.body;

        if (!activities || !Array.isArray(activities) || activities.length === 0) {
            return res.status(400).json({
                error: 'Activities array is required'
            });
        }

        const results = [];
        for (const activityData of activities) {
            try {
                const activity = await req.learningAnalyticsEngine.trackActivity({
                    ...activityData,
                    user_id: req.user.id // Override with authenticated user
                });
                results.push({ success: true, data: activity });
            } catch (error) {
                results.push({ success: false, error: error.message, data: activityData });
            }
        }

        const successCount = results.filter(r => r.success).length;
        const errorCount = results.filter(r => !r.success).length;

        res.json({
            success: true,
            data: results,
            summary: {
                total: results.length,
                successful: successCount,
                failed: errorCount
            }
        });
    } catch (error) {
        console.error('Batch track activities error:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

module.exports = router;