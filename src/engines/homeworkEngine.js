const { Pool } = require('pg');
const { v4: uuidv4 } = require('uuid');
const ExcelJS = require('exceljs');

class HomeworkEngine {
    constructor() {
        this.pool = null;
        this.initialized = false;
    }

    async initialize() {
        try {
            // Database connection will be handled by the main server
            this.initialized = true;
            console.log('Homework Engine initialized successfully');
        } catch (error) {
            console.error('Homework Engine initialization error:', error);
            throw error;
        }
    }

    // Set database pool
    setDatabasePool(pool) {
        this.pool = pool;
    }

    // Create a new homework assignment
    async createAssignment(data) {
        const {
            title,
            description,
            subject_id,
            course_id,
            class_id,
            created_by,
            due_date,
            max_points,
            submission_type,
            attachments,
            instructions,
            allow_late_submission,
            late_penalty_percentage,
            auto_grading_enabled,
            grading_rubric,
            is_published
        } = data;

        const query = `
            INSERT INTO homework_assignments (
                id, title, description, subject_id, course_id, class_id, 
                created_by, due_date, max_points, submission_type, 
                attachments, instructions, allow_late_submission, 
                late_penalty_percentage, auto_grading_enabled, grading_rubric, 
                is_published, created_at, updated_at
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, NOW(), NOW())
            RETURNING *
        `;

        const values = [
            uuidv4(), title, description, subject_id, course_id, class_id,
            created_by, due_date, max_points, submission_type,
            JSON.stringify(attachments || []), instructions,
            allow_late_submission, late_penalty_percentage,
            auto_grading_enabled, JSON.stringify(grading_rubric || {}),
            is_published || false
        ];

        try {
            const result = await this.pool.query(query, values);
            return result.rows[0];
        } catch (error) {
            console.error('Create assignment error:', error);
            throw error;
        }
    }

    // Get assignment by ID
    async getAssignment(assignmentId) {
        const query = `
            SELECT ha.*, 
                   s.name as subject_name,
                   c.title as course_title,
                   cl.name as class_name,
                   u.first_name || ' ' || u.last_name as created_by_name
            FROM homework_assignments ha
            LEFT JOIN subjects s ON ha.subject_id = s.id
            LEFT JOIN courses c ON ha.course_id = c.id
            LEFT JOIN classes cl ON ha.class_id = cl.id
            LEFT JOIN users u ON ha.created_by = u.id
            WHERE ha.id = $1
        `;

        try {
            const result = await this.pool.query(query, [assignmentId]);
            return result.rows[0];
        } catch (error) {
            console.error('Get assignment error:', error);
            throw error;
        }
    }

    // Update assignment
    async updateAssignment(assignmentId, updates) {
        const allowedFields = [
            'title', 'description', 'due_date', 'max_points', 'submission_type',
            'attachments', 'instructions', 'allow_late_submission',
            'late_penalty_percentage', 'auto_grading_enabled', 'grading_rubric',
            'is_published'
        ];

        const updateFields = [];
        const values = [];
        let paramCount = 1;

        Object.keys(updates).forEach(key => {
            if (allowedFields.includes(key)) {
                updateFields.push(`${key} = $${paramCount}`);
                if (key === 'attachments' || key === 'grading_rubric') {
                    values.push(JSON.stringify(updates[key]));
                } else {
                    values.push(updates[key]);
                }
                paramCount++;
            }
        });

        if (updateFields.length === 0) {
            throw new Error('No valid fields to update');
        }

        updateFields.push(`updated_at = NOW()`);
        values.push(assignmentId);

        const query = `
            UPDATE homework_assignments 
            SET ${updateFields.join(', ')}
            WHERE id = $${paramCount}
            RETURNING *
        `;

        try {
            const result = await this.pool.query(query, values);
            return result.rows[0];
        } catch (error) {
            console.error('Update assignment error:', error);
            throw error;
        }
    }

    // Delete assignment
    async deleteAssignment(assignmentId) {
        const query = 'DELETE FROM homework_assignments WHERE id = $1 RETURNING *';

        try {
            const result = await this.pool.query(query, [assignmentId]);
            return result.rows[0];
        } catch (error) {
            console.error('Delete assignment error:', error);
            throw error;
        }
    }

