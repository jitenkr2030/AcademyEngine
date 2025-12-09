const { Pool } = require('pg');
const { v4: uuidv4 } = require('uuid');
const ExcelJS = require('exceljs');

class AttendanceEngine {
    constructor() {
        this.pool = null;
        this.initialized = false;
    }

    async initialize() {
        try {
            // Database connection will be handled by the main server
            this.initialized = true;
            console.log('Attendance Engine initialized successfully');
        } catch (error) {
            console.error('Attendance Engine initialization error:', error);
            throw error;
        }
    }

    // Set database pool
    setDatabasePool(pool) {
        this.pool = pool;
    }

    // Create attendance session
    async createSession(data) {
        const {
            title,
            description,
            session_type,
            course_id,
            class_id,
            subject_id,
            scheduled_start_time,
            scheduled_end_time,
            actual_start_time,
            actual_end_time,
            created_by,
            location,
            is_mandatory,
            allow_late_entry,
            late_entry_cutoff,
            auto_close_enabled,
            auto_close_time
        } = data;

        const query = `
            INSERT INTO attendance_sessions (
                id, title, description, session_type, course_id, class_id,
                subject_id, scheduled_start_time, scheduled_end_time,
                actual_start_time, actual_end_time, created_by, location,
                is_mandatory, allow_late_entry, late_entry_cutoff,
                auto_close_enabled, auto_close_time, status, created_at, updated_at
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, NOW(), NOW())
            RETURNING *
        `;

        const values = [
            uuidv4(), title, description, session_type, course_id, class_id,
            subject_id, scheduled_start_time, scheduled_end_time,
            actual_start_time, actual_end_time, created_by, location,
            is_mandatory || false, allow_late_entry || false, late_entry_cutoff,
            auto_close_enabled || false, auto_close_time, 'scheduled'
        ];

        try {
            const result = await this.pool.query(query, values);
            return result.rows[0];
        } catch (error) {
            console.error('Create attendance session error:', error);
            throw error;
        }
    }

    // Update attendance session
    async updateSession(sessionId, updates) {
        const allowedFields = [
            'title', 'description', 'session_type', 'scheduled_start_time',
            'scheduled_end_time', 'actual_start_time', 'actual_end_time',
            'location', 'is_mandatory', 'allow_late_entry', 'late_entry_cutoff',
            'auto_close_enabled', 'auto_close_time', 'status'
        ];

        const updateFields = [];
        const values = [];
        let paramCount = 1;

        Object.keys(updates).forEach(key => {
            if (allowedFields.includes(key)) {
                updateFields.push(`${key} = $${paramCount}`);
                values.push(updates[key]);
                paramCount++;
            }
        });

        if (updateFields.length === 0) {
            throw new Error('No valid fields to update');
        }

        updateFields.push(`updated_at = NOW()`);
        values.push(sessionId);

        const query = `
            UPDATE attendance_sessions 
            SET ${updateFields.join(', ')}
            WHERE id = $${paramCount}
            RETURNING *
        `;

        try {
            const result = await this.pool.query(query, values);
            return result.rows[0];
        } catch (error) {
            console.error('Update session error:', error);
            throw error;
        }
    }

    // Get session by ID
    async getSession(sessionId) {
        const query = `
            SELECT as.*, 
                   c.title as course_title,
                   cl.name as class_name,
                   s.name as subject_name,
                   u.first_name || ' ' || u.last_name as created_by_name,
                   COUNT(a.id) as total_attendance_records,
                   COUNT(CASE WHEN a.status = 'present' THEN 1 END) as present_count,
                   COUNT(CASE WHEN a.status = 'absent' THEN 1 END) as absent_count,
                   COUNT(CASE WHEN a.status = 'late' THEN 1 END) as late_count,
                   COUNT(CASE WHEN a.status = 'excused' THEN 1 END) as excused_count
            FROM attendance_sessions as
            LEFT JOIN courses c ON as.course_id = c.id
            LEFT JOIN classes cl ON as.class_id = cl.id
            LEFT JOIN subjects s ON as.subject_id = s.id
            LEFT JOIN users u ON as.created_by = u.id
            LEFT JOIN attendance_records a ON as.id = a.session_id
            WHERE as.id = $1
            GROUP BY as.id, c.title, cl.name, s.name, u.first_name, u.last_name
        `;

        try {
            const result = await this.pool.query(query, [sessionId]);
            return result.rows[0];
        } catch (error) {
            console.error('Get session error:', error);
            throw error;
        }
    }

