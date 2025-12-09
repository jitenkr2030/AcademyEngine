/**
 * AcademyEngine Test Suite
 * Comprehensive testing for all engines
 */

const request = require('supertest');
const app = require('../src/server');

describe('AcademyEngine API Tests', () => {
  
  describe('Authentication Engine', () => {
    
    test('POST /api/auth/register - should register a new user', async () => {
      const userData = {
        email: 'test@example.com',
        password: 'TestPassword123',
        firstName: 'Test',
        lastName: 'User',
        role: 'student'
      };

      const response = await request(app)
        .post('/api/auth/register')
        .send(userData)
        .expect(201);

      expect(response.body).toHaveProperty('user');
      expect(response.body).toHaveProperty('tokens');
      expect(response.body.user.email).toBe(userData.email);
    });

    test('POST /api/auth/login - should login with valid credentials', async () => {
      const loginData = {
        email: 'test@example.com',
        password: 'TestPassword123'
      };

      const response = await request(app)
        .post('/api/auth/login')
        .send(loginData)
        .expect(200);

      expect(response.body).toHaveProperty('user');
      expect(response.body).toHaveProperty('tokens');
    });

    test('POST /api/auth/login - should fail with invalid credentials', async () => {
      const loginData = {
        email: 'test@example.com',
        password: 'WrongPassword'
      };

      const response = await request(app)
        .post('/api/auth/login')
        .send(loginData)
        .expect(401);

      expect(response.body).toHaveProperty('error');
    });

  });

  describe('Course Engine', () => {
    let authToken;
    let userId;

    beforeEach(async () => {
      // Setup test user
      const registerResponse = await request(app)
        .post('/api/auth/register')
        .send({
          email: 'instructor@example.com',
          password: 'TestPassword123',
          firstName: 'John',
          lastName: 'Instructor',
          role: 'instructor'
        });

      authToken = registerResponse.body.tokens.accessToken;
      userId = registerResponse.body.user.id;
    });

    test('POST /api/courses - should create a new course', async () => {
      const courseData = {
        title: 'Introduction to Testing',
        description: 'Learn testing fundamentals',
        category: 'Programming',
        level: 'beginner',
        durationHours: 40,
        isFree: true
      };

      const response = await request(app)
        .post('/api/courses')
        .set('Authorization', `Bearer ${authToken}`)
        .send(courseData)
        .expect(201);

      expect(response.body).toHaveProperty('id');
      expect(response.body.title).toBe(courseData.title);
      expect(response.body.instructorId).toBe(userId);
    });

    test('GET /api/courses - should list all courses', async () => {
      const response = await request(app)
        .get('/api/courses')
        .expect(200);

      expect(response.body).toHaveProperty('courses');
      expect(response.body).toHaveProperty('pagination');
      expect(Array.isArray(response.body.courses)).toBe(true);
    });

  });

  describe('Assessment Engine', () => {
    let authToken;
    let courseId;
    let instructorId;

    beforeEach(async () => {
      // Setup test instructor
      const registerResponse = await request(app)
        .post('/api/auth/register')
        .send({
          email: 'instructor2@example.com',
          password: 'TestPassword123',
          firstName: 'Jane',
          lastName: 'Instructor',
          role: 'instructor'
        });

      authToken = registerResponse.body.tokens.accessToken;
      instructorId = registerResponse.body.user.id;

      // Create test course
      const courseResponse = await request(app)
        .post('/api/courses')
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          title: 'Test Course',
          description: 'Test Description',
          category: 'Testing',
          level: 'beginner'
        });

      courseId = courseResponse.body.id;
    });

    test('POST /api/assessments - should create a new assessment', async () => {
      const assessmentData = {
        title: 'Test Quiz',
        description: 'Test assessment description',
        courseId: courseId,
        type: 'quiz',
        durationMinutes: 30,
        totalMarks: 100,
        passingMarks: 40
      };

      const response = await request(app)
        .post('/api/assessments')
        .set('Authorization', `Bearer ${authToken}`)
        .send(assessmentData)
        .expect(201);

      expect(response.body).toHaveProperty('id');
      expect(response.body.title).toBe(assessmentData.title);
      expect(response.body.courseId).toBe(courseId);
    });

  });

  describe('AI Tutor Engine', () => {
    let authToken;

    beforeEach(async () => {
      const registerResponse = await request(app)
        .post('/api/auth/register')
        .send({
          email: 'student@example.com',
          password: 'TestPassword123',
          firstName: 'Bob',
          lastName: 'Student',
          role: 'student'
        });

      authToken = registerResponse.body.tokens.accessToken;
    });

    test('POST /api/ai-tutor/sessions - should start AI tutoring session', async () => {
      const sessionData = {
        subject: 'Mathematics',
        topic: 'Algebra',
        difficulty: 'medium'
      };

      const response = await request(app)
        .post('/api/ai-tutor/sessions')
        .set('Authorization', `Bearer ${authToken}`)
        .send(sessionData)
        .expect(201);

      expect(response.body).toHaveProperty('sessionId');
      expect(response.body).toHaveProperty('context');
    });

  });

  describe('Payment Engine', () => {
    let authToken;
    let courseId;

    beforeEach(async () => {
      // Setup test instructor and course
      const instructorResponse = await request(app)
        .post('/api/auth/register')
        .send({
          email: 'instructor3@example.com',
          password: 'TestPassword123',
          firstName: 'Alice',
          lastName: 'Instructor',
          role: 'instructor'
        });

      authToken = instructorResponse.body.tokens.accessToken;

      const courseResponse = await request(app)
        .post('/api/courses')
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          title: 'Paid Course',
          description: 'This is a paid course',
          category: 'Programming',
          level: 'intermediate',
          price: 99.99,
          currency: 'USD',
          isFree: false
        });

      courseId = courseResponse.body.id;
    });

    test('POST /api/payments/create-intent - should create payment intent', async () => {
      const studentResponse = await request(app)
        .post('/api/auth/register')
        .send({
          email: 'student2@example.com',
          password: 'TestPassword123',
          firstName: 'Charlie',
          lastName: 'Student',
          role: 'student'
        });

      const studentToken = studentResponse.body.tokens.accessToken;

      const response = await request(app)
        .post('/api/payments/create-intent')
        .set('Authorization', `Bearer ${studentToken}`)
        .send({
          courseId: courseId,
          paymentMethod: 'card'
        })
        .expect(201);

      expect(response.body).toHaveProperty('paymentId');
      expect(response.body).toHaveProperty('amount');
      expect(response.body.status).toBe('pending');
    });

  });

  describe('Content Delivery Engine', () => {
    let authToken;
    let instructorId;

    beforeEach(async () => {
      const registerResponse = await request(app)
        .post('/api/auth/register')
        .send({
          email: 'instructor4@example.com',
          password: 'TestPassword123',
          firstName: 'David',
          lastName: 'Instructor',
          role: 'instructor'
        });

      authToken = registerResponse.body.tokens.accessToken;
      instructorId = registerResponse.body.user.id;
    });

    test('POST /api/content/upload - should upload content (mock)', async () => {
      // This would require multer setup for actual file uploads
      // For testing, we'll mock the response
      const mockContentData = {
        filename: 'test.pdf',
        mimetype: 'application/pdf',
        size: 1024,
        buffer: Buffer.from('test content')
      };

      const metadata = {
        courseId: null,
        chapterId: null,
        contentType: 'general'
      };

      const response = await request(app)
        .post('/api/content/upload')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ file: mockContentData, metadata })
        .expect(201);

      expect(response.body).toHaveProperty('contentId');
      expect(response.body.filename).toBe(mockContentData.filename);
    });

  });

  describe('Health Check', () => {
    
    test('GET /health - should return health status', async () => {
      const response = await request(app)
        .get('/health')
        .expect(200);

      expect(response.body).toHaveProperty('status', 'OK');
      expect(response.body).toHaveProperty('timestamp');
      expect(response.body).toHaveProperty('engines');
    });

    test('GET /api - should return API information', async () => {
      const response = await request(app)
        .get('/api')
        .expect(200);

      expect(response.body).toHaveProperty('name', 'AcademyEngine API');
      expect(response.body).toHaveProperty('version', '1.0.0');
      expect(response.body).toHaveProperty('engines');
    });

  });

  describe('Error Handling', () => {
    
    test('404 - should handle non-existent routes', async () => {
      const response = await request(app)
        .get('/api/non-existent')
        .expect(404);

      expect(response.body).toHaveProperty('error', 'Not Found');
      expect(response.body).toHaveProperty('message');
    });

    test('401 - should handle unauthorized access', async () => {
      const response = await request(app)
        .get('/api/auth/profile')
        .expect(401);

      expect(response.body).toHaveProperty('error', 'Access denied');
    });

  });

});

// Performance Tests
describe('Performance Tests', () => {
  
  test('should handle concurrent requests', async () => {
    const promises = [];
    
    for (let i = 0; i < 10; i++) {
      promises.push(
        request(app)
          .get('/health')
          .expect(200)
      );
    }

    const responses = await Promise.all(promises);
    responses.forEach(response => {
      expect(response.body).toHaveProperty('status', 'OK');
    });
  });

});