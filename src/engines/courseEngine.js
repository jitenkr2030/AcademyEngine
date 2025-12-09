/**
 * Course Builder Engine
 * Complete course creation and management system
 */

const { getPool } = require('../config/database');
const {
  ValidationError,
  NotFoundError,
  AuthorizationError,
  asyncHandler
} = require('../middleware/errorHandler');

class CourseEngine {
  constructor() {
    this.pool = null;
  }

  async initialize() {
    try {
      this.pool = getPool();
      console.log('✅ Course Builder Engine initialized');
      return true;
    } catch (error) {
      console.error('❌ Course Builder Engine initialization failed:', error);
      throw error;
    }
  }

  /**
   * Create New Course
   */
  async createCourse(instructorId, courseData) {
    const {
      title,
      description,
      category,
      level,
      durationHours,
      price = 0,
      currency = 'USD',
      isFree = true,
      prerequisites = [],
      learningOutcomes = [],
      tags = [],
      thumbnailUrl,
      settings = {}
    } = courseData;

    // Validation
    if (!title || !description) {
      throw new ValidationError('Title and description are required');
    }

    if (price < 0) {
      throw new ValidationError('Price cannot be negative');
    }

    try {
      const result = await this.pool.query(`
        INSERT INTO courses (
          title, description, instructor_id, category, level, duration_hours,
          price, currency, is_free, prerequisites, learning_outcomes, tags,
          thumbnail_url, settings, created_at, updated_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, NOW(), NOW())
        RETURNING *
      `, [
        title,
        description,
        instructorId,
        category || null,
        level || 'beginner',
        durationHours || null,
        price,
        currency,
        isFree,
        JSON.stringify(prerequisites),
        JSON.stringify(learningOutcomes),
        JSON.stringify(tags),
        thumbnailUrl || null,
        JSON.stringify(settings)
      ]);

      return this.formatCourse(result.rows[0]);

    } catch (error) {
      console.error('Create course error:', error);
      throw new Error('Failed to create course');
    }
  }

  /**
   * Update Course
   */
  async updateCourse(courseId, instructorId, updateData) {
    const allowedFields = [
      'title', 'description', 'category', 'level', 'duration_hours',
      'price', 'currency', 'is_free', 'prerequisites', 'learning_outcomes',
      'tags', 'thumbnail_url', 'settings'
    ];

    const updates = [];
    const values = [];
    let paramCount = 1;

    // Build dynamic update query
    for (const [key, value] of Object.entries(updateData)) {
      if (allowedFields.includes(key) && value !== undefined) {
        updates.push(`${key} = $${paramCount}`);
        values.push(key.includes('_') && key !== 'duration_hours' ? JSON.stringify(value) : value);
        paramCount++;
      }
    }

    if (updates.length === 0) {
      throw new ValidationError('No valid fields to update');
    }

    // Add courseId and instructorId to values
    values.push(courseId, instructorId);

    try {
      const result = await this.pool.query(`
        UPDATE courses 
        SET ${updates.join(', ')}, updated_at = NOW()
        WHERE id = $${paramCount} AND instructor_id = $${paramCount + 1}
        RETURNING *
      `, values);

      if (result.rows.length === 0) {
        throw new NotFoundError('Course not found or you do not have permission to update it');
      }

      return this.formatCourse(result.rows[0]);

    } catch (error) {
      if (error instanceof ValidationError || error instanceof NotFoundError) {
        throw error;
      }
      console.error('Update course error:', error);
      throw new Error('Failed to update course');
    }
  }

  /**
   * Get Course Details
   */
  async getCourse(courseId, includeContent = false) {
    try {
      const result = await this.pool.query(`
        SELECT c.*, 
               u.first_name as instructor_first_name,
               u.last_name as instructor_last_name,
               u.avatar_url as instructor_avatar
        FROM courses c
        LEFT JOIN users u ON c.instructor_id = u.id
        WHERE c.id = $1 AND c.is_active = true
      `, [courseId]);

      if (result.rows.length === 0) {
        throw new NotFoundError('Course not found');
      }

      const course = result.rows[0];
      let courseData = this.formatCourse(course);

      if (includeContent) {
        // Get course modules and chapters
        courseData.modules = await this.getCourseModules(courseId);
      }

      return courseData;

    } catch (error) {
      if (error instanceof NotFoundError) {
        throw error;
      }
      console.error('Get course error:', error);
      throw new Error('Failed to get course');
    }
  }

