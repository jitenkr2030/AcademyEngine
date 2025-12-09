/**
 * Parent/Guardian Portal Engine
 * Comprehensive family engagement and student monitoring system
 * 
 * Features:
 * - Student progress tracking and reporting
 * - Communication with teachers and staff
 * - Assignment and homework monitoring
 * - Attendance tracking and alerts
 * - Grade and assessment viewing
 * - Parent-teacher conference scheduling
 * - Emergency notifications
 * - Academic calendar access
 * - Behavioral insights and reports
 * - Payment and fee management
 */

const db = require('../config/database');
const notificationEngine = require('./notificationEngine');
const emailService = require('../services/emailService');
const calendarService = require('../services/calendarService');

class ParentPortalEngine {
    constructor() {
        this.name = 'ParentPortalEngine';
        this.version = '1.0.0';
        this.description = 'Parent/Guardian Portal for comprehensive family engagement';
        this.initialized = false;
    }

    async initialize() {
        try {
            console.log('Initializing Parent Portal Engine...');
            
            // Initialize child engines
            if (notificationEngine) {
                await notificationEngine.initialize();
            }

            this.initialized = true;
            console.log('Parent Portal Engine initialized successfully');
            return true;
        } catch (error) {
            console.error('Failed to initialize Parent Portal Engine:', error);
            throw error;
        }
    }

    /**
     * Link a parent/guardian to a student
     */
    async linkParentToStudent(parentId, studentId, relationship = 'parent', accessLevel = 'full') {
        const result = await db.query(`
            INSERT INTO parent_student_links 
            (parent_id, student_id, relationship, access_level, is_active, created_at)
            VALUES ($1, $2, $3, $4, true, NOW())
            ON CONFLICT (parent_id, student_id) 
            DO UPDATE SET 
                relationship = EXCLUDED.relationship,
                access_level = EXCLUDED.access_level,
                is_active = EXCLUDED.is_active,
                updated_at = NOW()
            RETURNING *
        `, [parentId, studentId, relationship, accessLevel]);

        // Log the linkage activity
        await this.logParentActivity(parentId, 'student_linked', {
            studentId,
            relationship,
            accessLevel
        });

        return result.rows[0];
    }

    /**
     * Unlink a parent/guardian from a student
     */
    async unlinkParentFromStudent(parentId, studentId) {
        const result = await db.query(`
            UPDATE parent_student_links 
            SET is_active = false, updated_at = NOW()
            WHERE parent_id = $1 AND student_id = $2
            RETURNING *
        `, [parentId, studentId]);

        await this.logParentActivity(parentId, 'student_unlinked', { studentId });

        return result.rows[0];
    }

    /**
     * Get all students for a parent
     */
    async getParentStudents(parentId) {
        const result = await db.query(`
            SELECT 
                s.*,
                psl.relationship,
                psl.access_level,
                c.name as current_class_name,
                c.grade_level,
                t.first_name as current_teacher_first_name,
                t.last_name as current_teacher_last_name
            FROM parent_student_links psl
            JOIN students s ON s.id = psl.student_id
            LEFT JOIN classes c ON c.id = s.current_class_id
            LEFT JOIN teachers t ON t.id = c.teacher_id
            WHERE psl.parent_id = $1 AND psl.is_active = true
            ORDER BY s.first_name, s.last_name
        `, [parentId]);

        return result.rows;
    }