    // List assignments with filtering
    async listAssignments(filters = {}) {
        let query = `
            SELECT ha.*, 
                   s.name as subject_name,
                   c.title as course_title,
                   cl.name as class_name,
                   u.first_name || ' ' || u.last_name as created_by_name,
                   COUNT(hs.id) as submission_count
            FROM homework_assignments ha
            LEFT JOIN subjects s ON ha.subject_id = s.id
            LEFT JOIN courses c ON ha.course_id = c.id
            LEFT JOIN classes cl ON ha.class_id = cl.id
            LEFT JOIN users u ON ha.created_by = u.id
            LEFT JOIN homework_submissions hs ON ha.id = hs.assignment_id
        `;

        const conditions = [];
        const values = [];
        let paramCount = 1;

        // Apply filters
        if (filters.subject_id) {
            conditions.push(`ha.subject_id = $${paramCount}`);
            values.push(filters.subject_id);
            paramCount++;
        }

        if (filters.course_id) {
            conditions.push(`ha.course_id = $${paramCount}`);
            values.push(filters.course_id);
            paramCount++;
        }

        if (filters.class_id) {
            conditions.push(`ha.class_id = $${paramCount}`);
            values.push(filters.class_id);
            paramCount++;
        }

        if (filters.created_by) {
            conditions.push(`ha.created_by = $${paramCount}`);
            values.push(filters.created_by);
            paramCount++;
        }

        if (filters.is_published !== undefined) {
            conditions.push(`ha.is_published = $${paramCount}`);
            values.push(filters.is_published);
            paramCount++;
        }

        if (filters.status) {
            const now = new Date();
            switch (filters.status) {
                case 'active':
                    conditions.push(`ha.due_date > $${paramCount} AND ha.is_published = true`);
                    values.push(now);
                    paramCount++;
                    break;
                case 'expired':
                    conditions.push(`ha.due_date <= $${paramCount}`);
                    values.push(now);
                    paramCount++;
                    break;
                case 'draft':
                    conditions.push(`ha.is_published = false`);
                    break;
            }
        }

        if (conditions.length > 0) {
            query += ' WHERE ' + conditions.join(' AND ');
        }

        query += ' GROUP BY ha.id, s.name, c.title, cl.name, u.first_name, u.last_name';

        // Sorting
        const sortBy = filters.sort_by || 'created_at';
        const sortOrder = filters.sort_order || 'DESC';
        query += ` ORDER BY ha.${sortBy} ${sortOrder}`;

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
            console.error('List assignments error:', error);
            throw error;
        }
    }

    // Submit homework
    async submitHomework(data) {
        const {
            assignment_id,
            student_id,
            content,
            attachments,
            submission_type,
            attempted_at
        } = data;

        // Check if submission already exists
        const existingQuery = 'SELECT id FROM homework_submissions WHERE assignment_id = $1 AND student_id = $2';
        const existingResult = await this.pool.query(existingQuery, [assignment_id, student_id]);

        if (existingResult.rows.length > 0) {
            // Update existing submission
            return this.updateSubmission(existingResult.rows[0].id, {
                content,
                attachments,
                submission_type,
                attempted_at: attempted_at || new Date(),
                is_resubmission: true
            });
        }

        // Create new submission
        const query = `
            INSERT INTO homework_submissions (
                id, assignment_id, student_id, content, attachments,
                submission_type, attempted_at, is_late_submission,
                created_at, updated_at
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW(), NOW())
            RETURNING *
        `;

        // Check if late submission
        const assignmentQuery = 'SELECT due_date, allow_late_submission FROM homework_assignments WHERE id = $1';
        const assignmentResult = await this.pool.query(assignmentQuery, [assignment_id]);
        const assignment = assignmentResult.rows[0];
        
        const attemptedAt = attempted_at || new Date();
        const isLateSubmission = attemptedAt > assignment.due_date;

        const values = [
            uuidv4(), assignment_id, student_id, content,
            JSON.stringify(attachments || []), submission_type,
            attemptedAt, isLateSubmission
        ];

        try {
            const result = await this.pool.query(query, values);
            return result.rows[0];
        } catch (error) {
            console.error('Submit homework error:', error);
            throw error;
        }
    }

    // Update submission
    async updateSubmission(submissionId, updates) {
        const allowedFields = [
            'content', 'attachments', 'submission_type', 'attempted_at',
            'is_resubmission', 'grade', 'feedback', 'graded_by', 'graded_at'
        ];

        const updateFields = [];
        const values = [];
        let paramCount = 1;

        Object.keys(updates).forEach(key => {
            if (allowedFields.includes(key)) {
                updateFields.push(`${key} = $${paramCount}`);
                if (key === 'attachments') {
                    values.push(JSON.stringify(updates[key]));
                } else {
                    values.push(updates[key]);
                }
                paramCount++;
            }
        });

        if (updateFields.length === 0) {
            throw new Error('No valid fields to update');
        }

        updateFields.push(`updated_at = NOW()`);
        values.push(submissionId);

        const query = `
            UPDATE homework_submissions 
            SET ${updateFields.join(', ')}
            WHERE id = $${paramCount}
            RETURNING *
        `;

        try {
            const result = await this.pool.query(query, values);
            return result.rows[0];
        } catch (error) {
            console.error('Update submission error:', error);
            throw error;
        }
    }

    // Grade submission
    async gradeSubmission(submissionId, gradeData) {
        const {
            grade,
            feedback,
            graded_by,
            auto_graded = false,
            rubric_scores
        } = gradeData;

        const query = `
            UPDATE homework_submissions 
            SET grade = $1, feedback = $2, graded_by = $3, 
                auto_graded = $4, rubric_scores = $5, graded_at = NOW(),
                updated_at = NOW()
            WHERE id = $6
            RETURNING *
        `;

        const values = [
            grade, feedback, graded_by, auto_graded,
            JSON.stringify(rubric_scores || {}), submissionId
        ];

        try {
            const result = await this.pool.query(query, values);
            return result.rows[0];
        } catch (error) {
            console.error('Grade submission error:', error);
            throw error;
        }
    }

    // Get submissions for an assignment
    async getSubmissions(assignmentId, filters = {}) {
        let query = `
            SELECT hs.*, 
                   u.first_name || ' ' || u.last_name as student_name,
                   u.email as student_email,
                   g.name as grade_name
            FROM homework_submissions hs
            LEFT JOIN users u ON hs.student_id = u.id
            LEFT JOIN grades g ON u.grade_id = g.id
            WHERE hs.assignment_id = $1
        `;

        const values = [assignmentId];
        let paramCount = 2;

        // Apply filters
        if (filters.student_id) {
            query += ` AND hs.student_id = $${paramCount}`;
            values.push(filters.student_id);
            paramCount++;
        }

        if (filters.is_late_submission !== undefined) {
            query += ` AND hs.is_late_submission = $${paramCount}`;
            values.push(filters.is_late_submission);
            paramCount++;
        }

        if (filters.grade_range) {
            const { min, max } = filters.grade_range;
            if (min !== undefined) {
                query += ` AND hs.grade >= $${paramCount}`;
                values.push(min);
                paramCount++;
            }
            if (max !== undefined) {
                query += ` AND hs.grade <= $${paramCount}`;
                values.push(max);
                paramCount++;
            }
        }

        // Sorting
        const sortBy = filters.sort_by || 'created_at';
        const sortOrder = filters.sort_order || 'DESC';
        query += ` ORDER BY hs.${sortBy} ${sortOrder}`;

        try {
            const result = await this.pool.query(query, values);
            return result.rows;
        } catch (error) {
            console.error('Get submissions error:', error);
            throw error;
        }
    }

    // Get student's submissions
    async getStudentSubmissions(studentId, filters = {}) {
        let query = `
            SELECT hs.*, 
                   ha.title as assignment_title,
                   ha.max_points,
                   s.name as subject_name,
                   c.title as course_title
            FROM homework_submissions hs
            LEFT JOIN homework_assignments ha ON hs.assignment_id = ha.id
            LEFT JOIN subjects s ON ha.subject_id = s.id
            LEFT JOIN courses c ON ha.course_id = c.id
            WHERE hs.student_id = $1
        `;

        const values = [studentId];
        let paramCount = 2;

        // Apply filters
        if (filters.subject_id) {
            query += ` AND ha.subject_id = $${paramCount}`;
            values.push(filters.subject_id);
            paramCount++;
        }

        if (filters.course_id) {
            query += ` AND ha.course_id = $${paramCount}`;
            values.push(filters.course_id);
            paramCount++;
        }

        if (filters.status) {
            switch (filters.status) {
                case 'submitted':
                    query += ` AND hs.created_at IS NOT NULL`;
                    break;
                case 'graded':
                    query += ` AND hs.grade IS NOT NULL`;
                    break;
                case 'pending':
                    query += ` AND hs.grade IS NULL AND hs.created_at IS NOT NULL`;
                    break;
                case 'overdue':
                    query += ` AND hs.created_at IS NULL AND ha.due_date < NOW()`;
                    break;
            }
        }

        // Sorting
        const sortBy = filters.sort_by || 'created_at';
        const sortOrder = filters.sort_order || 'DESC';
        query += ` ORDER BY ha.${sortBy} ${sortOrder}`;

        try {
            const result = await this.pool.query(query, values);
            return result.rows;
        } catch (error) {
            console.error('Get student submissions error:', error);
            throw error;
        }
    }

    // Bulk import assignments from Excel
    async bulkImportAssignments(filePath, created_by) {
        const workbook = new ExcelJS.Workbook();
        await workbook.xlsx.readFile(filePath);

        const worksheet = workbook.getWorksheet(1);
        const assignments = [];

        worksheet.eachRow((row, rowNumber) => {
            if (rowNumber === 1) return; // Skip header row

            const [
                title, description, subject_name, course_name, class_name,
                due_date, max_points, submission_type, instructions
            ] = row.values;

            if (title) {
                assignments.push({
                    title: title.toString(),
                    description: description ? description.toString() : '',
                    subject_name: subject_name ? subject_name.toString() : '',
                    course_name: course_name ? course_name.toString() : '',
                    class_name: class_name ? class_name.toString() : '',
                    due_date: due_date ? new Date(due_date) : null,
                    max_points: max_points ? parseInt(max_points) : 100,
                    submission_type: submission_type ? submission_type.toString() : 'text',
                    instructions: instructions ? instructions.toString() : '',
                    created_by
                });
            }
        });

        const results = [];
        for (const assignmentData of assignments) {
            try {
                // Find subject, course, class IDs
                let subject_id = null, course_id = null, class_id = null;

                if (assignmentData.subject_name) {
                    const subjectQuery = 'SELECT id FROM subjects WHERE name ILIKE $1 LIMIT 1';
                    const subjectResult = await this.pool.query(subjectQuery, [assignmentData.subject_name]);
                    if (subjectResult.rows.length > 0) {
                        subject_id = subjectResult.rows[0].id;
                    }
                }

                if (assignmentData.course_name) {
                    const courseQuery = 'SELECT id FROM courses WHERE title ILIKE $1 LIMIT 1';
                    const courseResult = await this.pool.query(courseQuery, [assignmentData.course_name]);
                    if (courseResult.rows.length > 0) {
                        course_id = courseResult.rows[0].id;
                    }
                }

                if (assignmentData.class_name) {
                    const classQuery = 'SELECT id FROM classes WHERE name ILIKE $1 LIMIT 1';
                    const classResult = await this.pool.query(classQuery, [assignmentData.class_name]);
                    if (classResult.rows.length > 0) {
                        class_id = classResult.rows[0].id;
                    }
                }

                const assignment = await this.createAssignment({
                    title: assignmentData.title,
                    description: assignmentData.description,
                    subject_id,
                    course_id,
                    class_id,
                    created_by: assignmentData.created_by,
                    due_date: assignmentData.due_date,
                    max_points: assignmentData.max_points,
                    submission_type: assignmentData.submission_type,
                    instructions: assignmentData.instructions,
                    is_published: false
                });

                results.push({ success: true, assignment, title: assignmentData.title });
            } catch (error) {
                results.push({ 
                    success: false, 
                    error: error.message, 
                    title: assignmentData.title 
                });
            }
        }

        return results;
    }

    // Export assignments to Excel
    async exportAssignments(filters = {}) {
        const assignments = await this.listAssignments(filters);

        const workbook = new ExcelJS.Workbook();
        const worksheet = workbook.addWorksheet('Homework Assignments');

        // Add headers
        worksheet.columns = [
            { header: 'Title', key: 'title', width: 30 },
            { header: 'Description', key: 'description', width: 40 },
            { header: 'Subject', key: 'subject_name', width: 20 },
            { header: 'Course', key: 'course_title', width: 20 },
            { header: 'Class', key: 'class_name', width: 15 },
            { header: 'Due Date', key: 'due_date', width: 20 },
            { header: 'Max Points', key: 'max_points', width: 15 },
            { header: 'Submission Type', key: 'submission_type', width: 20 },
            { header: 'Created By', key: 'created_by_name', width: 25 },
            { header: 'Published', key: 'is_published', width: 12 },
            { header: 'Submission Count', key: 'submission_count', width: 18 }
        ];

        // Add data
        assignments.forEach(assignment => {
            worksheet.addRow({
                title: assignment.title,
                description: assignment.description,
                subject_name: assignment.subject_name || 'N/A',
                course_title: assignment.course_title || 'N/A',
                class_name: assignment.class_name || 'N/A',
                due_date: assignment.due_date ? new Date(assignment.due_date).toLocaleDateString() : 'N/A',
                max_points: assignment.max_points,
                submission_type: assignment.submission_type,
                created_by_name: assignment.created_by_name || 'N/A',
                is_published: assignment.is_published ? 'Yes' : 'No',
                submission_count: assignment.submission_count || 0
            });
        });

        return workbook;
    }

    // Get assignment analytics
    async getAssignmentAnalytics(assignmentId) {
        const query = `
            SELECT 
                COUNT(*) as total_submissions,
                COUNT(CASE WHEN hs.grade IS NOT NULL THEN 1 END) as graded_submissions,
                COUNT(CASE WHEN hs.is_late_submission THEN 1 END) as late_submissions,
                AVG(hs.grade) as average_grade,
                MAX(hs.grade) as highest_grade,
                MIN(hs.grade) as lowest_grade,
                COUNT(CASE WHEN hs.grade >= ha.max_points * 0.9 THEN 1 END) as excellent_submissions,
                COUNT(CASE WHEN hs.grade >= ha.max_points * 0.7 AND hs.grade < ha.max_points * 0.9 THEN 1 END) as good_submissions,
                COUNT(CASE WHEN hs.grade >= ha.max_points * 0.5 AND hs.grade < ha.max_points * 0.7 THEN 1 END) as average_submissions,
                COUNT(CASE WHEN hs.grade < ha.max_points * 0.5 THEN 1 END) as poor_submissions
            FROM homework_assignments ha
            LEFT JOIN homework_submissions hs ON ha.id = hs.assignment_id
            WHERE ha.id = $1
            GROUP BY ha.id, ha.max_points
        `;

        try {
            const result = await this.pool.query(query, [assignmentId]);
            return result.rows[0] || {};
        } catch (error) {
            console.error('Get assignment analytics error:', error);
            throw error;
        }
    }

    // Get homework dashboard data
    async getHomeworkDashboard(filters = {}) {
        const { user_id, role, subject_id, course_id } = filters;

        let query = `
            SELECT 
                ha.id, ha.title, ha.description, ha.due_date, ha.max_points,
                ha.submission_type, ha.is_published,
                s.name as subject_name, c.title as course_title,
                COUNT(hs.id) as submission_count,
                CASE 
                    WHEN ha.due_date < NOW() THEN 'expired'
                    WHEN ha.due_date <= NOW() + INTERVAL '24 hours' THEN 'due_soon'
                    ELSE 'active'
                END as status
            FROM homework_assignments ha
            LEFT JOIN subjects s ON ha.subject_id = s.id
            LEFT JOIN courses c ON ha.course_id = c.id
            LEFT JOIN homework_submissions hs ON ha.id = hs.assignment_id
            WHERE 1=1
        `;

        const values = [];
        let paramCount = 1;

        // Apply filters
        if (subject_id) {
            query += ` AND ha.subject_id = $${paramCount}`;
            values.push(subject_id);
            paramCount++;
        }

        if (course_id) {
            query += ` AND ha.course_id = $${paramCount}`;
            values.push(course_id);
            paramCount++;
        }

        if (role === 'student' && user_id) {
            query += ` AND ha.is_published = true`;
        }

        query += ` GROUP BY ha.id, s.name, c.title ORDER BY ha.due_date ASC`;

        try {
            const result = await this.pool.query(query, values);
            return result.rows;
        } catch (error) {
            console.error('Get homework dashboard error:', error);
            throw error;
        }
    }
}

module.exports = HomeworkEngine;