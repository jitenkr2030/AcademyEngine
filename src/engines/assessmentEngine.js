/**
 * Assessment Engine
 * Comprehensive testing and evaluation system
 */

const { getPool } = require('../config/database');
const {
  ValidationError,
  NotFoundError,
  AuthorizationError,
  asyncHandler
} = require('../middleware/errorHandler');

class AssessmentEngine {
  constructor() {
    this.pool = null;
  }

  async initialize() {
    try {
      this.pool = getPool();
      console.log('✅ Assessment Engine initialized');
      return true;
    } catch (error) {
      console.error('❌ Assessment Engine initialization failed:', error);
      throw error;
    }
  }

  /**
   * Create Assessment
   */
  async createAssessment(instructorId, assessmentData) {
    const {
      title,
      description,
      courseId,
      type = 'quiz',
      durationMinutes = 30,
      totalMarks = 100,
      passingMarks = 40,
      attemptsAllowed = 1,
      isPublished = false,
      settings = {},
      questions = []
    } = assessmentData;

    // Validation
    if (!title || !courseId) {
      throw new ValidationError('Title and course ID are required');
    }

    if (totalMarks <= 0) {
      throw new ValidationError('Total marks must be greater than 0');
    }

    if (passingMarks > totalMarks) {
      throw new ValidationError('Passing marks cannot exceed total marks');
    }

    try {
      const result = await this.pool.query(`
        INSERT INTO assessments (
          title, description, course_id, instructor_id, type, duration_minutes,
          total_marks, passing_marks, attempts_allowed, is_published, settings,
          created_at, updated_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, NOW(), NOW())
        RETURNING *
      `, [
        title,
        description || null,
        courseId,
        instructorId,
        type,
        durationMinutes,
        totalMarks,
        passingMarks,
        attemptsAllowed,
        isPublished,
        JSON.stringify(settings)
      ]);

      const assessment = result.rows[0];

      // Add questions if provided
      if (questions.length > 0) {
        await this.addQuestionsToAssessment(assessment.id, questions);
      }

      return this.formatAssessment(assessment);

    } catch (error) {
      console.error('Create assessment error:', error);
      throw new Error('Failed to create assessment');
    }
  }

  /**
   * Add Questions to Assessment
   */
  async addQuestionsToAssessment(assessmentId, questions, orderStart = 1) {
    try {
      let orderIndex = orderStart;

      for (const question of questions) {
        const { questionId, marks } = question;

        await this.pool.query(`
          INSERT INTO assessment_questions (assessment_id, question_id, marks, order_index)
          VALUES ($1, $2, $3, $4)
          ON CONFLICT (assessment_id, question_id) 
          DO UPDATE SET marks = $3, order_index = $4
        `, [assessmentId, questionId, marks || 1, orderIndex]);

        orderIndex++;
      }

      return { message: 'Questions added to assessment successfully' };

    } catch (error) {
      console.error('Add questions to assessment error:', error);
      throw new Error('Failed to add questions to assessment');
    }
  }

  /**
   * Get Assessment Details
   */
  async getAssessment(assessmentId, includeQuestions = false) {
    try {
      const result = await this.pool.query(`
        SELECT a.*, 
               c.title as course_title,
               u.first_name as instructor_first_name,
               u.last_name as instructor_last_name
        FROM assessments a
        LEFT JOIN courses c ON a.course_id = c.id
        LEFT JOIN users u ON a.instructor_id = u.id
        WHERE a.id = $1
      `, [assessmentId]);

      if (result.rows.length === 0) {
        throw new NotFoundError('Assessment not found');
      }

      const assessment = result.rows[0];
      let assessmentData = this.formatAssessment(assessment);

      if (includeQuestions) {
        assessmentData.questions = await this.getAssessmentQuestions(assessmentId);
      }

      return assessmentData;

    } catch (error) {
      if (error instanceof NotFoundError) {
        throw error;
      }
      console.error('Get assessment error:', error);
      throw new Error('Failed to get assessment');
    }
  }

  /**
   * Get Assessment Questions
   */
  async getAssessmentQuestions(assessmentId) {
    try {
      const result = await this.pool.query(`
        SELECT q.*, aq.marks, aq.order_index
        FROM questions q
        JOIN assessment_questions aq ON q.id = aq.question_id
        WHERE aq.assessment_id = $1
        ORDER BY aq.order_index ASC
      `, [assessmentId]);

      return result.rows.map(question => this.formatQuestion(question));

    } catch (error) {
      console.error('Get assessment questions error:', error);
      throw new Error('Failed to get assessment questions');
    }
  }