    /**
     * Get comprehensive student dashboard data
     */
    async getStudentDashboard(parentId, studentId) {
        // Verify parent has access to this student
        const hasAccess = await this.verifyParentAccess(parentId, studentId);
        if (!hasAccess) {
            throw new Error('Parent does not have access to this student');
        }

        const dashboard = {};

        // Basic student info
        const studentInfo = await db.query(`
            SELECT 
                s.*,
                c.name as class_name,
                c.grade_level,
                t.first_name as teacher_first_name,
                t.last_name as teacher_teacher_last_name
            FROM students s
            LEFT JOIN classes c ON c.id = s.current_class_id
            LEFT JOIN teachers t ON t.id = c.teacher_id
            WHERE s.id = $1
        `, [studentId]);
        dashboard.student = studentInfo.rows[0];

        // Current grades
        const grades = await db.query(`
            SELECT 
                g.*,
                su.name as subject_name,
                ac.assessment_type,
                ac.max_score,
                ac.assessment_date
            FROM grades g
            JOIN subjects su ON su.id = g.subject_id
            JOIN assessment_components ac ON ac.id = g.assessment_component_id
            WHERE g.student_id = $1
            ORDER BY ac.assessment_date DESC
            LIMIT 10
        `, [studentId]);
        dashboard.recent_grades = grades.rows;

        // Attendance summary
        const attendance = await db.query(`
            SELECT 
                COUNT(*) as total_days,
                SUM(CASE WHEN status = 'present' THEN 1 ELSE 0 END) as present_days,
                SUM(CASE WHEN status = 'absent' THEN 1 ELSE 0 END) as absent_days,
                SUM(CASE WHEN status = 'late' THEN 1 ELSE 0 END) as late_days,
                ROUND(
                    (SUM(CASE WHEN status = 'present' THEN 1 ELSE 0 END)::decimal / 
                    COUNT(*)::decimal) * 100, 2
                ) as attendance_percentage
            FROM attendance_records
            WHERE student_id = $1 AND date >= NOW() - INTERVAL '30 days'
        `, [studentId]);
        dashboard.attendance_summary = attendance.rows[0];

        // Upcoming assignments
        const assignments = await db.query(`
            SELECT 
                a.*,
                su.name as subject_name,
                c.name as class_name
            FROM assignments a
            JOIN subjects su ON su.id = a.subject_id
            JOIN classes c ON c.id = a.class_id
            WHERE a.class_id = $1 AND a.due_date >= NOW()
            ORDER BY a.due_date ASC
            LIMIT 5
        `, [dashboard.student.current_class_id]);
        dashboard.upcoming_assignments = assignments.rows;

        // Recent behavior records
        const behavior = await db.query(`
            SELECT 
                br.*,
                st.name as behavior_type,
                e.first_name as recorded_by_first_name,
                e.last_name as recorded_by_last_name
            FROM behavior_records br
            JOIN behavior_types st ON st.id = br.behavior_type_id
            JOIN staff e ON e.id = br.recorded_by
            WHERE br.student_id = $1
            ORDER BY br.recorded_date DESC
            LIMIT 5
        `, [studentId]);
        dashboard.recent_behavior = behavior.rows;

        return dashboard;
    }

