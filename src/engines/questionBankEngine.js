const { Pool } = require('pg');
const multer = require('multer');
const XLSX = require('xlsx');
const csv = require('csv-parser');
const fs = require('fs');
const path = require('path');

// Initialize database connection
const pool = new Pool({
  connectionString: process.env.DATABASE_URL
});

// Configure multer for file uploads
const upload = multer({ dest: 'uploads/' });

class QuestionBankEngine {
  // Create a new question
  static async createQuestion(questionData) {
    const {
      title,
      content,
      questionType,
      options,
      correctAnswer,
      explanation,
      difficulty,
      subject,
      topic,
      tags,
      courseId,
      moduleId,
      lessonId,
      createdBy,
      marks,
      timeLimit
    } = questionData;

    const client = await pool.connect();
    
    try {
      await client.query('BEGIN');

      const query = `
        INSERT INTO questions (
          title, content, question_type, options, correct_answer, 
          explanation, difficulty, subject, topic, tags, course_id,
          module_id, lesson_id, created_by, marks, time_limit,
          created_at, updated_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, NOW(), NOW())
        RETURNING *;
      `;

      const values = [
        title, content, questionType, options, correctAnswer,
        explanation, difficulty, subject, topic, tags, courseId,
        moduleId, lessonId, createdBy, marks, timeLimit
      ];

      const result = await client.query(query, values);
      
      await client.query('COMMIT');
      return result.rows[0];
    } catch (error) {
      await client.query('ROLLBACK');
      throw new Error(`Failed to create question: ${error.message}`);
    } finally {
      client.release();
    }
  }

  // Get questions with filtering and pagination
  static async getQuestions(filters = {}, page = 1, limit = 20) {
    const offset = (page - 1) * limit;
    let query = `
      SELECT q.*, u.name as created_by_name, c.title as course_title
      FROM questions q
      LEFT JOIN users u ON q.created_by = u.id
      LEFT JOIN courses c ON q.course_id = c.id
      WHERE 1=1
    `;
    
    const values = [];
    let paramCount = 1;

    // Apply filters
    if (filters.subject) {
      query += ` AND q.subject ILIKE $${paramCount}`;
      values.push(`%${filters.subject}%`);
      paramCount++;
    }

    if (filters.topic) {
      query += ` AND q.topic ILIKE $${paramCount}`;
      values.push(`%${filters.topic}%`);
      paramCount++;
    }

    if (filters.difficulty) {
      query += ` AND q.difficulty = $${paramCount}`;
      values.push(filters.difficulty);
      paramCount++;
    }

    if (filters.questionType) {
      query += ` AND q.question_type = $${paramCount}`;
      values.push(filters.questionType);
      paramCount++;
    }

    if (filters.courseId) {
      query += ` AND q.course_id = $${paramCount}`;
      values.push(filters.courseId);
      paramCount++;
    }

    if (filters.search) {
      query += ` AND (q.title ILIKE $${paramCount} OR q.content ILIKE $${paramCount})`;
      values.push(`%${filters.search}%`);
      paramCount++;
    }

    // Add ordering and pagination
    query += ` ORDER BY q.created_at DESC LIMIT $${paramCount} OFFSET $${paramCount + 1}`;
    values.push(limit, offset);

    const result = await pool.query(query, values);
    
    // Get total count for pagination
    const countQuery = query.replace(/SELECT q\.\*.*?FROM questions q/, 'SELECT COUNT(*) FROM questions q')
                           .replace(/ORDER BY.*/, '');
    
    const countResult = await pool.query(countQuery, values.slice(0, -2)); // Remove limit and offset
    const total = parseInt(countResult.rows[0].count);

    return {
      questions: result.rows,
      pagination: {
        page,
        limit,
        total,
        pages: Math.ceil(total / limit)
      }
    };
  }