    // List sessions with filters
    async listSessions(filters = {}) {
        let query = `
            SELECT as.*, 
                   c.title as course_title,
                   cl.name as class_name,
                   s.name as subject_name,
                   u.first_name || ' ' || u.last_name as created_by_name,
                   COUNT(a.id) as total_attendance_records,
                   COUNT(CASE WHEN a.status = 'present' THEN 1 END) as present_count
            FROM attendance_sessions as
            LEFT JOIN courses c ON as.course_id = c.id
            LEFT JOIN classes cl ON as.class_id = cl.id
            LEFT JOIN subjects s ON as.subject_id = s.id
            LEFT JOIN users u ON as.created_by = u.id
            LEFT JOIN attendance_records a ON as.id = a.session_id
        `;

        const conditions = [];
        const values = [];
        let paramCount = 1;

        // Apply filters
        if (filters.course_id) {
            conditions.push(`as.course_id = $${paramCount}`);
            values.push(filters.course_id);
            paramCount++;
        }

        if (filters.class_id) {
            conditions.push(`as.class_id = $${paramCount}`);
            values.push(filters.class_id);
            paramCount++;
        }

        if (filters.subject_id) {
            conditions.push(`as.subject_id = $${paramCount}`);
            values.push(filters.subject_id);
            paramCount++;
        }

        if (filters.session_type) {
            conditions.push(`as.session_type = $${paramCount}`);
            values.push(filters.session_type);
            paramCount++;
        }

        if (filters.status) {
            conditions.push(`as.status = $${paramCount}`);
            values.push(filters.status);
            paramCount++;
        }

        if (filters.created_by) {
            conditions.push(`as.created_by = $${paramCount}`);
            values.push(filters.created_by);
            paramCount++;
        }

        if (filters.date_range) {
            const { start, end } = filters.date_range;
            if (start) {
                conditions.push(`as.scheduled_start_time >= $${paramCount}`);
                values.push(start);
                paramCount++;
            }
            if (end) {
                conditions.push(`as.scheduled_start_time <= $${paramCount}`);
                values.push(end);
                paramCount++;
            }
        }

        if (conditions.length > 0) {
            query += ' WHERE ' + conditions.join(' AND ');
        }

        query += ' GROUP BY as.id, c.title, cl.name, s.name, u.first_name, u.last_name';

        // Sorting
        const sortBy = filters.sort_by || 'scheduled_start_time';
        const sortOrder = filters.sort_order || 'DESC';
        query += ` ORDER BY as.${sortBy} ${sortOrder}`;

        // Pagination
        if (filters.limit) {
            query += ` LIMIT $${paramCount}`;
            values.push(filters.limit);
            paramCount++;
        }

        if (filters.offset) {
            query += ` OFFSET $${paramCount}`;
            values.push(filters.offset);
            paramCount++;
        }

        try {
            const result = await this.pool.query(query, values);
            return result.rows;
        } catch (error) {
            console.error('List sessions error:', error);
            throw error;
        }
    }

    // Record attendance
    async recordAttendance(data) {
        const {
            session_id,
            student_id,
            status,
            check_in_time,
            check_out_time,
            notes,
            marked_by,
            location_data
        } = data;

        const query = `
            INSERT INTO attendance_records (
                id, session_id, student_id, status, check_in_time,
                check_out_time, notes, marked_by, location_data, created_at, updated_at
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW(), NOW())
            ON CONFLICT (session_id, student_id) 
            DO UPDATE SET
                status = EXCLUDED.status,
                check_in_time = EXCLUDED.check_in_time,
                check_out_time = EXCLUDED.check_out_time,
                notes = EXCLUDED.notes,
                marked_by = EXCLUDED.marked_by,
                location_data = EXCLUDED.location_data,
                updated_at = NOW()
            RETURNING *
        `;

        const values = [
            uuidv4(), session_id, student_id, status, check_in_time,
            check_out_time, notes, marked_by, JSON.stringify(location_data || {})
        ];

        try {
            const result = await this.pool.query(query, values);
            return result.rows[0];
        } catch (error) {
            console.error('Record attendance error:', error);
            throw error;
        }
    }