    /**
     * Get detailed academic progress report
     */
    async getAcademicProgressReport(parentId, studentId, academicYear = null, semester = null) {
        const hasAccess = await this.verifyParentAccess(parentId, studentId);
        if (!hasAccess) {
            throw new Error('Parent does not have access to this student');
        }

        const report = {};

        // Grade trends over time
        const gradeTrends = await db.query(`
            SELECT 
                DATE_TRUNC('month', ac.assessment_date) as month,
                su.name as subject_name,
                AVG(g.score) as average_score,
                COUNT(*) as total_assessments
            FROM grades g
            JOIN subjects su ON su.id = g.subject_id
            JOIN assessment_components ac ON ac.id = g.assessment_component_id
            WHERE g.student_id = $1
            ${academicYear ? 'AND ac.academic_year = $2' : ''}
            ${semester ? 'AND ac.semester = $3' : ''}
            GROUP BY DATE_TRUNC('month', ac.assessment_date), su.name
            ORDER BY month, su.name
        `, academicYear && semester ? [studentId, academicYear, semester] : [studentId]);
        report.grade_trends = gradeTrends.rows;

        // Subject-wise performance
        const subjectPerformance = await db.query(`
            SELECT 
                su.name as subject_name,
                AVG(g.score) as average_score,
                MIN(g.score) as lowest_score,
                MAX(g.score) as highest_score,
                COUNT(*) as total_assessments,
                ROUND(AVG(g.score / ac.max_score * 100), 2) as percentage_score
            FROM grades g
            JOIN subjects su ON su.id = g.subject_id
            JOIN assessment_components ac ON ac.id = g.assessment_component_id
            WHERE g.student_id = $1
            ${academicYear ? 'AND ac.academic_year = $2' : ''}
            ${semester ? 'AND ac.semester = $3' : ''}
            GROUP BY su.id, su.name
            ORDER BY average_score DESC
        `, academicYear && semester ? [studentId, academicYear, semester] : [studentId]);
        report.subject_performance = subjectPerformance.rows;

        // Class ranking (if available)
        const classRanking = await db.query(`
            SELECT 
                su.name as subject_name,
                PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY g.score) as median_score,
                RANK() OVER (PARTITION BY su.name ORDER BY AVG(g.score) DESC) as rank
            FROM grades g
            JOIN subjects su ON su.id = g.subject_id
            WHERE g.student_id = $1
            ${academicYear ? 'AND g.academic_year = $2' : ''}
            ${semester ? 'AND g.semester = $3' : ''}
            GROUP BY su.id, su.name
        `, academicYear && semester ? [studentId, academicYear, semester] : [studentId]);
        report.class_ranking = classRanking.rows;

        // Improvement recommendations
        const recommendations = await this.generateImprovementRecommendations(studentId, academicYear, semester);
        report.recommendations = recommendations;

        return report;
    }

    /**
     * Generate improvement recommendations
     */
    async generateImprovementRecommendations(studentId, academicYear = null, semester = null) {
        const recommendations = [];

        // Analyze attendance correlation
        const attendanceAnalysis = await db.query(`
            SELECT 
                COUNT(*) as total_days,
                SUM(CASE WHEN status = 'present' THEN 1 ELSE 0 END) as present_days,
                ROUND((SUM(CASE WHEN status = 'present' THEN 1 ELSE 0 END)::decimal / 
                       COUNT(*)::decimal) * 100, 2) as attendance_percentage
            FROM attendance_records
            WHERE student_id = $1
            ${academicYear ? 'AND academic_year = $2' : ''}
            ${semester ? 'AND semester = $3' : ''}
        `, academicYear && semester ? [studentId, academicYear, semester] : [studentId]);

        const attendanceRate = attendanceAnalysis.rows[0]?.attendance_percentage || 0;
        if (attendanceRate < 90) {
            recommendations.push({
                type: 'attendance',
                priority: 'high',
                title: 'Improve Attendance',
                description: 'Student attendance is below 90%. Regular attendance is crucial for academic success.',
                suggestions: [
                    'Identify and address barriers to attendance',
                    'Create a consistent morning routine',
                    'Establish consequences for missed days without valid reason',
                    'Communicate with teachers about attendance concerns'
                ]
            });
        }

        // Analyze grade trends
        const gradeAnalysis = await db.query(`
            SELECT 
                su.name as subject_name,
                AVG(g.score / ac.max_score * 100) as average_percentage,
                COUNT(*) as assessment_count
            FROM grades g
            JOIN subjects su ON su.id = g.subject_id
            JOIN assessment_components ac ON ac.id = g.assessment_component_id
            WHERE g.student_id = $1
            ${academicYear ? 'AND ac.academic_year = $2' : ''}
            ${semester ? 'AND ac.semester = $3' : ''}
            GROUP BY su.id, su.name
            HAVING AVG(g.score / ac.max_score * 100) < 70
        `, academicYear && semester ? [studentId, academicYear, semester] : [studentId]);

        for (const subject of gradeAnalysis.rows) {
            if (subject.assessment_count >= 3) { // Only recommend if enough assessments
                recommendations.push({
                    type: 'academic',
                    priority: subject.average_percentage < 50 ? 'high' : 'medium',
                    title: `Improve Performance in ${subject.subject_name}`,
                    description: `Average performance in ${subject.subject_name} is ${subject.average_percentage.toFixed(1)}%.`,
                    suggestions: [
                        'Schedule additional tutoring sessions',
                        'Increase practice and study time for this subject',
                        'Communicate with the subject teacher',
                        'Consider supplementary learning materials',
                        'Review and reinforce foundational concepts'
                    ]
                });
            }
        }

        return recommendations;
    }

