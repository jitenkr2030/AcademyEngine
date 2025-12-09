/**
 * Parent Portal Routes
 * Comprehensive API endpoints for parent/guardian portal functionality
 */

const express = require('express');
const router = express.Router();
const parentPortalEngine = require('../engines/parentPortalEngine');
const auth = require('../middleware/auth');
const upload = require('../middleware/upload');

// Apply authentication to all routes
router.use(auth.authenticate);

// Get parent profile and linked students
router.get('/profile', async (req, res) => {
    try {
        const parentId = req.user.userId;
        
        const students = await parentPortalEngine.getParentStudents(parentId);
        
        res.json({
            success: true,
            data: {
                parent: req.user,
                linked_students: students,
                total_students: students.length
            }
        });
    } catch (error) {
        console.error('Get parent profile error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to get parent profile',
            error: error.message
        });
    }
});

// Get student dashboard
router.get('/students/:studentId/dashboard', async (req, res) => {
    try {
        const parentId = req.user.userId;
        const { studentId } = req.params;
        
        const dashboard = await parentPortalEngine.getStudentDashboard(parentId, studentId);
        
        res.json({
            success: true,
            data: dashboard
        });
    } catch (error) {
        console.error('Get student dashboard error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to get student dashboard',
            error: error.message
        });
    }
});

// Get academic progress report
router.get('/students/:studentId/progress', async (req, res) => {
    try {
        const parentId = req.user.userId;
        const { studentId } = req.params;
        const { academicYear, semester } = req.query;
        
        const report = await parentPortalEngine.getAcademicProgressReport(
            parentId, 
            studentId, 
            academicYear, 
            semester
        );
        
        res.json({
            success: true,
            data: report
        });
    } catch (error) {
        console.error('Get academic progress error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to get academic progress',
            error: error.message
        });
    }
});

// Schedule parent-teacher conference
router.post('/conferences/schedule', async (req, res) => {
    try {
        const parentId = req.user.userId;
        const { teacherId, studentId, preferredDate, preferredTime, notes } = req.body;
        
        const conference = await parentPortalEngine.scheduleParentTeacherConference(
            parentId,
            teacherId,
            studentId,
            preferredDate,
            preferredTime,
            notes
        );
        
        res.json({
            success: true,
            message: 'Conference request submitted successfully',
            data: conference
        });
    } catch (error) {
        console.error('Schedule conference error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to schedule conference',
            error: error.message
        });
    }
});

// Get parent's conferences
router.get('/conferences', async (req, res) => {
    try {
        const parentId = req.user.userId;
        const { status, studentId } = req.query;
        
        let query = `
            SELECT 
                ptc.*,
                s.first_name as student_first_name,
                s.last_name as student_last_name,
                t.first_name as teacher_first_name,
                t.last_name as teacher_last_name
            FROM parent_teacher_conferences ptc
            JOIN students s ON s.id = ptc.student_id
            JOIN teachers t ON t.id = ptc.teacher_id
            WHERE ptc.parent_id = $1
        `;
        const params = [parentId];
        
        if (status) {
            query += ` AND ptc.status = $${params.length + 1}`;
            params.push(status);
        }
        
        if (studentId) {
            query += ` AND ptc.student_id = $${params.length + 1}`;
            params.push(studentId);
        }
        
        query += ' ORDER BY ptc.requested_date DESC, ptc.requested_time DESC';
        
        const result = await parentPortalEngine.db.query(query, params);
        
        res.json({
            success: true,
            data: result.rows
        });
    } catch (error) {
        console.error('Get conferences error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to get conferences',
            error: error.message
        });
    }
});

// Send message to staff
router.post('/messages/send', async (req, res) => {
    try {
        const parentId = req.user.userId;
        const { staffId, studentId, subject, message, priority } = req.body;
        
        const result = await parentPortalEngine.sendMessageToStaff(
            parentId,
            staffId,
            studentId,
            subject,
            message,
            priority
        );
        
        res.json({
            success: true,
            message: 'Message sent successfully',
            data: result
        });
    } catch (error) {
        console.error('Send message error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to send message',
            error: error.message
        });
    }
});

// Get communication history
router.get('/messages', async (req, res) => {
    try {
        const parentId = req.user.userId;
        const { studentId, limit = 50 } = req.query;
        
        const history = await parentPortalEngine.getCommunicationHistory(parentId, studentId);
        
        res.json({
            success: true,
            data: history.slice(0, parseInt(limit))
        });
    } catch (error) {
        console.error('Get communication history error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to get communication history',
            error: error.message
        });
    }
});

