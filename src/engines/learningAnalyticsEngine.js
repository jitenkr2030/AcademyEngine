const { Pool } = require('pg');
const { v4: uuidv4 } = require('uuid');
const ExcelJS = require('exceljs');

class LearningAnalyticsEngine {
    constructor() {
        this.pool = null;
        this.initialized = false;
    }

    async initialize() {
        try {
            // Database connection will be handled by the main server
            this.initialized = true;
            console.log('Learning Analytics Engine initialized successfully');
        } catch (error) {
            console.error('Learning Analytics Engine initialization error:', error);
            throw error;
        }
    }

    // Set database pool
    setDatabasePool(pool) {
        this.pool = pool;
    }

    // Track learning activity
    async trackActivity(data) {
        const {
            user_id,
            activity_type,
            entity_type,
            entity_id,
            duration,
            metadata,
            session_id
        } = data;

        const query = `
            INSERT INTO learning_activities (
                id, user_id, activity_type, entity_type, entity_id,
                duration, metadata, session_id, created_at
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW())
            RETURNING *
        `;

        const values = [
            uuidv4(), user_id, activity_type, entity_type, entity_id,
            duration, JSON.stringify(metadata || {}), session_id
        ];

        try {
            const result = await this.pool.query(query, values);
            return result.rows[0];
        } catch (error) {
            console.error('Track activity error:', error);
            throw error;
        }
    }

    // Get learning analytics for a student
    async getStudentAnalytics(studentId, filters = {}) {
        const {
            start_date,
            end_date,
            subject_id,
            course_id,
            activity_types
        } = filters;

        let query = `
            SELECT 
                la.*,
                s.name as subject_name,
                c.title as course_title,
                ct.title as content_title
            FROM learning_activities la
            LEFT JOIN subjects s ON la.entity_type = 'subject' AND la.entity_id = s.id
            LEFT JOIN courses c ON la.entity_type = 'course' AND la.entity_id = c.id
            LEFT JOIN course_content ct ON la.entity_type = 'content' AND la.entity_id = ct.id
            WHERE la.user_id = $1
        `;

        const values = [studentId];
        let paramCount = 2;

        // Apply filters
        if (start_date) {
            query += ` AND la.created_at >= $${paramCount}`;
            values.push(start_date);
            paramCount++;
        }

        if (end_date) {
            query += ` AND la.created_at <= $${paramCount}`;
            values.push(end_date);
            paramCount++;
        }

        if (subject_id) {
            query += ` AND la.entity_type = 'subject' AND la.entity_id = $${paramCount}`;
            values.push(subject_id);
            paramCount++;
        }

        if (course_id) {
            query += ` AND la.entity_type = 'course' AND la.entity_id = $${paramCount}`;
            values.push(course_id);
            paramCount++;
        }

        if (activity_types && activity_types.length > 0) {
            query += ` AND la.activity_type = ANY($${paramCount})`;
            values.push(activity_types);
            paramCount++;
        }

        query += ` ORDER BY la.created_at DESC`;

        try {
            const result = await this.pool.query(query, values);
            return result.rows;
        } catch (error) {
            console.error('Get student analytics error:', error);
            throw error;
        }
    }

    // Get learning progress summary
    async getLearningProgress(studentId, filters = {}) {
        const { start_date, end_date, subject_id, course_id } = filters;

        let query = `
            SELECT 
                COUNT(*) as total_activities,
                COUNT(DISTINCT DATE(la.created_at)) as active_days,
                SUM(la.duration) as total_duration,
                AVG(la.duration) as average_session_duration,
                COUNT(DISTINCT la.activity_type) as activity_types_count,
                COUNT(DISTINCT la.entity_id) as content_items_accessed
            FROM learning_activities la
            WHERE la.user_id = $1
        `;

        const values = [studentId];
        let paramCount = 2;

        // Apply filters
        if (start_date) {
            query += ` AND la.created_at >= $${paramCount}`;
            values.push(start_date);
            paramCount++;
        }

        if (end_date) {
            query += ` AND la.created_at <= $${paramCount}`;
            values.push(end_date);
            paramCount++;
        }

        if (subject_id) {
            query += ` AND la.entity_type = 'subject' AND la.entity_id = $${paramCount}`;
            values.push(subject_id);
            paramCount++;
        }

        if (course_id) {
            query += ` AND la.entity_type = 'course' AND la.entity_id = $${paramCount}`;
            values.push(course_id);
            paramCount++;
        }

        try {
            const result = await this.pool.query(query, values);
            return result.rows[0];
        } catch (error) {
            console.error('Get learning progress error:', error);
            throw error;
        }
    }