    /**
     * Schedule parent-teacher conference
     */
    async scheduleParentTeacherConference(parentId, teacherId, studentId, preferredDate, preferredTime, notes = '') {
        const hasAccess = await this.verifyParentAccess(parentId, studentId);
        if (!hasAccess) {
            throw new Error('Parent does not have access to this student');
        }

        const result = await db.query(`
            INSERT INTO parent_teacher_conferences 
            (parent_id, teacher_id, student_id, requested_date, requested_time, status, notes, created_at)
            VALUES ($1, $2, $3, $4, $5, 'pending', $6, NOW())
            RETURNING *
        `, [parentId, teacherId, studentId, preferredDate, preferredTime, notes]);

        // Log the activity
        await this.logParentActivity(parentId, 'conference_scheduled', {
            teacherId,
            studentId,
            preferredDate,
            preferredTime
        });

        // Send notification to teacher
        if (notificationEngine) {
            await notificationEngine.sendNotification(
                teacherId,
                'conference_request',
                'in_app',
                'New Conference Request',
                `A parent has requested a conference for student #${studentId}`,
                {
                    conferenceId: result.rows[0].id,
                    studentId,
                    parentId
                }
            );
        }

        return result.rows[0];
    }

    /**
     * Get parent's communication history
     */
    async getCommunicationHistory(parentId, studentId = null) {
        const hasAccess = studentId ? await this.verifyParentAccess(parentId, studentId) : true;
        if (!hasAccess) {
            throw new Error('Parent does not have access to this student');
        }

        let query = `
            SELECT 
                pm.*,
                s.first_name as staff_first_name,
                s.last_name as staff_last_name,
                st.first_name as student_first_name,
                st.last_name as student_last_name,
                p.first_name as parent_first_name,
                p.last_name as parent_last_name
            FROM parent_messages pm
            LEFT JOIN staff s ON s.id = pm.staff_id
            LEFT JOIN students st ON st.id = pm.student_id
            LEFT JOIN parents p ON p.id = pm.parent_id
            WHERE pm.parent_id = $1
        `;
        const params = [parentId];

        if (studentId) {
            query += ' AND pm.student_id = $2';
            params.push(studentId);
        }

        query += ' ORDER BY pm.created_at DESC LIMIT 50';

        const result = await db.query(query, params);
        return result.rows;
    }

    /**
     * Send message to teacher/staff
     */
    async sendMessageToStaff(parentId, staffId, studentId, subject, message, priority = 'normal') {
        const hasAccess = await this.verifyParentAccess(parentId, studentId);
        if (!hasAccess) {
            throw new Error('Parent does not have access to this student');
        }

        const result = await db.query(`
            INSERT INTO parent_messages 
            (parent_id, staff_id, student_id, subject, message, priority, is_read, created_at)
            VALUES ($1, $2, $3, $4, $5, $6, false, NOW())
            RETURNING *
        `, [parentId, staffId, studentId, subject, message, priority]);

        // Log the activity
        await this.logParentActivity(parentId, 'message_sent', {
            staffId,
            studentId,
            subject,
            priority
        });

        // Send notification to staff
        if (notificationEngine) {
            await notificationEngine.sendNotification(
                staffId,
                'parent_message',
                priority === 'high' ? 'both' : 'in_app',
                `New Parent Message: ${subject}`,
                message,
                {
                    messageId: result.rows[0].id,
                    parentId,
                    studentId,
                    priority
                }
            );
        }

        return result.rows[0];
    }