  /**
   * Start Assessment Attempt
   */
  async startAssessment(studentId, assessmentId) {
    try {
      // Get assessment details
      const assessment = await this.getAssessment(assessmentId);

      if (!assessment.isPublished) {
        throw new ValidationError('Assessment is not published');
      }

      // Check if student is enrolled in the course
      const enrollmentResult = await this.pool.query(
        'SELECT id FROM enrollments WHERE user_id = $1 AND course_id = $2',
        [studentId, assessment.courseId]
      );

      if (enrollmentResult.rows.length === 0) {
        throw new AuthorizationError('You must be enrolled in the course to take this assessment');
      }

      // Check attempt count
      const attemptResult = await this.pool.query(`
        SELECT COUNT(*) as attempt_count, MAX(attempt_number) as last_attempt
        FROM student_assessments 
        WHERE student_id = $1 AND assessment_id = $2
      `, [studentId, assessmentId]);

      const attemptCount = parseInt(attemptResult.rows[0].attempt_count);
      const lastAttempt = parseInt(attemptResult.rows[0].last_attempt) || 0;

      if (attemptCount >= assessment.attemptsAllowed) {
        throw new ValidationError(`Maximum attempts (${assessment.attemptsAllowed}) exceeded`);
      }

      // Create new attempt
      const result = await this.pool.query(`
        INSERT INTO student_assessments (
          student_id, assessment_id, status, started_at, attempt_number
        ) VALUES ($1, $2, $3, NOW(), $4)
        RETURNING *
      `, [studentId, assessmentId, 'in_progress', lastAttempt + 1]);

      const attempt = result.rows[0];

      // Get questions for the attempt
      const questions = await this.getAssessmentQuestions(assessmentId);

      return {
        attemptId: attempt.id,
        assessmentId: assessment.id,
        title: assessment.title,
        description: assessment.description,
        duration: assessment.durationMinutes,
        totalMarks: assessment.totalMarks,
        passingMarks: assessment.passingMarks,
        attemptNumber: attempt.attempt_number,
        questions: questions.map(q => ({
          id: q.id,
          questionText: q.questionText,
          questionType: q.questionType,
          options: q.options,
          marks: q.marks,
          orderIndex: q.orderIndex
        })),
        instructions: assessment.settings.instructions || 'Answer all questions to the best of your ability.',
        startedAt: attempt.started_at
      };

    } catch (error) {
      if (error instanceof ValidationError || error instanceof AuthorizationError || error instanceof NotFoundError) {
        throw error;
      }
      console.error('Start assessment error:', error);
      throw new Error('Failed to start assessment');
    }
  }

  /**
   * Submit Assessment Response
   */
  async submitAssessment(studentId, attemptId, responses) {
    try {
      // Get attempt details
      const attemptResult = await this.pool.query(`
        SELECT sa.*, a.total_marks, a.passing_marks, a.duration_minutes
        FROM student_assessments sa
        JOIN assessments a ON sa.assessment_id = a.id
        WHERE sa.id = $1 AND sa.student_id = $2 AND sa.status = 'in_progress'
      `, [attemptId, studentId]);

      if (attemptResult.rows.length === 0) {
        throw new NotFoundError('Assessment attempt not found');
      }

      const attempt = attemptResult.rows[0];

      // Calculate score
      const scoreResult = await this.calculateScore(attemptId, responses);
      const obtainedMarks = scoreResult.obtainedMarks;
      const percentage = (obtainedMarks / attempt.total_marks) * 100;
      const passed = percentage >= attempt.passing_marks;

      // Update attempt
      await this.pool.query(`
        UPDATE student_assessments 
        SET status = $1, submitted_at = NOW(), total_marks = $2, 
            obtained_marks = $3, percentage = $4, responses = $5
        WHERE id = $6
      `, [
        passed ? 'passed' : 'failed',
        attempt.total_marks,
        obtainedMarks,
        percentage,
        JSON.stringify(responses),
        attemptId
      ]);

      return {
        attemptId,
        totalMarks: attempt.total_marks,
        obtainedMarks,
        percentage: Math.round(percentage * 100) / 100,
        passingMarks: attempt.passing_marks,
        passed,
        status: passed ? 'passed' : 'failed',
        submittedAt: new Date(),
        feedback: scoreResult.feedback
      };

    } catch (error) {
      if (error instanceof NotFoundError) {
        throw error;
      }
      console.error('Submit assessment error:', error);
      throw new Error('Failed to submit assessment');
    }
  }