    // Get learning patterns
    async getLearningPatterns(studentId, filters = {}) {
        const { start_date, end_date, granularity = 'day' } = filters;

        let dateFormat, groupBy;
        switch (granularity) {
            case 'hour':
                dateFormat = 'YYYY-MM-DD HH24:00:00';
                groupBy = 'DATE_TRUNC(\'hour\', created_at)';
                break;
            case 'day':
                dateFormat = 'YYYY-MM-DD';
                groupBy = 'DATE(created_at)';
                break;
            case 'week':
                dateFormat = 'YYYY-"W"WW';
                groupBy = 'DATE_TRUNC(\'week\', created_at)';
                break;
            case 'month':
                dateFormat = 'YYYY-MM';
                groupBy = 'DATE_TRUNC(\'month\', created_at)';
                break;
            default:
                dateFormat = 'YYYY-MM-DD';
                groupBy = 'DATE(created_at)';
        }

        let query = `
            SELECT 
                ${groupBy} as period,
                COUNT(*) as activity_count,
                SUM(duration) as total_duration,
                COUNT(DISTINCT activity_type) as activity_types,
                COUNT(DISTINCT entity_id) as content_items,
                array_agg(DISTINCT activity_type) as activity_types_list
            FROM learning_activities
            WHERE user_id = $1
        `;

        const values = [studentId];
        let paramCount = 2;

        // Apply date filters
        if (start_date) {
            query += ` AND created_at >= $${paramCount}`;
            values.push(start_date);
            paramCount++;
        }

        if (end_date) {
            query += ` AND created_at <= $${paramCount}`;
            values.push(end_date);
            paramCount++;
        }

        query += ` GROUP BY ${groupBy} ORDER BY period`;

        try {
            const result = await this.pool.query(query, values);
            return result.rows;
        } catch (error) {
            console.error('Get learning patterns error:', error);
            throw error;
        }
    }

    // Get content performance analytics
    async getContentPerformance(filters = {}) {
        const {
            content_id,
            subject_id,
            course_id,
            start_date,
            end_date,
            limit = 50
        } = filters;

        let query = `
            SELECT 
                ct.id as content_id,
                ct.title as content_title,
                ct.content_type,
                s.name as subject_name,
                c.title as course_title,
                COUNT(la.id) as total_views,
                COUNT(DISTINCT la.user_id) as unique_users,
                SUM(la.duration) as total_duration,
                AVG(la.duration) as average_duration,
                MIN(la.duration) as min_duration,
                MAX(la.duration) as max_duration,
                COUNT(CASE WHEN la.activity_type = 'complete' THEN 1 END) as completions,
                COUNT(CASE WHEN la.activity_type = 'pause' THEN 1 END) as pauses,
                COUNT(CASE WHEN la.activity_type = 'resume' THEN 1 END) as resumes,
                COUNT(CASE WHEN la.activity_type = 'quiz_start' THEN 1 END) as quiz_starts,
                COUNT(CASE WHEN la.activity_type = 'quiz_complete' THEN 1 END) as quiz_completions
            FROM course_content ct
            LEFT JOIN subjects s ON ct.subject_id = s.id
            LEFT JOIN courses c ON ct.course_id = c.id
            LEFT JOIN learning_activities la ON ct.id = la.entity_id AND la.entity_type = 'content'
            WHERE 1=1
        `;

        const values = [];
        let paramCount = 1;

        // Apply filters
        if (content_id) {
            query += ` AND ct.id = $${paramCount}`;
            values.push(content_id);
            paramCount++;
        }

        if (subject_id) {
            query += ` AND ct.subject_id = $${paramCount}`;
            values.push(subject_id);
            paramCount++;
        }

        if (course_id) {
            query += ` AND ct.course_id = $${paramCount}`;
            values.push(course_id);
            paramCount++;
        }

        if (start_date) {
            query += ` AND la.created_at >= $${paramCount}`;
            values.push(start_date);
            paramCount++;
        }

        if (end_date) {
            query += ` AND la.created_at <= $${paramCount}`;
            values.push(end_date);
            paramCount++;
        }

        query += ` GROUP BY ct.id, ct.title, ct.content_type, s.name, c.title`;
        query += ` ORDER BY total_views DESC LIMIT $${paramCount}`;
        values.push(limit);

        try {
            const result = await this.pool.query(query, values);
            return result.rows;
        } catch (error) {
            console.error('Get content performance error:', error);
            throw error;
        }
    }