  // Update a question
  static async updateQuestion(questionId, updates) {
    const client = await pool.connect();
    
    try {
      await client.query('BEGIN');

      const allowedFields = [
        'title', 'content', 'question_type', 'options', 'correct_answer',
        'explanation', 'difficulty', 'subject', 'topic', 'tags', 'marks', 'time_limit'
      ];

      const setClause = [];
      const values = [];
      let paramCount = 1;

      Object.keys(updates).forEach(key => {
        if (allowedFields.includes(key)) {
          setClause.push(`${key} = $${paramCount}`);
          values.push(updates[key]);
          paramCount++;
        }
      });

      if (setClause.length === 0) {
        throw new Error('No valid fields to update');
      }

      setClause.push(`updated_at = NOW()`);
      values.push(questionId);

      const query = `
        UPDATE questions 
        SET ${setClause.join(', ')}
        WHERE id = $${paramCount}
        RETURNING *;
      `;

      const result = await client.query(query, values);
      
      if (result.rows.length === 0) {
        throw new Error('Question not found');
      }

      await client.query('COMMIT');
      return result.rows[0];
    } catch (error) {
      await client.query('ROLLBACK');
      throw new Error(`Failed to update question: ${error.message}`);
    } finally {
      client.release();
    }
  }

  // Delete a question
  static async deleteQuestion(questionId) {
    const client = await pool.connect();
    
    try {
      await client.query('BEGIN');

      // Check if question is used in any assessments
      const checkQuery = `
        SELECT COUNT(*) as usage_count
        FROM assessment_questions aq
        WHERE aq.question_id = $1;
      `;

      const checkResult = await client.query(checkQuery, [questionId]);
      const usageCount = parseInt(checkResult.rows[0].usage_count);

      if (usageCount > 0) {
        throw new Error(`Cannot delete question - it is used in ${usageCount} assessment(s)`);
      }

      const query = 'DELETE FROM questions WHERE id = $1 RETURNING *;';
      const result = await client.query(query, [questionId]);
      
      if (result.rows.length === 0) {
        throw new Error('Question not found');
      }

      await client.query('COMMIT');
      return result.rows[0];
    } catch (error) {
      await client.query('ROLLBACK');
      throw new Error(`Failed to delete question: ${error.message}`);
    } finally {
      client.release();
    }
  }

  // Get question by ID
  static async getQuestionById(questionId) {
    const query = `
      SELECT q.*, u.name as created_by_name, c.title as course_title
      FROM questions q
      LEFT JOIN users u ON q.created_by = u.id
      LEFT JOIN courses c ON q.course_id = c.id
      WHERE q.id = $1;
    `;

    const result = await pool.query(query, [questionId]);
    return result.rows[0];
  }

  // Import questions from CSV/Excel file
  static async importQuestions(filePath, createdBy, courseId = null) {
    const client = await pool.connect();
    
    try {
      await client.query('BEGIN');

      const fileExtension = path.extname(filePath).toLowerCase();
      let questions = [];

      if (fileExtension === '.csv') {
        questions = await this.parseCSV(filePath);
      } else if (fileExtension === '.xlsx' || fileExtension === '.xls') {
        questions = await this.parseExcel(filePath);
      } else {
        throw new Error('Unsupported file format. Please upload CSV or Excel file.');
      }

      const importedQuestions = [];
      const errors = [];

      for (let i = 0; i < questions.length; i++) {
        try {
          const questionData = {
            ...questions[i],
            createdBy,
            courseId
          };

          const importedQuestion = await this.createQuestion(questionData);
          importedQuestions.push(importedQuestion);
        } catch (error) {
          errors.push({
            row: i + 1,
            data: questions[i],
            error: error.message
          });
        }
      }

      await client.query('COMMIT');
      
      return {
        imported: importedQuestions,
        errors,
        totalProcessed: questions.length,
        successfulImports: importedQuestions.length,
        failedImports: errors.length
      };
    } catch (error) {
      await client.query('ROLLBACK');
      throw new Error(`Failed to import questions: ${error.message}`);
    } finally {
      client.release();
      // Clean up uploaded file
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
    }
  }

  // Parse CSV file
  static async parseCSV(filePath) {
    return new Promise((resolve, reject) => {
      const questions = [];
      
      fs.createReadStream(filePath)
        .pipe(csv())
        .on('data', (row) => {
          questions.push({
            title: row.title || '',
            content: row.content || '',
            questionType: row.question_type || 'multiple_choice',
            options: row.options ? JSON.parse(row.options) : null,
            correctAnswer: row.correct_answer || '',
            explanation: row.explanation || '',
            difficulty: row.difficulty || 'medium',
            subject: row.subject || '',
            topic: row.topic || '',
            tags: row.tags || '',
            marks: parseFloat(row.marks) || 1,
            timeLimit: parseInt(row.time_limit) || null
          });
        })
        .on('end', () => {
          resolve(questions);
        })
        .on('error', (error) => {
          reject(error);
        });
    });
  }