    // Bulk record attendance
    async bulkRecordAttendance(sessionId, attendanceData, markedBy) {
        const results = [];
        
        for (const record of attendanceData) {
            try {
                const attendanceRecord = await this.recordAttendance({
                    ...record,
                    session_id: sessionId,
                    marked_by: markedBy
                });
                results.push({ success: true, data: attendanceRecord });
            } catch (error) {
                results.push({ 
                    success: false, 
                    error: error.message, 
                    student_id: record.student_id 
                });
            }
        }

        const successCount = results.filter(r => r.success).length;
        const errorCount = results.filter(r => !r.success).length;

        return {
            results,
            summary: {
                total: results.length,
                successful: successCount,
                failed: errorCount
            }
        };
    }

    // Get attendance records for a session
    async getSessionAttendance(sessionId, filters = {}) {
        let query = `
            SELECT ar.*, 
                   u.first_name || ' ' || u.last_name as student_name,
                   u.email as student_email,
                   u.student_id as student_number,
                   g.name as grade_name,
                   mb.first_name || ' ' || mb.last_name as marked_by_name
            FROM attendance_records ar
            LEFT JOIN users u ON ar.student_id = u.id
            LEFT JOIN grades g ON u.grade_id = g.id
            LEFT JOIN users mb ON ar.marked_by = mb.id
            WHERE ar.session_id = $1
        `;

        const values = [sessionId];
        let paramCount = 2;

        // Apply filters
        if (filters.status) {
            query += ` AND ar.status = $${paramCount}`;
            values.push(filters.status);
            paramCount++;
        }

        if (filters.student_id) {
            query += ` AND ar.student_id = $${paramCount}`;
            values.push(filters.student_id);
            paramCount++;
        }

        if (filters.late_entry === 'true') {
            query += ` AND ar.status = 'late'`;
        }

        // Sorting
        const sortBy = filters.sort_by || 'created_at';
        const sortOrder = filters.sort_order || 'DESC';
        query += ` ORDER BY u.${sortBy} ${sortOrder}`;

        try {
            const result = await this.pool.query(query, values);
            return result.rows;
        } catch (error) {
            console.error('Get session attendance error:', error);
            throw error;
        }
    }

    // Get student attendance history
    async getStudentAttendance(studentId, filters = {}) {
        let query = `
            SELECT ar.*, 
                   as.title as session_title,
                   as.session_type,
                   as.scheduled_start_time,
                   as.scheduled_end_time,
                   as.location,
                   c.title as course_title,
                   s.name as subject_name,
                   mb.first_name || ' ' || mb.last_name as marked_by_name
            FROM attendance_records ar
            JOIN attendance_sessions as ON ar.session_id = as.id
            LEFT JOIN courses c ON as.course_id = c.id
            LEFT JOIN subjects s ON as.subject_id = s.id
            LEFT JOIN users mb ON ar.marked_by = mb.id
            WHERE ar.student_id = $1
        `;

        const values = [studentId];
        let paramCount = 2;

        // Apply filters
        if (filters.course_id) {
            query += ` AND as.course_id = $${paramCount}`;
            values.push(filters.course_id);
            paramCount++;
        }

        if (filters.class_id) {
            query += ` AND as.class_id = $${paramCount}`;
            values.push(filters.class_id);
            paramCount++;
        }

        if (filters.subject_id) {
            query += ` AND as.subject_id = $${paramCount}`;
            values.push(filters.subject_id);
            paramCount++;
        }

        if (filters.status) {
            query += ` AND ar.status = $${paramCount}`;
            values.push(filters.status);
            paramCount++;
        }

        if (filters.date_range) {
            const { start, end } = filters.date_range;
            if (start) {
                query += ` AND as.scheduled_start_time >= $${paramCount}`;
                values.push(start);
                paramCount++;
            }
            if (end) {
                query += ` AND as.scheduled_start_time <= $${paramCount}`;
                values.push(end);
                paramCount++;
            }
        }

        // Sorting
        const sortBy = filters.sort_by || 'as.scheduled_start_time';
        const sortOrder = filters.sort_order || 'DESC';
        query += ` ORDER BY ${sortBy} ${sortOrder}`;

        // Pagination
        if (filters.limit) {
            query += ` LIMIT $${paramCount}`;
            values.push(filters.limit);
            paramCount++;
        }

        if (filters.offset) {
            query += ` OFFSET $${paramCount}`;
            values.push(filters.offset);
            paramCount++;
        }

        try {
            const result = await this.pool.query(query, values);
            return result.rows;
        } catch (error) {
            console.error('Get student attendance error:', error);
            throw error;
        }
    }