    // Get student engagement metrics
    async getStudentEngagement(studentId, filters = {}) {
        const { start_date, end_date, subject_id, course_id } = filters;

        let query = `
            SELECT 
                -- Daily engagement
                COUNT(DISTINCT DATE(la.created_at)) as active_days,
                -- Session metrics
                COUNT(DISTINCT la.session_id) as total_sessions,
                AVG(session_stats.avg_session_duration) as avg_session_duration,
                -- Activity diversity
                COUNT(DISTINCT la.activity_type) as activity_types_count,
                COUNT(DISTINCT la.entity_id) as content_items_accessed,
                -- Time investment
                SUM(la.duration) as total_time_spent,
                -- Engagement score (composite metric)
                (
                    (COUNT(DISTINCT DATE(la.created_at)) * 10) + -- Active days weight
                    (COUNT(DISTINCT la.session_id) * 5) + -- Sessions weight
                    (SUM(la.duration) / 60) + -- Time in hours
                    (COUNT(DISTINCT la.activity_type) * 2) -- Diversity weight
                ) as engagement_score
            FROM learning_activities la
            LEFT JOIN (
                SELECT 
                    session_id,
                    AVG(duration) as avg_session_duration
                FROM learning_activities
                WHERE user_id = $1
                GROUP BY session_id
            ) session_stats ON la.session_id = session_stats.session_id
            WHERE la.user_id = $1
        `;

        const values = [studentId];
        let paramCount = 2;

        // Apply filters
        if (start_date) {
            query += ` AND la.created_at >= $${paramCount}`;
            values.push(start_date);
            paramCount++;
        }

        if (end_date) {
            query += ` AND la.created_at <= $${paramCount}`;
            values.push(end_date);
            paramCount++;
        }

        if (subject_id) {
            query += ` AND la.entity_type = 'subject' AND la.entity_id = $${paramCount}`;
            values.push(subject_id);
            paramCount++;
        }

        if (course_id) {
            query += ` AND la.entity_type = 'course' AND la.entity_id = $${paramCount}`;
            values.push(course_id);
            paramCount++;
        }

        try {
            const result = await this.pool.query(query, values);
            return result.rows[0];
        } catch (error) {
            console.error('Get student engagement error:', error);
            throw error;
        }
    }

    // Get learning path analysis
    async getLearningPathAnalysis(studentId, courseId) {
        let query = `
            SELECT 
                ct.id as content_id,
                ct.title as content_title,
                ct.content_type,
                ct.order_index,
                la.activity_type,
                la.created_at as first_accessed,
                la.duration,
                ROW_NUMBER() OVER (ORDER BY la.created_at) as access_sequence,
                LAG(la.created_at) OVER (ORDER BY la.created_at) as previous_access,
                EXTRACT(EPOCH FROM (la.created_at - LAG(la.created_at) OVER (ORDER BY la.created_at))) / 60 as minutes_between_accesses
            FROM learning_activities la
            JOIN course_content ct ON la.entity_id = ct.id AND la.entity_type = 'content'
            WHERE la.user_id = $1 AND ct.course_id = $2
            ORDER BY la.created_at
        `;

        try {
            const result = await this.pool.query(query, [studentId, courseId]);
            return result.rows;
        } catch (error) {
            console.error('Get learning path analysis error:', error);
            throw error;
        }
    }