  /**
   * List Courses
   */
  async listCourses(filters = {}, pagination = { page: 1, limit: 20 }) {
    const { page = 1, limit = 20 } = pagination;
    const offset = (page - 1) * limit;

    let query = `
      SELECT c.*, 
             u.first_name as instructor_first_name,
             u.last_name as instructor_last_name,
             COUNT(DISTINCT e.id) as enrollment_count,
             COUNT(DISTINCT CASE WHEN e.status = 'completed' THEN e.id END) as completed_count
      FROM courses c
      LEFT JOIN users u ON c.instructor_id = u.id
      LEFT JOIN enrollments e ON c.id = e.course_id
      WHERE c.is_active = true
    `;

    const values = [];
    let paramCount = 1;

    // Apply filters
    if (filters.category) {
      query += ` AND c.category = $${paramCount}`;
      values.push(filters.category);
      paramCount++;
    }

    if (filters.level) {
      query += ` AND c.level = $${paramCount}`;
      values.push(filters.level);
      paramCount++;
    }

    if (filters.instructorId) {
      query += ` AND c.instructor_id = $${paramCount}`;
      values.push(filters.instructorId);
      paramCount++;
    }

    if (filters.isPublished !== undefined) {
      query += ` AND c.is_published = $${paramCount}`;
      values.push(filters.isPublished);
      paramCount++;
    }

    if (filters.search) {
      query += ` AND (c.title ILIKE $${paramCount} OR c.description ILIKE $${paramCount})`;
      values.push(`%${filters.search}%`);
      paramCount++;
    }

    // Group by and order
    query += ` GROUP BY c.id, u.first_name, u.last_name ORDER BY c.created_at DESC`;

    // Add pagination
    query += ` LIMIT $${paramCount} OFFSET $${paramCount + 1}`;
    values.push(limit, offset);

    try {
      const result = await this.pool.query(query, values);

      // Get total count for pagination
      let countQuery = 'SELECT COUNT(DISTINCT c.id) as total FROM courses c WHERE c.is_active = true';
      let countValues = [];
      let countParamCount = 1;

      // Apply same filters to count query
      if (filters.category) {
        countQuery += ` AND c.category = $${countParamCount}`;
        countValues.push(filters.category);
        countParamCount++;
      }

      if (filters.level) {
        countQuery += ` AND c.level = $${countParamCount}`;
        countValues.push(filters.level);
        countParamCount++;
      }

      if (filters.instructorId) {
        countQuery += ` AND c.instructor_id = $${countParamCount}`;
        countValues.push(filters.instructorId);
        countParamCount++;
      }

      if (filters.isPublished !== undefined) {
        countQuery += ` AND c.is_published = $${countParamCount}`;
        countValues.push(filters.isPublished);
        countParamCount++;
      }

      if (filters.search) {
        countQuery += ` AND (c.title ILIKE $${countParamCount} OR c.description ILIKE $${countParamCount})`;
        countValues.push(`%${filters.search}%`);
      }

      const countResult = await this.pool.query(countQuery, countValues);
      const total = parseInt(countResult.rows[0].total);

      return {
        courses: result.rows.map(course => ({
          ...this.formatCourse(course),
          instructorName: `${course.instructor_first_name} ${course.instructor_last_name}`.trim(),
          enrollmentCount: parseInt(course.enrollment_count) || 0,
          completionRate: course.completed_count > 0 && course.enrollment_count > 0 
            ? Math.round((parseInt(course.completed_count) / parseInt(course.enrollment_count)) * 100) 
            : 0
        })),
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.ceil(total / limit)
        }
      };

    } catch (error) {
      console.error('List courses error:', error);
      throw new Error('Failed to list courses');
    }
  }

  /**
   * Delete Course
   */
  async deleteCourse(courseId, instructorId) {
    try {
      const result = await this.pool.query(`
        UPDATE courses 
        SET is_active = false, updated_at = NOW()
        WHERE id = $1 AND instructor_id = $2
        RETURNING id
      `, [courseId, instructorId]);

      if (result.rows.length === 0) {
        throw new NotFoundError('Course not found or you do not have permission to delete it');
      }

      return { message: 'Course deleted successfully' };

    } catch (error) {
      if (error instanceof NotFoundError) {
        throw error;
      }
      console.error('Delete course error:', error);
      throw new Error('Failed to delete course');
    }
  }

  /**
   * Publish Course
   */
  async publishCourse(courseId, instructorId, isPublished = true) {
    try {
      const result = await this.pool.query(`
        UPDATE courses 
        SET is_published = $1, updated_at = NOW()
        WHERE id = $2 AND instructor_id = $3
        RETURNING *
      `, [isPublished, courseId, instructorId]);

      if (result.rows.length === 0) {
        throw new NotFoundError('Course not found or you do not have permission to publish it');
      }

      return {
        message: `Course ${isPublished ? 'published' : 'unpublished'} successfully`,
        course: this.formatCourse(result.rows[0])
      };

    } catch (error) {
      if (error instanceof NotFoundError) {
        throw error;
      }
      console.error('Publish course error:', error);
      throw new Error('Failed to publish course');
    }
  }

  /**
   * Create Course Module
   */
  async createModule(courseId, instructorId, moduleData) {
    const { title, description, orderIndex } = moduleData;

    if (!title || orderIndex === undefined) {
      throw new ValidationError('Title and order index are required');
    }

    try {
      // Verify course ownership
      const courseResult = await this.pool.query(
        'SELECT id FROM courses WHERE id = $1 AND instructor_id = $2',
        [courseId, instructorId]
      );

      if (courseResult.rows.length === 0) {
        throw new NotFoundError('Course not found or you do not have permission to modify it');
      }

      const result = await this.pool.query(`
        INSERT INTO course_modules (course_id, title, description, order_index, created_at, updated_at)
        VALUES ($1, $2, $3, $4, NOW(), NOW())
        RETURNING *
      `, [courseId, title, description || null, orderIndex]);

      return this.formatModule(result.rows[0]);

    } catch (error) {
      if (error instanceof ValidationError || error instanceof NotFoundError) {
        throw error;
      }
      console.error('Create module error:', error);
      throw new Error('Failed to create module');
    }
  }

  /**
   * Create Course Chapter
   */
  async createChapter(moduleId, instructorId, chapterData) {
    const { title, description, contentType, contentUrl, contentData, durationMinutes, orderIndex } = chapterData;

    if (!title || !contentType || orderIndex === undefined) {
      throw new ValidationError('Title, content type, and order index are required');
    }

    if (!['video', 'pdf', 'text', 'quiz', 'assignment', 'live_session'].includes(contentType)) {
      throw new ValidationError('Invalid content type');
    }

    try {
      // Verify module ownership through course
      const moduleResult = await this.pool.query(`
        SELECT m.id FROM course_modules m
        JOIN courses c ON m.course_id = c.id
        WHERE m.id = $1 AND c.instructor_id = $2
      `, [moduleId, instructorId]);

      if (moduleResult.rows.length === 0) {
        throw new NotFoundError('Module not found or you do not have permission to modify it');
      }

      const result = await this.pool.query(`
        INSERT INTO course_chapters (
          module_id, title, description, content_type, content_url, content_data,
          duration_minutes, order_index, created_at, updated_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW(), NOW())
        RETURNING *
      `, [
        moduleId,
        title,
        description || null,
        contentType,
        contentUrl || null,
        JSON.stringify(contentData || {}),
        durationMinutes || null,
        orderIndex
      ]);

      return this.formatChapter(result.rows[0]);

    } catch (error) {
      if (error instanceof ValidationError || error instanceof NotFoundError) {
        throw error;
      }
      console.error('Create chapter error:', error);
      throw new Error('Failed to create chapter');
    }
  }

  /**
   * Get Course Modules
   */
  async getCourseModules(courseId) {
    try {
      // Get modules
      const modulesResult = await this.pool.query(`
        SELECT * FROM course_modules 
        WHERE course_id = $1 
        ORDER BY order_index ASC
      `, [courseId]);

      const modules = [];

      for (const module of modulesResult.rows) {
        const chaptersResult = await this.pool.query(`
          SELECT * FROM course_chapters 
          WHERE module_id = $1 
          ORDER BY order_index ASC
        `, [module.id]);

        modules.push({
          ...this.formatModule(module),
          chapters: chaptersResult.rows.map(chapter => this.formatChapter(chapter))
        });
      }

      return modules;

    } catch (error) {
      console.error('Get course modules error:', error);
      throw new Error('Failed to get course modules');
    }
  }

  /**
   * Enroll in Course
   */
  async enrollInCourse(userId, courseId) {
    try {
      // Check if course exists and is published
      const courseResult = await this.pool.query(
        'SELECT id, is_published, price, currency, is_free FROM courses WHERE id = $1 AND is_active = true',
        [courseId]
      );

      if (courseResult.rows.length === 0) {
        throw new NotFoundError('Course not found');
      }

      const course = courseResult.rows[0];

      if (!course.is_published) {
        throw new ValidationError('Cannot enroll in unpublished course');
      }

      // Check if already enrolled
      const enrollmentResult = await this.pool.query(
        'SELECT id FROM enrollments WHERE user_id = $1 AND course_id = $2',
        [userId, courseId]
      );

      if (enrollmentResult.rows.length > 0) {
        throw new ValidationError('Already enrolled in this course');
      }

      // Create enrollment
      const result = await this.pool.query(`
        INSERT INTO enrollments (user_id, course_id, enrolled_at, last_accessed)
        VALUES ($1, $2, NOW(), NOW())
        RETURNING *
      `, [userId, courseId]);

      return this.formatEnrollment(result.rows[0]);

    } catch (error) {
      if (error instanceof ValidationError || error instanceof NotFoundError) {
        throw error;
      }
      console.error('Enroll in course error:', error);
      throw new Error('Failed to enroll in course');
    }
  }

  /**
   * Get Student Course Progress
   */
  async getStudentProgress(userId, courseId) {
    try {
      const enrollmentResult = await this.pool.query(`
        SELECT e.*, c.title as course_title, c.total_chapters
        FROM enrollments e
        JOIN courses c ON e.course_id = c.id
        WHERE e.user_id = $1 AND e.course_id = $2
      `, [userId, courseId]);

      if (enrollmentResult.rows.length === 0) {
        throw new NotFoundError('Not enrolled in this course');
      }

      const enrollment = enrollmentResult.rows[0];

      // Get completed chapters
      const completedChaptersResult = await this.pool.query(`
        SELECT COUNT(*) as completed_count
        FROM student_progress sp
        JOIN course_chapters cc ON sp.chapter_id = cc.id
        WHERE sp.user_id = $1 AND cc.course_id = $2 AND sp.is_completed = true
      `, [userId, courseId]);

      const completedCount = parseInt(completedChaptersResult.rows[0].completed_count);

      // Calculate progress percentage
      const totalChaptersResult = await this.pool.query(`
        SELECT COUNT(*) as total_count
        FROM course_chapters cc
        JOIN course_modules cm ON cc.module_id = cm.id
        WHERE cm.course_id = $1 AND cc.is_published = true
      `, [courseId]);

      const totalChapters = parseInt(totalChaptersResult.rows[0].total_count);
      const progressPercentage = totalChapters > 0 ? Math.round((completedCount / totalChapters) * 100) : 0;

      return {
        enrollmentId: enrollment.id,
        courseTitle: enrollment.course_title,
        progress: progressPercentage,
        completedChapters: completedCount,
        totalChapters,
        status: enrollment.status,
        enrolledAt: enrollment.enrolled_at,
        lastAccessed: enrollment.last_accessed,
        completedAt: enrollment.completed_at
      };

    } catch (error) {
      if (error instanceof NotFoundError) {
        throw error;
      }
      console.error('Get student progress error:', error);
      throw new Error('Failed to get student progress');
    }
  }

  /**
   * Format Course Data
   */
  formatCourse(course) {
    return {
      id: course.id,
      title: course.title,
      description: course.description,
      category: course.category,
      level: course.level,
      durationHours: course.duration_hours,
      price: course.price,
      currency: course.currency,
      isFree: course.is_free,
      isPublished: course.is_published,
      prerequisites: course.prerequisites ? JSON.parse(course.prerequisites) : [],
      learningOutcomes: course.learning_outcomes ? JSON.parse(course.learning_outcomes) : [],
      tags: course.tags ? JSON.parse(course.tags) : [],
      thumbnailUrl: course.thumbnail_url,
      settings: course.settings ? JSON.parse(course.settings) : {},
      instructorId: course.instructor_id,
      createdAt: course.created_at,
      updatedAt: course.updated_at
    };
  }

  /**
   * Format Module Data
   */
  formatModule(module) {
    return {
      id: module.id,
      courseId: module.course_id,
      title: module.title,
      description: module.description,
      orderIndex: module.order_index,
      isPublished: module.is_published,
      createdAt: module.created_at,
      updatedAt: module.updated_at
    };
  }

  /**
   * Format Chapter Data
   */
  formatChapter(chapter) {
    return {
      id: chapter.id,
      moduleId: chapter.module_id,
      title: chapter.title,
      description: chapter.description,
      contentType: chapter.content_type,
      contentUrl: chapter.content_url,
      contentData: chapter.content_data ? JSON.parse(chapter.content_data) : {},
      durationMinutes: chapter.duration_minutes,
      orderIndex: chapter.order_index,
      isPublished: chapter.is_published,
      createdAt: chapter.created_at,
      updatedAt: chapter.updated_at
    };
  }

  /**
   * Format Enrollment Data
   */
  formatEnrollment(enrollment) {
    return {
      id: enrollment.id,
      userId: enrollment.user_id,
      courseId: enrollment.course_id,
      progress: enrollment.progress,
      status: enrollment.status,
      enrolledAt: enrollment.enrolled_at,
      completedAt: enrollment.completed_at,
      lastAccessed: enrollment.last_accessed
    };
  }
}

// Export singleton instance
const courseEngine = new CourseEngine();

module.exports = courseEngine;