  /**
   * Calculate Score
   */
  async calculateScore(attemptId, responses) {
    try {
      // Get questions with correct answers
      const questionsResult = await this.pool.query(`
        SELECT q.id, q.question_type, q.correct_answer, q.explanation, aq.marks
        FROM questions q
        JOIN assessment_questions aq ON q.id = aq.question_id
        JOIN student_assessments sa ON sa.assessment_id = aq.assessment_id
        WHERE sa.id = $1
        ORDER BY aq.order_index ASC
      `, [attemptId]);

      let obtainedMarks = 0;
      const feedback = [];

      for (const question of questionsResult.rows) {
        const userAnswer = responses[question.id];
        const isCorrect = this.evaluateAnswer(question, userAnswer);

        if (isCorrect) {
          obtainedMarks += question.marks;
          feedback.push({
            questionId: question.id,
            correct: true,
            marks: question.marks,
            explanation: question.explanation
          });
        } else {
          feedback.push({
            questionId: question.id,
            correct: false,
            marks: 0,
            correctAnswer: question.correct_answer,
            explanation: question.explanation
          });
        }
      }

      return { obtainedMarks, feedback };

    } catch (error) {
      console.error('Calculate score error:', error);
      throw new Error('Failed to calculate score');
    }
  }

  /**
   * Evaluate Answer
   */
  evaluateAnswer(question, userAnswer) {
    const { questionType, correctAnswer } = question;

    switch (questionType) {
      case 'multiple_choice':
      case 'single_choice':
        return userAnswer === correctAnswer;

      case 'multiple_select':
        if (!Array.isArray(userAnswer) || !Array.isArray(correctAnswer)) {
          return false;
        }
        return userAnswer.length === correctAnswer.length &&
               userAnswer.every(answer => correctAnswer.includes(answer));

      case 'true_false':
        return userAnswer === correctAnswer;

      case 'short_answer':
      case 'essay':
        if (typeof userAnswer !== 'string' || typeof correctAnswer !== 'string') {
          return false;
        }
        return userAnswer.toLowerCase().trim() === correctAnswer.toLowerCase().trim();

      case 'numeric':
        return parseFloat(userAnswer) === parseFloat(correctAnswer);

      case 'fill_blank':
        if (!Array.isArray(userAnswer) || !Array.isArray(correctAnswer)) {
          return false;
        }
        return userAnswer.length === correctAnswer.length &&
               userAnswer.every((answer, index) => 
                 answer.toLowerCase().trim() === correctAnswer[index].toLowerCase().trim()
               );

      default:
        return false;
    }
  }

  /**
   * Get Student Assessment Results
   */
  async getStudentResults(studentId, assessmentId) {
    try {
      const result = await this.pool.query(`
        SELECT sa.*, a.title, a.total_marks, a.passing_marks, a.type,
               c.title as course_title
        FROM student_assessments sa
        JOIN assessments a ON sa.assessment_id = a.id
        JOIN courses c ON a.course_id = c.id
        WHERE sa.student_id = $1 AND sa.assessment_id = $2
        ORDER BY sa.attempt_number DESC
      `, [studentId, assessmentId]);

      return result.rows.map(attempt => ({
        attemptId: attempt.id,
        assessmentTitle: attempt.title,
        courseTitle: attempt.course_title,
        attemptNumber: attempt.attempt_number,
        status: attempt.status,
        totalMarks: attempt.total_marks,
        obtainedMarks: attempt.obtained_marks,
        percentage: attempt.percentage,
        passingMarks: attempt.passing_marks,
        passed: attempt.percentage >= attempt.passing_marks,
        startedAt: attempt.started_at,
        submittedAt: attempt.submitted_at,
        responses: attempt.responses ? JSON.parse(attempt.responses) : {}
      }));

    } catch (error) {
      console.error('Get student results error:', error);
      throw new Error('Failed to get student results');
    }
  }