    // Get attendance statistics
    async getAttendanceStatistics(studentId, filters = {}) {
        let query = `
            SELECT 
                COUNT(*) as total_sessions,
                COUNT(CASE WHEN ar.status = 'present' THEN 1 END) as present_count,
                COUNT(CASE WHEN ar.status = 'absent' THEN 1 END) as absent_count,
                COUNT(CASE WHEN ar.status = 'late' THEN 1 END) as late_count,
                COUNT(CASE WHEN ar.status = 'excused' THEN 1 END) as excused_count,
                ROUND(
                    (COUNT(CASE WHEN ar.status = 'present' THEN 1 END) * 100.0 / COUNT(*)), 2
                ) as attendance_percentage,
                ROUND(
                    (COUNT(CASE WHEN ar.status IN ('present', 'late') THEN 1 END) * 100.0 / COUNT(*)), 2
                ) as punctuality_percentage
            FROM attendance_records ar
            JOIN attendance_sessions as ON ar.session_id = as.id
            WHERE ar.student_id = $1
        `;

        const values = [studentId];
        let paramCount = 2;

        // Apply filters
        if (filters.course_id) {
            query += ` AND as.course_id = $${paramCount}`;
            values.push(filters.course_id);
            paramCount++;
        }

        if (filters.class_id) {
            query += ` AND as.class_id = $${paramCount}`;
            values.push(filters.class_id);
            paramCount++;
        }

        if (filters.subject_id) {
            query += ` AND as.subject_id = $${paramCount}`;
            values.push(filters.subject_id);
            paramCount++;
        }

        if (filters.date_range) {
            const { start, end } = filters.date_range;
            if (start) {
                query += ` AND as.scheduled_start_time >= $${paramCount}`;
                values.push(start);
                paramCount++;
            }
            if (end) {
                query += ` AND as.scheduled_start_time <= $${paramCount}`;
                values.push(end);
                paramCount++;
            }
        }

        try {
            const result = await this.pool.query(query, values);
            return result.rows[0] || {};
        } catch (error) {
            console.error('Get attendance statistics error:', error);
            throw error;
        }
    }

    // Get class attendance overview
    async getClassAttendance(classId, filters = {}) {
        const { start_date, end_date, course_id, subject_id } = filters;

        let query = `
            SELECT 
                u.id as student_id,
                u.first_name || ' ' || u.last_name as student_name,
                u.email as student_email,
                COUNT(ar.id) as total_sessions,
                COUNT(CASE WHEN ar.status = 'present' THEN 1 END) as present_count,
                COUNT(CASE WHEN ar.status = 'absent' THEN 1 END) as absent_count,
                COUNT(CASE WHEN ar.status = 'late' THEN 1 END) as late_count,
                COUNT(CASE WHEN ar.status = 'excused' THEN 1 END) as excused_count,
                ROUND(
                    (COUNT(CASE WHEN ar.status = 'present' THEN 1 END) * 100.0 / COUNT(ar.id)), 2
                ) as attendance_percentage
            FROM users u
            LEFT JOIN attendance_records ar ON u.id = ar.student_id
            LEFT JOIN attendance_sessions as ON ar.session_id = as.id
            WHERE u.class_id = $1 AND u.role = 'student'
        `;

        const values = [classId];
        let paramCount = 2;

        // Apply filters
        if (start_date) {
            query += ` AND as.scheduled_start_time >= $${paramCount}`;
            values.push(start_date);
            paramCount++;
        }

        if (end_date) {
            query += ` AND as.scheduled_start_time <= $${paramCount}`;
            values.push(end_date);
            paramCount++;
        }

        if (course_id) {
            query += ` AND as.course_id = $${paramCount}`;
            values.push(course_id);
            paramCount++;
        }

        if (subject_id) {
            query += ` AND as.subject_id = $${paramCount}`;
            values.push(subject_id);
            paramCount++;
        }

        query += ` GROUP BY u.id, u.first_name, u.last_name, u.email ORDER BY attendance_percentage DESC`;

        try {
            const result = await this.pool.query(query, values);
            
            // Calculate class statistics
            const students = result.rows;
            const classStats = {
                total_students: students.length,
                average_attendance: students.reduce((sum, s) => sum + parseFloat(s.attendance_percentage || 0), 0) / students.length,
                students_below_threshold: students.filter(s => parseFloat(s.attendance_percentage || 0) < 75).length,
                perfect_attendance: students.filter(s => parseFloat(s.attendance_percentage || 0) === 100).length
            };

            return {
                students: students,
                class_statistics: classStats
            };
        } catch (error) {
            console.error('Get class attendance error:', error);
            throw error;
        }
    }