// Mark message as read
router.put('/messages/:messageId/read', async (req, res) => {
    try {
        const parentId = req.user.userId;
        const { messageId } = req.params;
        
        const result = await parentPortalEngine.db.query(`
            UPDATE parent_messages 
            SET is_read = true, read_at = NOW()
            WHERE id = $1 AND parent_id = $2
            RETURNING *
        `, [messageId, parentId]);
        
        if (result.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'Message not found'
            });
        }
        
        res.json({
            success: true,
            message: 'Message marked as read',
            data: result.rows[0]
        });
    } catch (error) {
        console.error('Mark message read error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to mark message as read',
            error: error.message
        });
    }
});

// Get emergency alerts
router.get('/alerts/emergency', async (req, res) => {
    try {
        const parentId = req.user.userId;
        
        const alerts = await parentPortalEngine.getEmergencyAlerts(parentId);
        
        res.json({
            success: true,
            data: alerts
        });
    } catch (error) {
        console.error('Get emergency alerts error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to get emergency alerts',
            error: error.message
        });
    }
});

// Get financial information
router.get('/financial', async (req, res) => {
    try {
        const parentId = req.user.userId;
        const { studentId } = req.query;
        
        const financialInfo = await parentPortalEngine.getFinancialInfo(parentId, studentId);
        
        res.json({
            success: true,
            data: financialInfo
        });
    } catch (error) {
        console.error('Get financial info error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to get financial information',
            error: error.message
        });
    }
});

// Get calendar events
router.get('/calendar', async (req, res) => {
    try {
        const parentId = req.user.userId;
        const { studentId, startDate, endDate } = req.query;
        
        const events = await parentPortalEngine.getCalendarEvents(
            parentId,
            studentId,
            startDate,
            endDate
        );
        
        res.json({
            success: true,
            data: events
        });
    } catch (error) {
        console.error('Get calendar events error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to get calendar events',
            error: error.message
        });
    }
});

// Get parent analytics
router.get('/analytics', async (req, res) => {
    try {
        const parentId = req.user.userId;
        const { timeframe = '30d' } = req.query;
        
        const analytics = await parentPortalEngine.getParentAnalytics(parentId, timeframe);
        
        res.json({
            success: true,
            data: analytics
        });
    } catch (error) {
        console.error('Get parent analytics error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to get analytics',
            error: error.message
        });
    }
});

// Get parent activity summary
router.get('/activity', async (req, res) => {
    try {
        const parentId = req.user.userId;
        const { days = 30 } = req.query;
        
        const activity = await parentPortalEngine.getParentActivitySummary(parentId, days);
        
        res.json({
            success: true,
            data: activity
        });
    } catch (error) {
        console.error('Get parent activity error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to get parent activity',
            error: error.message
        });
    }
});

// Get student's grades (detailed view)
router.get('/students/:studentId/grades', async (req, res) => {
    try {
        const parentId = req.user.userId;
        const { studentId } = req.params;
        const { subjectId, academicYear, semester, limit = 50 } = req.query;
        
        let query = `
            SELECT 
                g.*,
                su.name as subject_name,
                ac.assessment_type,
                ac.max_score,
                ac.assessment_date,
                ac.description as assessment_description,
                t.first_name as teacher_first_name,
                t.last_name as teacher_last_name
            FROM grades g
            JOIN subjects su ON su.id = g.subject_id
            JOIN assessment_components ac ON ac.id = g.assessment_component_id
            LEFT JOIN teachers t ON t.id = ac.teacher_id
            WHERE g.student_id = $1
        `;
        const params = [studentId];
        
        if (subjectId) {
            query += ` AND g.subject_id = $${params.length + 1}`;
            params.push(subjectId);
        }
        
        if (academicYear) {
            query += ` AND ac.academic_year = $${params.length + 1}`;
            params.push(academicYear);
        }
        
        if (semester) {
            query += ` AND ac.semester = $${params.length + 1}`;
            params.push(semester);
        }
        
        query += ` ORDER BY ac.assessment_date DESC LIMIT $${params.length + 1}`;
        params.push(parseInt(limit));
        
        const result = await parentPortalEngine.db.query(query, params);
        
        res.json({
            success: true,
            data: result.rows
        });
    } catch (error) {
        console.error('Get student grades error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to get student grades',
            error: error.message
        });
    }
});