    /**
     * Get emergency alerts and notifications
     */
    async getEmergencyAlerts(parentId) {
        const result = await db.query(`
            SELECT 
                ea.*,
                s.first_name as student_first_name,
                s.last_name as student_last_name,
                st.first_name as staff_first_name,
                st.last_name as staff_last_name
            FROM emergency_alerts ea
            JOIN students s ON s.id = ea.student_id
            JOIN parent_student_links psl ON psl.student_id = s.id AND psl.parent_id = $1
            LEFT JOIN staff st ON st.id = ea.created_by
            WHERE ea.is_active = true
            ORDER BY ea.created_at DESC
            LIMIT 20
        `, [parentId]);

        return result.rows;
    }

    /**
     * Create emergency alert
     */
    async createEmergencyAlert(studentId, alertType, description, severity = 'medium', location = null) {
        const result = await db.query(`
            INSERT INTO emergency_alerts 
            (student_id, alert_type, description, severity, location, is_active, created_at)
            VALUES ($1, $2, $3, $4, $5, true, NOW())
            RETURNING *
        `, [studentId, alertType, description, severity, location]);

        // Notify all linked parents
        await this.notifyParentsOfEmergency(result.rows[0]);

        return result.rows[0];
    }

    /**
     * Notify parents of emergency
     */
    async notifyParentsOfEmergency(alert) {
        const parents = await db.query(`
            SELECT DISTINCT psl.parent_id
            FROM parent_student_links psl
            WHERE psl.student_id = $1 AND psl.is_active = true
        `, [alert.student_id]);

        for (const parent of parents.rows) {
            if (notificationEngine) {
                await notificationEngine.sendNotification(
                    parent.parent_id,
                    'emergency',
                    'both',
                    `Emergency Alert for Student #${alert.student_id}`,
                    `${alert.alertType}: ${alert.description}`,
                    {
                        alertId: alert.id,
                        studentId: alert.student_id,
                        severity: alert.severity,
                        location: alert.location
                    }
                );
            }
        }
    }

    /**
     * Get financial information and payment history
     */
    async getFinancialInfo(parentId, studentId = null) {
        let query = `
            SELECT 
                pf.*,
                s.first_name as student_first_name,
                s.last_name as student_last_name,
                p.first_name as parent_first_name,
                p.last_name as parent_last_name
            FROM parent_finances pf
            JOIN students s ON s.id = pf.student_id
            JOIN parents p ON p.id = pf.parent_id
            WHERE pf.parent_id = $1
        `;
        const params = [parentId];

        if (studentId) {
            query += ' AND pf.student_id = $2';
            params.push(studentId);
        }

        query += ' ORDER BY pf.due_date DESC';

        const result = await db.query(query, params);
        return result.rows;
    }

    /**
     * Verify parent has access to student
     */
    async verifyParentAccess(parentId, studentId) {
        const result = await db.query(`
            SELECT 1 FROM parent_student_links
            WHERE parent_id = $1 AND student_id = $2 AND is_active = true
        `, [parentId, studentId]);

        return result.rows.length > 0;
    }

    /**
     * Log parent activity
     */
    async logParentActivity(parentId, activityType, details = {}) {
        try {
            await db.query(`
                INSERT INTO parent_activity_logs
                (parent_id, activity_type, details, ip_address, user_agent, created_at)
                VALUES ($1, $2, $3, $4, $5, NOW())
            `, [
                parentId,
                activityType,
                JSON.stringify(details),
                null, // IP would be captured from request
                null  // User agent would be captured from request
            ]);
        } catch (error) {
            console.error('Failed to log parent activity:', error);
        }
    }