    // Get comparative analytics
    async getComparativeAnalytics(studentIds, filters = {}) {
        const { start_date, end_date, subject_id, course_id, metrics = ['engagement', 'progress', 'performance'] } = filters;

        if (!studentIds || studentIds.length === 0) {
            throw new Error('Student IDs are required');
        }

        let query = `
            SELECT 
                u.id as student_id,
                u.first_name || ' ' || u.last_name as student_name,
                COUNT(la.id) as total_activities,
                COUNT(DISTINCT DATE(la.created_at)) as active_days,
                SUM(la.duration) as total_duration,
                COUNT(DISTINCT la.session_id) as total_sessions,
                COUNT(DISTINCT la.activity_type) as activity_types_count,
                COUNT(DISTINCT la.entity_id) as content_items_accessed,
                AVG(la.duration) as avg_session_duration
            FROM users u
            LEFT JOIN learning_activities la ON u.id = la.user_id
            WHERE u.id = ANY($1)
        `;

        const values = [studentIds];
        let paramCount = 2;

        // Apply filters
        if (start_date) {
            query += ` AND la.created_at >= $${paramCount}`;
            values.push(start_date);
            paramCount++;
        }

        if (end_date) {
            query += ` AND la.created_at <= $${paramCount}`;
            values.push(end_date);
            paramCount++;
        }

        if (subject_id) {
            query += ` AND la.entity_type = 'subject' AND la.entity_id = $${paramCount}`;
            values.push(subject_id);
            paramCount++;
        }

        if (course_id) {
            query += ` AND la.entity_type = 'course' AND la.entity_id = $${paramCount}`;
            values.push(course_id);
            paramCount++;
        }

        query += ` GROUP BY u.id, u.first_name, u.last_name ORDER BY total_duration DESC`;

        try {
            const result = await this.pool.query(query, values);
            
            // Calculate percentiles and rankings
            const students = result.rows;
            const durations = students.map(s => parseInt(s.total_duration || 0)).sort((a, b) => b - a);
            const activities = students.map(s => parseInt(s.total_activities || 0)).sort((a, b) => b - a);
            
            return students.map(student => {
                const durationPercentile = durations.indexOf(parseInt(student.total_duration || 0)) / durations.length * 100;
                const activityPercentile = activities.indexOf(parseInt(student.total_activities || 0)) / activities.length * 100;
                
                return {
                    ...student,
                    percentiles: {
                        duration: Math.round(durationPercentile),
                        activities: Math.round(activityPercentile),
                        overall: Math.round((durationPercentile + activityPercentile) / 2)
                    }
                };
            });
        } catch (error) {
            console.error('Get comparative analytics error:', error);
            throw error;
        }
    }

    // Get predictive analytics
    async getPredictiveAnalytics(studentId, courseId) {
        // This is a simplified predictive model - in production, you'd use ML models
        let query = `
            WITH student_progress AS (
                SELECT 
                    ct.id as content_id,
                    ct.title as content_title,
                    ct.order_index,
                    ct.content_type,
                    CASE 
                        WHEN la.activity_type = 'complete' THEN 1 
                        ELSE 0 
                    END as completed,
                    la.duration,
                    la.created_at,
                    ROW_NUMBER() OVER (PARTITION BY ct.id ORDER BY la.created_at DESC) as rn
                FROM course_content ct
                LEFT JOIN learning_activities la ON ct.id = la.entity_id AND la.entity_type = 'content' AND la.user_id = $1
                WHERE ct.course_id = $2
            ),
            completion_stats AS (
                SELECT 
                    content_id,
                    MAX(completed) as is_completed,
                    SUM(duration) as total_time_spent,
                    COUNT(*) as access_count,
                    MAX(created_at) as last_accessed
                FROM student_progress
                WHERE rn = 1
                GROUP BY content_id
            )
            SELECT 
                sp.content_id,
                sp.content_title,
                sp.order_index,
                sp.content_type,
                cs.is_completed,
                cs.total_time_spent,
                cs.access_count,
                cs.last_accessed,
                -- Predicted completion time based on average time for similar content
                CASE 
                    WHEN cs.is_completed = 0 THEN
                        (SELECT AVG(duration) 
                         FROM learning_activities la2 
                         JOIN course_content ct2 ON la2.entity_id = ct2.id 
                         WHERE ct2.content_type = sp.content_type 
                         AND la2.activity_type = 'complete' 
                         AND la2.user_id != $1)
                    ELSE NULL
                END as predicted_completion_time,
                -- Risk assessment
                CASE 
                    WHEN cs.is_completed = 1 THEN 'completed'
                    WHEN cs.last_accessed < NOW() - INTERVAL '7 days' THEN 'at_risk'
                    WHEN cs.access_count = 1 AND cs.total_time_spent < 300 THEN 'needs_attention'
                    ELSE 'on_track'
                END as risk_status
            FROM student_progress sp
            LEFT JOIN completion_stats cs ON sp.content_id = cs.content_id
            WHERE sp.rn = 1
            ORDER BY sp.order_index
        `;

        try {
            const result = await this.pool.query(query, [studentId, courseId]);
            
            // Calculate overall risk score
            const riskScores = {
                'completed': 0,
                'on_track': 1,
                'needs_attention': 2,
                'at_risk': 3
            };
            
            const totalRisk = result.rows.reduce((sum, item) => sum + (riskScores[item.risk_status] || 0), 0);
            const maxPossibleRisk = result.rows.length * 3;
            const overallRiskScore = maxPossibleRisk > 0 ? Math.round((totalRisk / maxPossibleRisk) * 100) : 0;
            
            return {
                content_analysis: result.rows,
                risk_assessment: {
                    overall_risk_score: overallRiskScore,
                    risk_distribution: result.rows.reduce((acc, item) => {
                        acc[item.risk_status] = (acc[item.risk_status] || 0) + 1;
                        return acc;
                    }, {})
                }
            };
        } catch (error) {
            console.error('Get predictive analytics error:', error);
            throw error;
        }
    }