// Get student's attendance records
router.get('/students/:studentId/attendance', async (req, res) => {
    try {
        const parentId = req.user.userId;
        const { studentId } = req.params;
        const { startDate, endDate, status } = req.query;
        
        let query = `
            SELECT 
                ar.*,
                c.name as class_name,
                t.first_name as teacher_first_name,
                t.last_name as teacher_last_name
            FROM attendance_records ar
            LEFT JOIN classes c ON c.id = ar.class_id
            LEFT JOIN teachers t ON t.id = ar.teacher_id
            WHERE ar.student_id = $1
        `;
        const params = [studentId];
        
        if (startDate && endDate) {
            query += ` AND ar.date BETWEEN $${params.length + 1} AND $${params.length + 2}`;
            params.push(startDate, endDate);
        }
        
        if (status) {
            query += ` AND ar.status = $${params.length + 1}`;
            params.push(status);
        }
        
        query += ' ORDER BY ar.date DESC';
        
        const result = await parentPortalEngine.db.query(query, params);
        
        res.json({
            success: true,
            data: result.rows
        });
    } catch (error) {
        console.error('Get attendance records error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to get attendance records',
            error: error.message
        });
    }
});

// Get student's assignments
router.get('/students/:studentId/assignments', async (req, res) => {
    try {
        const parentId = req.user.userId;
        const { studentId } = req.params;
        const { status, subjectId, dueDateFrom, dueDateTo } = req.query;
        
        let query = `
            SELECT 
                a.*,
                su.name as subject_name,
                c.name as class_name,
                s.submission_date,
                s.score as submission_score,
                s.feedback,
                s.status as submission_status
            FROM assignments a
            JOIN subjects su ON su.id = a.subject_id
            JOIN classes c ON c.id = a.class_id
            LEFT JOIN assignment_submissions s ON s.assignment_id = a.id AND s.student_id = $1
            WHERE a.class_id = (
                SELECT current_class_id FROM students WHERE id = $1
            )
        `;
        const params = [studentId];
        
        if (subjectId) {
            query += ` AND a.subject_id = $${params.length + 1}`;
            params.push(subjectId);
        }
        
        if (dueDateFrom && dueDateTo) {
            query += ` AND a.due_date BETWEEN $${params.length + 1} AND $${params.length + 2}`;
            params.push(dueDateFrom, dueDateTo);
        }
        
        if (status) {
            if (status === 'submitted') {
                query += ` AND s.id IS NOT NULL`;
            } else if (status === 'pending') {
                query += ` AND s.id IS NULL AND a.due_date >= NOW()`;
            } else if (status === 'overdue') {
                query += ` AND s.id IS NULL AND a.due_date < NOW()`;
            }
        }
        
        query += ' ORDER BY a.due_date DESC';
        
        const result = await parentPortalEngine.db.query(query, params);
        
        res.json({
            success: true,
            data: result.rows
        });
    } catch (error) {
        console.error('Get assignments error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to get assignments',
            error: error.message
        });
    }
});

// Get behavior records
router.get('/students/:studentId/behavior', async (req, res) => {
    try {
        const parentId = req.user.userId;
        const { studentId } = req.params;
        const { startDate, endDate, behaviorType } = req.query;
        
        let query = `
            SELECT 
                br.*,
                bt.name as behavior_type_name,
                bt.description as behavior_type_description,
                e.first_name as recorded_by_first_name,
                e.last_name as recorded_by_last_name,
                e.role as recorded_by_role
            FROM behavior_records br
            JOIN behavior_types bt ON bt.id = br.behavior_type_id
            JOIN staff e ON e.id = br.recorded_by
            WHERE br.student_id = $1
        `;
        const params = [studentId];
        
        if (startDate && endDate) {
            query += ` AND br.recorded_date BETWEEN $${params.length + 1} AND $${params.length + 2}`;
            params.push(startDate, endDate);
        }
        
        if (behaviorType) {
            query += ` AND br.behavior_type_id = $${params.length + 1}`;
            params.push(behaviorType);
        }
        
        query += ' ORDER BY br.recorded_date DESC';
        
        const result = await parentPortalEngine.db.query(query, params);
        
        res.json({
            success: true,
            data: result.rows
        });
    } catch (error) {
        console.error('Get behavior records error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to get behavior records',
            error: error.message
        });
    }
});

// Export parent data (GDPR compliance)
router.post('/data/export', async (req, res) => {
    try {
        const parentId = req.user.userId;
        
        const exportData = {
            profile: req.user,
            linked_students: await parentPortalEngine.getParentStudents(parentId),
            messages: await parentPortalEngine.getCommunicationHistory(parentId),
            conferences: await parentPortalEngine.getParentAnalytics(parentId, '365d'),
            financial_records: await parentPortalEngine.getFinancialInfo(parentId),
            activity_log: await parentPortalEngine.getParentActivitySummary(parentId, '365d'),
            exported_at: new Date().toISOString()
        };
        
        res.json({
            success: true,
            message: 'Data export prepared successfully',
            data: exportData
        });
    } catch (error) {
        console.error('Export parent data error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to export data',
            error: error.message
        });
    }
});

module.exports = router;