  /**
   * Get Assessment Analytics
   */
  async getAssessmentAnalytics(assessmentId) {
    try {
      const result = await this.pool.query(`
        SELECT 
          COUNT(*) as total_attempts,
          COUNT(CASE WHEN status = 'passed' THEN 1 END) as passed_attempts,
          COUNT(CASE WHEN status = 'failed' THEN 1 END) as failed_attempts,
          AVG(percentage) as average_score,
          MAX(percentage) as highest_score,
          MIN(percentage) as lowest_score,
          AVG(obtained_marks) as average_marks
        FROM student_assessments 
        WHERE assessment_id = $1 AND status IN ('passed', 'failed')
      `, [assessmentId]);

      const analytics = result.rows[0];

      // Get question-wise analytics
      const questionAnalytics = await this.getQuestionAnalytics(assessmentId);

      return {
        assessmentId,
        totalAttempts: parseInt(analytics.total_attempts) || 0,
        passedAttempts: parseInt(analytics.passed_attempts) || 0,
        failedAttempts: parseInt(analytics.failed_attempts) || 0,
        passRate: analytics.total_attempts > 0 
          ? Math.round((parseInt(analytics.passed_attempts) / parseInt(analytics.total_attempts)) * 100)
          : 0,
        averageScore: analytics.average_score ? Math.round(analytics.average_score * 100) / 100 : 0,
        highestScore: analytics.highest_score || 0,
        lowestScore: analytics.lowest_score || 0,
        averageMarks: analytics.average_marks ? Math.round(analytics.average_marks * 100) / 100 : 0,
        questionAnalytics
      };

    } catch (error) {
      console.error('Get assessment analytics error:', error);
      throw new Error('Failed to get assessment analytics');
    }
  }

  /**
   * Get Question Analytics
   */
  async getQuestionAnalytics(assessmentId) {
    try {
      const result = await this.pool.query(`
        SELECT 
          q.id,
          q.question_text,
          q.question_type,
          aq.marks,
          COUNT(sa.id) as attempts,
          AVG(CASE WHEN sa.responses->>q.id::text = q.correct_answer::text THEN 1 ELSE 0 END) as correct_rate
        FROM questions q
        JOIN assessment_questions aq ON q.id = aq.question_id
        JOIN student_assessments sa ON sa.assessment_id = aq.assessment_id
        WHERE aq.assessment_id = $1 AND sa.status IN ('passed', 'failed')
        GROUP BY q.id, q.question_text, q.question_type, aq.marks
        ORDER BY aq.order_index
      `, [assessmentId]);

      return result.rows.map(question => ({
        questionId: question.id,
        questionText: question.question_text,
        questionType: question.question_type,
        marks: question.marks,
        attempts: parseInt(question.attempts),
        correctRate: question.correct_rate ? Math.round(question.correct_rate * 100) / 100 : 0
      }));

    } catch (error) {
      console.error('Get question analytics error:', error);
      return [];
    }
  }

  /**
   * Format Assessment Data
   */
  formatAssessment(assessment) {
    return {
      id: assessment.id,
      title: assessment.title,
      description: assessment.description,
      courseId: assessment.course_id,
      courseTitle: assessment.course_title,
      instructorId: assessment.instructor_id,
      instructorName: assessment.instructor_first_name && assessment.instructor_last_name
        ? `${assessment.instructor_first_name} ${assessment.instructor_last_name}`.trim()
        : null,
      type: assessment.type,
      durationMinutes: assessment.duration_minutes,
      totalMarks: assessment.total_marks,
      passingMarks: assessment.passing_marks,
      attemptsAllowed: assessment.attempts_allowed,
      isPublished: assessment.is_published,
      settings: assessment.settings ? JSON.parse(assessment.settings) : {},
      createdAt: assessment.created_at,
      updatedAt: assessment.updated_at
    };
  }

  /**
   * Format Question Data
   */
  formatQuestion(question) {
    return {
      id: question.id,
      questionText: question.question_text,
      questionType: question.question_type,
      subject: question.subject,
      topic: question.topic,
      difficultyLevel: question.difficulty_level,
      marks: question.marks,
      options: question.options ? JSON.parse(question.options) : null,
      correctAnswer: question.correct_answer ? JSON.parse(question.correct_answer) : null,
      explanation: question.explanation,
      tags: question.tags ? JSON.parse(question.tags) : [],
      orderIndex: question.order_index
    };
  }
}

// Export singleton instance
const assessmentEngine = new AssessmentEngine();

module.exports = assessmentEngine;