    // Generate learning report
    async generateLearningReport(studentId, filters = {}) {
        const { start_date, end_date, subject_id, course_id, include_recommendations = true } = filters;

        try {
            // Get all analytics data
            const [analytics, progress, patterns, engagement, contentPerformance] = await Promise.all([
                this.getStudentAnalytics(studentId, filters),
                this.getLearningProgress(studentId, filters),
                this.getLearningPatterns(studentId, { ...filters, granularity: 'day' }),
                this.getStudentEngagement(studentId, filters),
                this.getContentPerformance({ ...filters, limit: 10 })
            ]);

            const report = {
                student_id: studentId,
                report_period: {
                    start_date: start_date || null,
                    end_date: end_date || null
                },
                summary: {
                    total_activities: progress.total_activities || 0,
                    active_days: progress.active_days || 0,
                    total_duration: progress.total_duration || 0,
                    average_session_duration: progress.average_session_duration || 0,
                    engagement_score: engagement.engagement_score || 0
                },
                learning_patterns: patterns,
                content_performance: contentPerformance,
                detailed_activities: analytics,
                insights: [],
                recommendations: []
            };

            // Generate insights
            if (progress.active_days > 0) {
                const avgActivitiesPerDay = (progress.total_activities || 0) / progress.active_days;
                if (avgActivitiesPerDay < 5) {
                    report.insights.push('Consider increasing daily learning activities for better engagement.');
                } else if (avgActivitiesPerDay > 20) {
                    report.insights.push('High learning activity detected - ensure quality over quantity.');
                }
            }

            if (progress.average_session_duration > 0) {
                if (progress.average_session_duration < 300) { // Less than 5 minutes
                    report.insights.push('Sessions are quite short - consider longer focused study periods.');
                } else if (progress.average_session_duration > 3600) { // More than 1 hour
                    report.insights.push('Very long sessions detected - consider taking breaks for better retention.');
                }
            }

            // Generate recommendations if requested
            if (include_recommendations) {
                // Find content with low completion rates
                const lowCompletionContent = contentPerformance.filter(content => 
                    content.total_views > 0 && (content.completions / content.total_views) < 0.5
                );
                
                if (lowCompletionContent.length > 0) {
                    report.recommendations.push({
                        type: 'content_review',
                        message: 'Some content items have low completion rates and may need review or restructuring.',
                        affected_items: lowCompletionContent.slice(0, 5).map(c => c.content_title)
                    });
                }

                // Time-based recommendations
                if (progress.active_days < 7) {
                    report.recommendations.push({
                        type: 'frequency',
                        message: 'Increase learning frequency for better skill development.',
                        suggestion: 'Aim for at least 30 minutes of daily learning.'
                    });
                }
            }

            return report;
        } catch (error) {
            console.error('Generate learning report error:', error);
            throw error;
        }
    }