  // Parse Excel file
  static async parseExcel(filePath) {
    const workbook = XLSX.readFile(filePath);
    const sheetName = workbook.SheetNames[0];
    const worksheet = workbook.Sheets[sheetName];
    const data = XLSX.utils.sheet_to_json(worksheet);

    return data.map(row => ({
      title: row.title || '',
      content: row.content || '',
      questionType: row.question_type || 'multiple_choice',
      options: row.options ? JSON.parse(row.options) : null,
      correctAnswer: row.correct_answer || '',
      explanation: row.explanation || '',
      difficulty: row.difficulty || 'medium',
      subject: row.subject || '',
      topic: row.topic || '',
      tags: row.tags || '',
      marks: parseFloat(row.marks) || 1,
      timeLimit: parseInt(row.time_limit) || null
    }));
  }

  // Export questions to Excel
  static async exportQuestions(filters = {}, format = 'excel') {
    const questionsResult = await this.getQuestions(filters, 1, 10000); // Get all questions
    const questions = questionsResult.questions;

    if (format === 'excel') {
      const worksheet = XLSX.utils.json_to_sheet(questions.map(q => ({
        'Title': q.title,
        'Content': q.content,
        'Question Type': q.question_type,
        'Options': q.options ? JSON.stringify(q.options) : '',
        'Correct Answer': q.correct_answer,
        'Explanation': q.explanation,
        'Difficulty': q.difficulty,
        'Subject': q.subject,
        'Topic': q.topic,
        'Tags': q.tags,
        'Marks': q.marks,
        'Time Limit': q.time_limit,
        'Created At': q.created_at
      })));

      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, 'Questions');

      const fileName = `questions_export_${Date.now()}.xlsx`;
      const filePath = path.join(__dirname, '../../exports', fileName);

      // Ensure exports directory exists
      if (!fs.existsSync(path.join(__dirname, '../../exports'))) {
        fs.mkdirSync(path.join(__dirname, '../../exports'), { recursive: true });
      }

      XLSX.writeFile(workbook, filePath);
      return filePath;
    }