    // Mark session as started
    async startSession(sessionId, actualStartTime = new Date()) {
        return await this.updateSession(sessionId, {
            actual_start_time: actualStartTime,
            status: 'active'
        });
    }

    // Mark session as ended
    async endSession(sessionId, actualEndTime = new Date()) {
        return await this.updateSession(sessionId, {
            actual_end_time: actualEndTime,
            status: 'completed'
        });
    }

    // Auto-close session based on time
    async autoCloseSession(sessionId) {
        const session = await this.getSession(sessionId);
        
        if (!session) {
            throw new Error('Session not found');
        }

        if (session.status === 'completed') {
            return session; // Already closed
        }

        // Mark absent all students who haven't been marked
        const query = `
            INSERT INTO attendance_records (session_id, student_id, status, notes, created_at, updated_at)
            SELECT $1, u.id, 'absent', 'Auto-marked absent due to session closure', NOW(), NOW()
            FROM users u
            WHERE u.class_id = $2 
            AND u.role = 'student'
            AND u.id NOT IN (
                SELECT student_id FROM attendance_records WHERE session_id = $1
            )
            ON CONFLICT (session_id, student_id) DO NOTHING
        `;

        await this.pool.query(query, [sessionId, session.class_id]);

        // Update session status
        return await this.endSession(sessionId);
    }

