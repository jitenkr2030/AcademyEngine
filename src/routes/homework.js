const express = require('express');
const multer = require('multer');
const path = require('path');
const router = express.Router();

// Configure multer for file uploads
const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        cb(null, 'uploads/homework/');
    },
    filename: (req, file, cb) => {
        const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
        cb(null, file.fieldname + '-' + uniqueSuffix + path.extname(file.originalname));
    }
});

const upload = multer({
    storage: storage,
    limits: {
        fileSize: 50 * 1024 * 1024, // 50MB limit
    },
    fileFilter: (req, file, cb) => {
        // Allow common document and media file types
        const allowedTypes = [
            'application/pdf',
            'application/msword',
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            'application/vnd.ms-excel',
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'application/vnd.ms-powerpoint',
            'application/vnd.openxmlformats-officedocument.presentationml.presentation',
            'text/plain',
            'image/jpeg',
            'image/png',
            'image/gif',
            'video/mp4',
            'video/mov',
            'video/avi'
        ];
        
        if (allowedTypes.includes(file.mimetype)) {
            cb(null, true);
        } else {
            cb(new Error('Invalid file type. Only documents, images, and videos are allowed.'));
        }
    }
});

// Apply middleware to all routes
router.use((req, res, next) => {
    req.homeworkEngine = req.app.get('homeworkEngine');
    next();
});