    /**
     * Get parent activity summary
     */
    async getParentActivitySummary(parentId, days = 30) {
        const result = await db.query(`
            SELECT 
                activity_type,
                COUNT(*) as count,
                MAX(created_at) as last_activity
            FROM parent_activity_logs
            WHERE parent_id = $1 AND created_at >= NOW() - INTERVAL '${days} days'
            GROUP BY activity_type
            ORDER BY count DESC
        `, [parentId]);

        return result.rows;
    }

    /**
     * Get calendar events for parent
     */
    async getCalendarEvents(parentId, studentId = null, startDate = null, endDate = null) {
        let query = `
            SELECT DISTINCT
                e.*,
                c.name as class_name,
                s.first_name as student_first_name,
                s.last_name as student_last_name
            FROM calendar_events e
            LEFT JOIN classes c ON c.id = e.class_id
            LEFT JOIN students s ON s.id = e.student_id
            LEFT JOIN parent_student_links psl ON psl.student_id = s.id AND psl.parent_id = $1
            WHERE (e.event_type = 'general' OR psl.parent_id IS NOT NULL)
        `;
        const params = [parentId];

        if (studentId) {
            query += ' AND (e.student_id = $2 OR psl.student_id = $2)';
            params.push(studentId);
        }

        if (startDate && endDate) {
            query += ' AND e.event_date BETWEEN $' + (params.length + 1) + ' AND $' + (params.length + 2);
            params.push(startDate, endDate);
        }

        query += ' ORDER BY e.event_date ASC';

        const result = await db.query(query, params);
        return result.rows;
    }

    /**
     * Get parent dashboard analytics
     */
    async getParentAnalytics(parentId, timeframe = '30d') {
        const analytics = {};

        // Overall engagement metrics
        const engagement = await db.query(`
            SELECT 
                COUNT(DISTINCT psl.student_id) as total_students,
                COUNT(DISTINCT CASE WHEN pm.id IS NOT NULL THEN pm.id END) as total_messages,
                COUNT(DISTINCT CASE WHEN ptc.id IS NOT NULL THEN ptc.id END) as total_conferences,
                COUNT(DISTINCT CASE WHEN ea.id IS NOT NULL THEN ea.id END) as emergency_alerts_received
            FROM parent_student_links psl
            LEFT JOIN parent_messages pm ON pm.parent_id = psl.parent_id
            LEFT JOIN parent_teacher_conferences ptc ON ptc.parent_id = psl.parent_id
            LEFT JOIN emergency_alerts ea ON ea.student_id = psl.student_id
            WHERE psl.parent_id = $1 
            AND psl.created_at >= NOW() - INTERVAL '${timeframe}'
        `, [parentId]);
        analytics.engagement = engagement.rows[0];

        // Student performance summary
        const performance = await db.query(`
            SELECT 
                s.id as student_id,
                s.first_name,
                s.last_name,
                AVG(g.score / ac.max_score * 100) as average_performance,
                COUNT(g.id) as total_assessments
            FROM parent_student_links psl
            JOIN students s ON s.id = psl.student_id
            LEFT JOIN grades g ON g.student_id = s.id
            LEFT JOIN assessment_components ac ON ac.id = g.assessment_component_id
            WHERE psl.parent_id = $1 
            AND psl.created_at >= NOW() - INTERVAL '${timeframe}'
            GROUP BY s.id, s.first_name, s.last_name
        `, [parentId]);
        analytics.student_performance = performance.rows;

        // Communication frequency
        const communicationFreq = await db.query(`
            SELECT 
                DATE_TRUNC('week', pm.created_at) as week,
                COUNT(*) as messages_sent
            FROM parent_messages pm
            WHERE pm.parent_id = $1
            AND pm.created_at >= NOW() - INTERVAL '${timeframe}'
            GROUP BY DATE_TRUNC('week', pm.created_at)
            ORDER BY week
        `, [parentId]);
        analytics.communication_frequency = communicationFreq.rows;

        return analytics;
    }
}

module.exports = new ParentPortalEngine();