    // Export attendance to Excel
    async exportAttendance(filters = {}) {
        const { session_id, class_id, student_id, start_date, end_date } = filters;

        let query = `
            SELECT 
                ar.session_id,
                as.title as session_title,
                as.session_type,
                as.scheduled_start_time,
                as.scheduled_end_time,
                as.location,
                u.first_name || ' ' || u.last_name as student_name,
                u.email as student_email,
                ar.status,
                ar.check_in_time,
                ar.check_out_time,
                ar.notes,
                mb.first_name || ' ' || mb.last_name as marked_by_name,
                ar.created_at as marked_at
            FROM attendance_records ar
            JOIN attendance_sessions as ON ar.session_id = as.id
            LEFT JOIN users u ON ar.student_id = u.id
            LEFT JOIN users mb ON ar.marked_by = mb.id
            WHERE 1=1
        `;

        const values = [];
        let paramCount = 1;

        // Apply filters
        if (session_id) {
            query += ` AND ar.session_id = $${paramCount}`;
            values.push(session_id);
            paramCount++;
        }

        if (class_id) {
            query += ` AND as.class_id = $${paramCount}`;
            values.push(class_id);
            paramCount++;
        }

        if (student_id) {
            query += ` AND ar.student_id = $${paramCount}`;
            values.push(student_id);
            paramCount++;
        }

        if (start_date) {
            query += ` AND as.scheduled_start_time >= $${paramCount}`;
            values.push(start_date);
            paramCount++;
        }

        if (end_date) {
            query += ` AND as.scheduled_start_time <= $${paramCount}`;
            values.push(end_date);
            paramCount++;
        }

        query += ` ORDER BY as.scheduled_start_time, u.last_name, u.first_name`;

        try {
            const result = await this.pool.query(query, values);
            const attendanceData = result.rows;

            // Create Excel workbook
            const workbook = new ExcelJS.Workbook();
            const worksheet = workbook.addWorksheet('Attendance Records');

            // Add headers
            worksheet.columns = [
                { header: 'Session ID', key: 'session_id', width: 15 },
                { header: 'Session Title', key: 'session_title', width: 30 },
                { header: 'Session Type', key: 'session_type', width: 15 },
                { header: 'Scheduled Start', key: 'scheduled_start_time', width: 20 },
                { header: 'Scheduled End', key: 'scheduled_end_time', width: 20 },
                { header: 'Location', key: 'location', width: 20 },
                { header: 'Student Name', key: 'student_name', width: 25 },
                { header: 'Student Email', key: 'student_email', width: 25 },
                { header: 'Status', key: 'status', width: 12 },
                { header: 'Check In Time', key: 'check_in_time', width: 20 },
                { header: 'Check Out Time', key: 'check_out_time', width: 20 },
                { header: 'Notes', key: 'notes', width: 30 },
                { header: 'Marked By', key: 'marked_by_name', width: 25 },
                { header: 'Marked At', key: 'marked_at', width: 20 }
            ];

            // Add data
            attendanceData.forEach(record => {
                worksheet.addRow({
                    session_id: record.session_id,
                    session_title: record.session_title || '',
                    session_type: record.session_type || '',
                    scheduled_start_time: record.scheduled_start_time ? new Date(record.scheduled_start_time).toLocaleString() : '',
                    scheduled_end_time: record.scheduled_end_time ? new Date(record.scheduled_end_time).toLocaleString() : '',
                    location: record.location || '',
                    student_name: record.student_name || '',
                    student_email: record.student_email || '',
                    status: record.status || '',
                    check_in_time: record.check_in_time ? new Date(record.check_in_time).toLocaleString() : '',
                    check_out_time: record.check_out_time ? new Date(record.check_out_time).toLocaleString() : '',
                    notes: record.notes || '',
                    marked_by_name: record.marked_by_name || '',
                    marked_at: record.marked_at ? new Date(record.marked_at).toLocaleString() : ''
                });
            });

            return workbook;
        } catch (error) {
            console.error('Export attendance error:', error);
            throw error;
        }
    }

    // Get attendance dashboard
    async getAttendanceDashboard(filters = {}) {
        const { class_id, course_id, subject_id, date } = filters;

        let query = `
            SELECT 
                as.id as session_id,
                as.title as session_title,
                as.session_type,
                as.scheduled_start_time,
                as.status as session_status,
                COUNT(ar.id) as total_expected_attendance,
                COUNT(CASE WHEN ar.status = 'present' THEN 1 END) as present_count,
                COUNT(CASE WHEN ar.status = 'absent' THEN 1 END) as absent_count,
                COUNT(CASE WHEN ar.status = 'late' THEN 1 END) as late_count,
                ROUND(
                    (COUNT(CASE WHEN ar.status = 'present' THEN 1 END) * 100.0 / NULLIF(COUNT(ar.id), 0)), 2
                ) as attendance_rate
            FROM attendance_sessions as
            LEFT JOIN attendance_records ar ON as.id = ar.session_id
            WHERE 1=1
        `;

        const values = [];
        let paramCount = 1;

        // Apply filters
        if (class_id) {
            query += ` AND as.class_id = $${paramCount}`;
            values.push(class_id);
            paramCount++;
        }

        if (course_id) {
            query += ` AND as.course_id = $${paramCount}`;
            values.push(course_id);
            paramCount++;
        }

        if (subject_id) {
            query += ` AND as.subject_id = $${paramCount}`;
            values.push(subject_id);
            paramCount++;
        }

        if (date) {
            query += ` AND DATE(as.scheduled_start_time) = $${paramCount}`;
            values.push(date);
            paramCount++;
        }

        query += ` GROUP BY as.id, as.title, as.session_type, as.scheduled_start_time, as.status`;
        query += ` ORDER BY as.scheduled_start_time DESC`;

        try {
            const result = await this.pool.query(query, values);
            return result.rows;
        } catch (error) {
            console.error('Get attendance dashboard error:', error);
            throw error;
        }
    }
}

module.exports = AttendanceEngine;