    // Export analytics to Excel
    async exportAnalytics(filters = {}) {
        const { student_ids, start_date, end_date, include_detailed = false } = filters;

        if (!student_ids || student_ids.length === 0) {
            throw new Error('Student IDs are required for export');
        }

        const workbook = new ExcelJS.Workbook();
        
        // Summary sheet
        const summarySheet = workbook.addWorksheet('Analytics Summary');
        summarySheet.columns = [
            { header: 'Student ID', key: 'student_id', width: 15 },
            { header: 'Student Name', key: 'student_name', width: 25 },
            { header: 'Total Activities', key: 'total_activities', width: 18 },
            { header: 'Active Days', key: 'active_days', width: 15 },
            { header: 'Total Duration (min)', key: 'total_duration_min', width: 20 },
            { header: 'Avg Session (min)', key: 'avg_session_min', width: 18 },
            { header: 'Engagement Score', key: 'engagement_score', width: 18 }
        ];

        // Get comparative analytics
        const comparativeData = await this.getComparativeAnalytics(student_ids, filters);
        
        comparativeData.forEach(student => {
            summarySheet.addRow({
                student_id: student.student_id,
                student_name: student.student_name,
                total_activities: student.total_activities || 0,
                active_days: student.active_days || 0,
                total_duration_min: Math.round((student.total_duration || 0) / 60),
                avg_session_min: Math.round((student.avg_session_duration || 0) / 60),
                engagement_score: Math.round(student.engagement_score || 0)
            });
        });

        // Detailed activities sheet (if requested)
        if (include_detailed) {
            const detailedSheet = workbook.addWorksheet('Detailed Activities');
            detailedSheet.columns = [
                { header: 'Student ID', key: 'student_id', width: 15 },
                { header: 'Student Name', key: 'student_name', width: 25 },
                { header: 'Activity Type', key: 'activity_type', width: 18 },
                { header: 'Entity Type', key: 'entity_type', width: 15 },
                { header: 'Entity ID', key: 'entity_id', width: 15 },
                { header: 'Duration (sec)', key: 'duration', width: 18 },
                { header: 'Created At', key: 'created_at', width: 20 },
                { header: 'Subject', key: 'subject_name', width: 20 },
                { header: 'Course', key: 'course_title', width: 20 }
            ];

            for (const studentId of student_ids) {
                const activities = await this.getStudentAnalytics(studentId, filters);
                activities.forEach(activity => {
                    detailedSheet.addRow({
                        student_id: studentId,
                        student_name: '', // Will be filled from student data
                        activity_type: activity.activity_type,
                        entity_type: activity.entity_type,
                        entity_id: activity.entity_id,
                        duration: activity.duration,
                        created_at: new Date(activity.created_at).toLocaleString(),
                        subject_name: activity.subject_name || '',
                        course_title: activity.course_title || ''
                    });
                });
            }
        }

        return workbook;
    }

    // Get class performance analytics
    async getClassPerformance(classId, filters = {}) {
        const { start_date, end_date, subject_id } = filters;

        let query = `
            SELECT 
                u.id as student_id,
                u.first_name || ' ' || u.last_name as student_name,
                u.email,
                g.name as grade_name,
                COUNT(la.id) as total_activities,
                COUNT(DISTINCT DATE(la.created_at)) as active_days,
                SUM(la.duration) as total_duration,
                COUNT(DISTINCT la.session_id) as total_sessions,
                COUNT(DISTINCT la.activity_type) as activity_types_count,
                COUNT(DISTINCT la.entity_id) as content_items_accessed,
                AVG(la.duration) as avg_session_duration,
                -- Performance metrics
                COUNT(CASE WHEN la.activity_type = 'complete' THEN 1 END) as completed_activities,
                COUNT(CASE WHEN la.activity_type = 'quiz_complete' THEN 1 END) as quiz_completions
            FROM users u
            LEFT JOIN grades g ON u.grade_id = g.id
            LEFT JOIN learning_activities la ON u.id = la.user_id
            WHERE u.class_id = $1 AND u.role = 'student'
        `;

        const values = [classId];
        let paramCount = 2;

        // Apply filters
        if (start_date) {
            query += ` AND la.created_at >= $${paramCount}`;
            values.push(start_date);
            paramCount++;
        }

        if (end_date) {
            query += ` AND la.created_at <= $${paramCount}`;
            values.push(end_date);
            paramCount++;
        }

        if (subject_id) {
            query += ` AND la.entity_type = 'subject' AND la.entity_id = $${paramCount}`;
            values.push(subject_id);
            paramCount++;
        }

        query += ` GROUP BY u.id, u.first_name, u.last_name, u.email, g.name ORDER BY total_duration DESC`;

        try {
            const result = await this.pool.query(query, values);
            
            // Calculate class statistics
            const students = result.rows;
            const classStats = {
                total_students: students.length,
                active_students: students.filter(s => s.total_activities > 0).length,
                average_activities: students.reduce((sum, s) => sum + (s.total_activities || 0), 0) / students.length,
                average_duration: students.reduce((sum, s) => sum + (s.total_duration || 0), 0) / students.length,
                top_performers: students.slice(0, 5),
                needs_attention: students.filter(s => (s.total_activities || 0) < 10)
            };

            return {
                students: students,
                class_statistics: classStats
            };
        } catch (error) {
            console.error('Get class performance error:', error);
            throw error;
        }
    }
}

module.exports = LearningAnalyticsEngine;