// Create new homework assignment
router.post('/assignments', async (req, res) => {
    try {
        const assignmentData = {
            ...req.body,
            created_by: req.user.id
        };

        // Validate required fields
        const requiredFields = ['title', 'subject_id', 'due_date', 'max_points'];
        const missingFields = requiredFields.filter(field => !assignmentData[field]);
        
        if (missingFields.length > 0) {
            return res.status(400).json({
                error: 'Missing required fields',
                fields: missingFields
            });
        }

        const assignment = await req.homeworkEngine.createAssignment(assignmentData);
        
        res.status(201).json({
            success: true,
            data: assignment,
            message: 'Homework assignment created successfully'
        });
    } catch (error) {
        console.error('Create assignment error:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Get assignment by ID
router.get('/assignments/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const assignment = await req.homeworkEngine.getAssignment(id);

        if (!assignment) {
            return res.status(404).json({
                success: false,
                error: 'Assignment not found'
            });
        }

        res.json({
            success: true,
            data: assignment
        });
    } catch (error) {
        console.error('Get assignment error:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Update assignment
router.put('/assignments/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const updates = req.body;

        const assignment = await req.homeworkEngine.updateAssignment(id, updates);
        
        if (!assignment) {
            return res.status(404).json({
                success: false,
                error: 'Assignment not found'
            });
        }

        res.json({
            success: true,
            data: assignment,
            message: 'Assignment updated successfully'
        });
    } catch (error) {
        console.error('Update assignment error:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Delete assignment
router.delete('/assignments/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const assignment = await req.homeworkEngine.deleteAssignment(id);

        if (!assignment) {
            return res.status(404).json({
                success: false,
                error: 'Assignment not found'
            });
        }

        res.json({
            success: true,
            message: 'Assignment deleted successfully'
        });
    } catch (error) {
        console.error('Delete assignment error:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// List assignments with filters
router.get('/assignments', async (req, res) => {
    try {
        const filters = {
            subject_id: req.query.subject_id,
            course_id: req.query.course_id,
            class_id: req.query.class_id,
            created_by: req.query.created_by,
            is_published: req.query.is_published === 'true' ? true : req.query.is_published === 'false' ? false : undefined,
            status: req.query.status,
            sort_by: req.query.sort_by || 'created_at',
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

        const assignments = await req.homeworkEngine.listAssignments(filters);
        
        res.json({
            success: true,
            data: assignments,
            pagination: {
                total: assignments.length,
                limit: filters.limit,
                offset: filters.offset
            }
        });
    } catch (error) {
        console.error('List assignments error:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Submit homework
router.post('/submissions', upload.array('attachments', 10), async (req, res) => {
    try {
        const { assignment_id, content, submission_type } = req.body;
        const student_id = req.user.id;

        // Validate required fields
        if (!assignment_id) {
            return res.status(400).json({
                error: 'Assignment ID is required'
            });
        }

        // Process uploaded files
        const attachments = req.files ? req.files.map(file => ({
            filename: file.originalname,
            filepath: file.path,
            mimetype: file.mimetype,
            size: file.size
        })) : [];

        const submissionData = {
            assignment_id,
            student_id,
            content: content || '',
            attachments,
            submission_type: submission_type || 'file',
            attempted_at: new Date()
        };

        const submission = await req.homeworkEngine.submitHomework(submissionData);
        
        res.status(201).json({
            success: true,
            data: submission,
            message: 'Homework submitted successfully'
        });
    } catch (error) {
        console.error('Submit homework error:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Update submission
router.put('/submissions/:id', upload.array('attachments', 10), async (req, res) => {
    try {
        const { id } = req.params;
        const updates = { ...req.body };

        // Process uploaded files if any
        if (req.files && req.files.length > 0) {
            const newAttachments = req.files.map(file => ({
                filename: file.originalname,
                filepath: file.path,
                mimetype: file.mimetype,
                size: file.size
            }));
            
            updates.attachments = newAttachments;
        }

        const submission = await req.homeworkEngine.updateSubmission(id, updates);
        
        if (!submission) {
            return res.status(404).json({
                success: false,
                error: 'Submission not found'
            });
        }

        res.json({
            success: true,
            data: submission,
            message: 'Submission updated successfully'
        });
    } catch (error) {
        console.error('Update submission error:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Grade submission
router.post('/submissions/:id/grade', async (req, res) => {
    try {
        const { id } = req.params;
        const { grade, feedback, rubric_scores } = req.body;

        if (grade === undefined || grade === null) {
            return res.status(400).json({
                error: 'Grade is required'
            });
        }

        const gradeData = {
            grade,
            feedback: feedback || '',
            graded_by: req.user.id,
            auto_graded: false,
            rubric_scores: rubric_scores || {}
        };

        const submission = await req.homeworkEngine.gradeSubmission(id, gradeData);
        
        if (!submission) {
            return res.status(404).json({
                success: false,
                error: 'Submission not found'
            });
        }

        res.json({
            success: true,
            data: submission,
            message: 'Submission graded successfully'
        });
    } catch (error) {
        console.error('Grade submission error:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Get submissions for an assignment
router.get('/assignments/:id/submissions', async (req, res) => {
    try {
        const { id } = req.params;
        const filters = {
            student_id: req.query.student_id,
            is_late_submission: req.query.is_late_submission === 'true' ? true : req.query.is_late_submission === 'false' ? false : undefined,
            grade_range: req.query.min_grade || req.query.max_grade ? {
                min: req.query.min_grade ? parseFloat(req.query.min_grade) : undefined,
                max: req.query.max_grade ? parseFloat(req.query.max_grade) : undefined
            } : undefined,
            sort_by: req.query.sort_by || 'created_at',
            sort_order: req.query.sort_order || 'DESC'
        };

        // Remove undefined values
        Object.keys(filters).forEach(key => {
            if (filters[key] === undefined) {
                delete filters[key];
            }
        });

        const submissions = await req.homeworkEngine.getSubmissions(id, filters);
        
        res.json({
            success: true,
            data: submissions,
            count: submissions.length
        });
    } catch (error) {
        console.error('Get submissions error:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Get student's submissions
router.get('/student/submissions', async (req, res) => {
    try {
        const studentId = req.user.id;
        const filters = {
            subject_id: req.query.subject_id,
            course_id: req.query.course_id,
            status: req.query.status,
            sort_by: req.query.sort_by || 'created_at',
            sort_order: req.query.sort_order || 'DESC'
        };

        // Remove undefined values
        Object.keys(filters).forEach(key => {
            if (filters[key] === undefined) {
                delete filters[key];
            }
        });

        const submissions = await req.homeworkEngine.getStudentSubmissions(studentId, filters);
        
        res.json({
            success: true,
            data: submissions,
            count: submissions.length
        });
    } catch (error) {
        console.error('Get student submissions error:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Bulk import assignments
router.post('/assignments/bulk-import', upload.single('file'), async (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({
                error: 'Excel file is required'
            });
        }

        const created_by = req.user.id;
        const results = await req.homeworkEngine.bulkImportAssignments(req.file.path, created_by);
        
        const successCount = results.filter(r => r.success).length;
        const errorCount = results.filter(r => !r.success).length;

        res.json({
            success: true,
            data: results,
            summary: {
                total: results.length,
                successful: successCount,
                failed: errorCount
            },
            message: `Bulk import completed: ${successCount} successful, ${errorCount} failed`
        });
    } catch (error) {
        console.error('Bulk import error:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Export assignments
router.get('/assignments/export', async (req, res) => {
    try {
        const filters = {
            subject_id: req.query.subject_id,
            course_id: req.query.course_id,
            class_id: req.query.class_id,
            created_by: req.query.created_by,
            is_published: req.query.is_published === 'true' ? true : req.query.is_published === 'false' ? false : undefined,
            status: req.query.status
        };

        // Remove undefined values
        Object.keys(filters).forEach(key => {
            if (filters[key] === undefined) {
                delete filters[key];
            }
        });

        const workbook = await req.homeworkEngine.exportAssignments(filters);
        
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', 'attachment; filename=homework_assignments.xlsx');
        
        await workbook.xlsx.write(res);
        res.end();
    } catch (error) {
        console.error('Export assignments error:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Get assignment analytics
router.get('/assignments/:id/analytics', async (req, res) => {
    try {
        const { id } = req.params;
        const analytics = await req.homeworkEngine.getAssignmentAnalytics(id);
        
        res.json({
            success: true,
            data: analytics
        });
    } catch (error) {
        console.error('Get assignment analytics error:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Get homework dashboard
router.get('/dashboard', async (req, res) => {
    try {
        const filters = {
            user_id: req.user.id,
            role: req.user.role,
            subject_id: req.query.subject_id,
            course_id: req.query.course_id
        };

        // Remove undefined values
        Object.keys(filters).forEach(key => {
            if (filters[key] === undefined) {
                delete filters[key];
            }
        });

        const dashboardData = await req.homeworkEngine.getHomeworkDashboard(filters);
        
        res.json({
            success: true,
            data: dashboardData,
            count: dashboardData.length
        });
    } catch (error) {
        console.error('Get homework dashboard error:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Error handling middleware
router.use((error, req, res, next) => {
    if (error instanceof multer.MulterError) {
        if (error.code === 'LIMIT_FILE_SIZE') {
            return res.status(400).json({
                success: false,
                error: 'File size too large. Maximum size is 50MB.'
            });
        }
    }
    
    if (error.message.includes('Invalid file type')) {
        return res.status(400).json({
            success: false,
            error: error.message
        });
    }
    
    next(error);
});

module.exports = router;