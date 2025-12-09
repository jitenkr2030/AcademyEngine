const express = require('express');
const router = express.Router();

// Apply middleware to all routes
router.use((req, res, next) => {
    req.attendanceEngine = req.app.get('attendanceEngine');
    next();
});

// Create attendance session
router.post('/sessions', async (req, res) => {
    try {
        const sessionData = {
            ...req.body,
            created_by: req.user.id
        };

        // Validate required fields
        const requiredFields = ['title', 'session_type', 'scheduled_start_time', 'scheduled_end_time'];
        const missingFields = requiredFields.filter(field => !sessionData[field]);
        
        if (missingFields.length > 0) {
            return res.status(400).json({
                error: 'Missing required fields',
                fields: missingFields
            });
        }

        const session = await req.attendanceEngine.createSession(sessionData);
        
        res.status(201).json({
            success: true,
            data: session,
            message: 'Attendance session created successfully'
        });
    } catch (error) {
        console.error('Create session error:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Get session by ID
router.get('/sessions/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const session = await req.attendanceEngine.getSession(id);

        if (!session) {
            return res.status(404).json({
                success: false,
                error: 'Session not found'
            });
        }

        res.json({
            success: true,
            data: session
        });
    } catch (error) {
        console.error('Get session error:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Update session
router.put('/sessions/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const updates = req.body;

        const session = await req.attendanceEngine.updateSession(id, updates);
        
        if (!session) {
            return res.status(404).json({
                success: false,
                error: 'Session not found'
            });
        }

        res.json({
            success: true,
            data: session,
            message: 'Session updated successfully'
        });
    } catch (error) {
        console.error('Update session error:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// List sessions
router.get('/sessions', async (req, res) => {
    try {
        const filters = {
            course_id: req.query.course_id,
            class_id: req.query.class_id,
            subject_id: req.query.subject_id,
            session_type: req.query.session_type,
            status: req.query.status,
            created_by: req.query.created_by,
            date_range: req.query.start_date || req.query.end_date ? {
                start: req.query.start_date,
                end: req.query.end_date
            } : undefined,
            sort_by: req.query.sort_by || 'scheduled_start_time',
            sort_order: req.query.sort_order || 'DESC',
            limit: req.query.limit ? parseInt(req.query.limit) : undefined,
            offset: req.query.offset ? parseInt(req.query.offset) : 0
        };

        // Remove undefined values
        Object.keys(filters).forEach(key => {
            if (filters[key] === undefined) {
                delete filters[key];
            }
        });

        const sessions = await req.attendanceEngine.listSessions(filters);
        
        res.json({
            success: true,
            data: sessions,
            pagination: {
                total: sessions.length,
                limit: filters.limit,
                offset: filters.offset
            }
        });
    } catch (error) {
        console.error('List sessions error:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Start session
router.post('/sessions/:id/start', async (req, res) => {
    try {
        const { id } = req.params;
        const { actual_start_time } = req.body;

        const session = await req.attendanceEngine.startSession(id, actual_start_time ? new Date(actual_start_time) : new Date());
        
        if (!session) {
            return res.status(404).json({
                success: false,
                error: 'Session not found'
            });
        }

        res.json({
            success: true,
            data: session,
            message: 'Session started successfully'
        });
    } catch (error) {
        console.error('Start session error:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// End session
router.post('/sessions/:id/end', async (req, res) => {
    try {
        const { id } = req.params;
        const { actual_end_time } = req.body;

        const session = await req.attendanceEngine.endSession(id, actual_end_time ? new Date(actual_end_time) : new Date());
        
        if (!session) {
            return res.status(404).json({
                success: false,
                error: 'Session not found'
            });
        }

        res.json({
            success: true,
            data: session,
            message: 'Session ended successfully'
        });
    } catch (error) {
        console.error('End session error:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Auto-close session
router.post('/sessions/:id/auto-close', async (req, res) => {
    try {
        const { id } = req.params;

        const session = await req.attendanceEngine.autoCloseSession(id);
        
        if (!session) {
            return res.status(404).json({
                success: false,
                error: 'Session not found'
            });
        }

        res.json({
            success: true,
            data: session,
            message: 'Session auto-closed successfully'
        });
    } catch (error) {
        console.error('Auto-close session error:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Record attendance
router.post('/records', async (req, res) => {
    try {
        const {
            session_id,
            student_id,
            status,
            check_in_time,
            check_out_time,
            notes,
            location_data
        } = req.body;

        // Validate required fields
        if (!session_id || !student_id || !status) {
            return res.status(400).json({
                error: 'Session ID, student ID, and status are required'
            });
        }

        const attendanceRecord = await req.attendanceEngine.recordAttendance({
            session_id,
            student_id,
            status,
            check_in_time: check_in_time ? new Date(check_in_time) : null,
            check_out_time: check_out_time ? new Date(check_out_time) : null,
            notes,
            marked_by: req.user.id,
            location_data
        });
        
        res.status(201).json({
            success: true,
            data: attendanceRecord,
            message: 'Attendance recorded successfully'
        });
    } catch (error) {
        console.error('Record attendance error:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Bulk record attendance
router.post('/sessions/:id/bulk-record', async (req, res) => {
    try {
        const { id } = req.params;
        const { attendance_data } = req.body;

        if (!attendance_data || !Array.isArray(attendance_data) || attendance_data.length === 0) {
            return res.status(400).json({
                error: 'Attendance data array is required'
            });
        }

        const result = await req.attendanceEngine.bulkRecordAttendance(id, attendance_data, req.user.id);
        
        res.json({
            success: true,
            data: result.results,
            summary: result.summary,
            message: `Bulk attendance recorded: ${result.summary.successful} successful, ${result.summary.failed} failed`
        });
    } catch (error) {
        console.error('Bulk record attendance error:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Get session attendance records
router.get('/sessions/:id/records', async (req, res) => {
    try {
        const { id } = req.params;
        const filters = {
            status: req.query.status,
            student_id: req.query.student_id,
            late_entry: req.query.late_entry,
            sort_by: req.query.sort_by || 'created_at',
            sort_order: req.query.sort_order || 'DESC'
        };

        // Remove undefined values
        Object.keys(filters).forEach(key => {
            if (filters[key] === undefined) {
                delete filters[key];
            }
        });

        const attendanceRecords = await req.attendanceEngine.getSessionAttendance(id, filters);
        
        res.json({
            success: true,
            data: attendanceRecords,
            count: attendanceRecords.length
        });
    } catch (error) {
        console.error('Get session attendance error:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Get student attendance history
router.get('/student/:id/history', async (req, res) => {
    try {
        const { id } = req.params;
        const filters = {
            course_id: req.query.course_id,
            class_id: req.query.class_id,
            subject_id: req.query.subject_id,
            status: req.query.status,
            date_range: req.query.start_date || req.query.end_date ? {
                start: req.query.start_date,
                end: req.query.end_date
            } : undefined,
            sort_by: req.query.sort_by || 'scheduled_start_time',
            sort_order: req.query.sort_order || 'DESC',
            limit: req.query.limit ? parseInt(req.query.limit) : undefined,
            offset: req.query.offset ? parseInt(req.query.offset) : 0
        };

        // Remove undefined values
        Object.keys(filters).forEach(key => {
            if (filters[key] === undefined) {
                delete filters[key];
            }
        });

        const attendanceHistory = await req.attendanceEngine.getStudentAttendance(id, filters);
        
        res.json({
            success: true,
            data: attendanceHistory,
            pagination: {
                total: attendanceHistory.length,
                limit: filters.limit,
                offset: filters.offset
            }
        });
    } catch (error) {
        console.error('Get student attendance error:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Get student attendance statistics
router.get('/student/:id/statistics', async (req, res) => {
    try {
        const { id } = req.params;
        const filters = {
            course_id: req.query.course_id,
            class_id: req.query.class_id,
            subject_id: req.query.subject_id,
            date_range: req.query.start_date || req.query.end_date ? {
                start: req.query.start_date,
                end: req.query.end_date
            } : undefined
        };

        // Remove undefined values
        Object.keys(filters).forEach(key => {
            if (filters[key] === undefined) {
                delete filters[key];
            }
        });

        const statistics = await req.attendanceEngine.getAttendanceStatistics(id, filters);
        
        res.json({
            success: true,
            data: statistics,
            student_id: id
        });
    } catch (error) {
        console.error('Get attendance statistics error:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Get class attendance overview
router.get('/class/:id/overview', async (req, res) => {
    try {
        const { id } = req.params;
        const filters = {
            start_date: req.query.start_date,
            end_date: req.query.end_date,
            course_id: req.query.course_id,
            subject_id: req.query.subject_id
        };

        // Remove undefined values
        Object.keys(filters).forEach(key => {
            if (filters[key] === undefined) {
                delete filters[key];
            }
        });

        const classAttendance = await req.attendanceEngine.getClassAttendance(id, filters);
        
        res.json({
            success: true,
            data: classAttendance,
            class_id: id
        });
    } catch (error) {
        console.error('Get class attendance error:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Export attendance
router.get('/export', async (req, res) => {
    try {
        const filters = {
            session_id: req.query.session_id,
            class_id: req.query.class_id,
            student_id: req.query.student_id,
            start_date: req.query.start_date,
            end_date: req.query.end_date
        };

        // Remove undefined values
        Object.keys(filters).forEach(key => {
            if (filters[key] === undefined) {
                delete filters[key];
            }
        });

        const workbook = await req.attendanceEngine.exportAttendance(filters);
        
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', 'attachment; filename=attendance_records.xlsx');
        
        await workbook.xlsx.write(res);
        res.end();
    } catch (error) {
        console.error('Export attendance error:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Get attendance dashboard
router.get('/dashboard', async (req, res) => {
    try {
        const filters = {
            class_id: req.query.class_id,
            course_id: req.query.course_id,
            subject_id: req.query.subject_id,
            date: req.query.date
        };

        // Remove undefined values
        Object.keys(filters).forEach(key => {
            if (filters[key] === undefined) {
                delete filters[key];
            }
        });

        const dashboardData = await req.attendanceEngine.getAttendanceDashboard(filters);
        
        res.json({
            success: true,
            data: dashboardData,
            count: dashboardData.length
        });
    } catch (error) {
        console.error('Get attendance dashboard error:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Update attendance record
router.put('/records/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const updates = req.body;

        // Get existing record first
        const getQuery = 'SELECT * FROM attendance_records WHERE id = $1';
        const existingResult = await req.attendanceEngine.pool.query(getQuery, [id]);
        
        if (existingResult.rows.length === 0) {
            return res.status(404).json({
                success: false,
                error: 'Attendance record not found'
            });
        }

        const existing = existingResult.rows[0];
        
        // Update with new values
        const updateQuery = `
            UPDATE attendance_records 
            SET status = $1, check_in_time = $2, check_out_time = $3, 
                notes = $4, marked_by = $5, updated_at = NOW()
            WHERE id = $6
            RETURNING *
        `;

        const values = [
            updates.status || existing.status,
            updates.check_in_time ? new Date(updates.check_in_time) : existing.check_in_time,
            updates.check_out_time ? new Date(updates.check_out_time) : existing.check_out_time,
            updates.notes || existing.notes,
            req.user.id,
            id
        ];

        const result = await req.attendanceEngine.pool.query(updateQuery, values);
        
        res.json({
            success: true,
            data: result.rows[0],
            message: 'Attendance record updated successfully'
        });
    } catch (error) {
        console.error('Update attendance record error:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Delete attendance record
router.delete('/records/:id', async (req, res) => {
    try {
        const { id } = req.params;

        const query = 'DELETE FROM attendance_records WHERE id = $1 RETURNING *';
        const result = await req.attendanceEngine.pool.query(query, [id]);

        if (result.rows.length === 0) {
            return res.status(404).json({
                success: false,
                error: 'Attendance record not found'
            });
        }

        res.json({
            success: true,
            message: 'Attendance record deleted successfully'
        });
    } catch (error) {
        console.error('Delete attendance record error:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

module.exports = router;