    throw new Error('Unsupported export format');
  }

  // Get question statistics
  static async getQuestionStats(filters = {}) {
    let query = `
      SELECT 
        COUNT(*) as total_questions,
        COUNT(CASE WHEN difficulty = 'easy' THEN 1 END) as easy_questions,
        COUNT(CASE WHEN difficulty = 'medium' THEN 1 END) as medium_questions,
        COUNT(CASE WHEN difficulty = 'hard' THEN 1 END) as hard_questions,
        COUNT(CASE WHEN question_type = 'multiple_choice' THEN 1 END) as mcq_questions,
        COUNT(CASE WHEN question_type = 'subjective' THEN 1 END) as subjective_questions,
        COUNT(CASE WHEN question_type = 'numeric' THEN 1 END) as numeric_questions,
        COUNT(DISTINCT subject) as unique_subjects,
        COUNT(DISTINCT topic) as unique_topics
      FROM questions
      WHERE 1=1
    `;

    const values = [];
    let paramCount = 1;

    if (filters.courseId) {
      query += ` AND course_id = $${paramCount}`;
      values.push(filters.courseId);
      paramCount++;
    }

    if (filters.subject) {
      query += ` AND subject = $${paramCount}`;
      values.push(filters.subject);
      paramCount++;
    }

    const result = await pool.query(query, values);
    return result.rows[0];
  }

  // Get popular topics
  static async getPopularTopics(limit = 10) {
    const query = `
      SELECT topic, COUNT(*) as question_count
      FROM questions
      WHERE topic IS NOT NULL AND topic != ''
      GROUP BY topic
      ORDER BY question_count DESC
      LIMIT $1;
    `;

    const result = await pool.query(query, [limit]);
    return result.rows;
  }

  // Search questions with advanced filters
  static async searchQuestions(searchParams) {
    const {
      search,
      subject,
      topic,
      difficulty,
      questionType,
      tags,
      courseId,
      createdBy,
      dateFrom,
      dateTo,
      page = 1,
      limit = 20
    } = searchParams;

    const offset = (page - 1) * limit;
    let query = `
      SELECT q.*, u.name as created_by_name, c.title as course_title
      FROM questions q
      LEFT JOIN users u ON q.created_by = u.id
      LEFT JOIN courses c ON q.course_id = c.id
      WHERE 1=1
    `;
    
    const values = [];
    let paramCount = 1;

    if (search) {
      query += ` AND (q.title ILIKE $${paramCount} OR q.content ILIKE $${paramCount} OR q.explanation ILIKE $${paramCount})`;
      values.push(`%${search}%`);
      paramCount++;
    }

    if (subject) {
      query += ` AND q.subject = $${paramCount}`;
      values.push(subject);
      paramCount++;
    }

    if (topic) {
      query += ` AND q.topic = $${paramCount}`;
      values.push(topic);
      paramCount++;
    }

    if (difficulty) {
      query += ` AND q.difficulty = $${paramCount}`;
      values.push(difficulty);
      paramCount++;
    }

    if (questionType) {
      query += ` AND q.question_type = $${paramCount}`;
      values.push(questionType);
      paramCount++;
    }

    if (tags) {
      query += ` AND q.tags ILIKE $${paramCount}`;
      values.push(`%${tags}%`);
      paramCount++;
    }

    if (courseId) {
      query += ` AND q.course_id = $${paramCount}`;
      values.push(courseId);
      paramCount++;
    }

    if (createdBy) {
      query += ` AND q.created_by = $${paramCount}`;
      values.push(createdBy);
      paramCount++;
    }

    if (dateFrom) {
      query += ` AND q.created_at >= $${paramCount}`;
      values.push(dateFrom);
      paramCount++;
    }

    if (dateTo) {
      query += ` AND q.created_at <= $${paramCount}`;
      values.push(dateTo);
      paramCount++;
    }

    query += ` ORDER BY q.created_at DESC LIMIT $${paramCount} OFFSET $${paramCount + 1}`;
    values.push(limit, offset);

    const result = await pool.query(query, values);
    return result.rows;
  }

  // Bulk update questions
  static async bulkUpdateQuestions(questionIds, updates) {
    const client = await pool.connect();
    
    try {
      await client.query('BEGIN');

      const allowedFields = [
        'difficulty', 'subject', 'topic', 'tags', 'marks', 'time_limit'
      ];

      const setClause = [];
      const values = [];
      let paramCount = 1;

      Object.keys(updates).forEach(key => {
        if (allowedFields.includes(key)) {
          setClause.push(`${key} = $${paramCount}`);
          values.push(updates[key]);
          paramCount++;
        }
      });

      if (setClause.length === 0) {
        throw new Error('No valid fields to update');
      }

      setClause.push(`updated_at = NOW()`);
      
      // Create placeholder for question IDs
      const placeholders = questionIds.map((_, index) => `$${paramCount + index}`).join(', ');
      values.push(...questionIds);

      const query = `
        UPDATE questions 
        SET ${setClause.join(', ')}
        WHERE id IN (${placeholders})
        RETURNING *;
      `;

      const result = await client.query(query, values);
      
      await client.query('COMMIT');
      return result.rows;
    } catch (error) {
      await client.query('ROLLBACK');
      throw new Error(`Failed to bulk update questions: ${error.message}`);
    } finally {
      client.release();
    }
  }

  // Clone a question
  static async cloneQuestion(questionId, clonedBy) {
    const client = await pool.connect();
    
    try {
      await client.query('BEGIN');

      // Get the original question
      const originalQuery = 'SELECT * FROM questions WHERE id = $1;';
      const originalResult = await client.query(originalQuery, [questionId]);

      if (originalResult.rows.length === 0) {
        throw new Error('Original question not found');
      }

      const original = originalResult.rows[0];
      
      // Create cloned question
      const cloneData = {
        title: `${original.title} (Copy)`,
        content: original.content,
        questionType: original.question_type,
        options: original.options,
        correctAnswer: original.correct_answer,
        explanation: original.explanation,
        difficulty: original.difficulty,
        subject: original.subject,
        topic: original.topic,
        tags: original.tags,
        courseId: original.course_id,
        moduleId: original.module_id,
        lessonId: original.lesson_id,
        createdBy: clonedBy,
        marks: original.marks,
        timeLimit: original.time_limit
      };

      const clonedQuestion = await this.createQuestion(cloneData);
      
      await client.query('COMMIT');
      return clonedQuestion;
    } catch (error) {
      await client.query('ROLLBACK');
      throw new Error(`Failed to clone question: ${error.message}`);
    } finally {
      client.release();
    }
  }
}

module.exports = QuestionBankEngine;