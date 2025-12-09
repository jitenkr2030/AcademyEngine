/**
 * API Routes
 * Central routing for all AcademyEngine APIs
 */

const express = require('express');
const router = express.Router();

// Import engines
const authEngine = require('../engines/authEngine');
const courseEngine = require('../engines/courseEngine');
const assessmentEngine = require('../engines/assessmentEngine');
const aiTutorEngine = require('../engines/aiTutorEngine');
const paymentEngine = require('../engines/paymentEngine');
const contentDeliveryEngine = require('../engines/contentDeliveryEngine');
const questionBankEngine = require('../engines/questionBankEngine');
const certificationEngine = require('../engines/certificationEngine');
const liveClassroomEngine = require('../engines/liveClassroomEngine');
const gamificationEngine = require('../engines/gamificationEngine');
const homeworkEngine = require('../engines/homeworkEngine');
const learningAnalyticsEngine = require('../engines/learningAnalyticsEngine');
const attendanceEngine = require('../engines/attendanceEngine');
const communicationEngine = require('../engines/communicationEngine');
const notificationEngine = require('../engines/notificationEngine');
const discussionForumEngine = require('../engines/discussionForumEngine');
const parentPortalEngine = require('../engines/parentPortalEngine');
const mobileAppBackendEngine = require('../engines/mobileAppBackendEngine');
const integrationAPIsEngine = require('../engines/integrationAPIsEngine');
const adminDashboardEngine = require('../engines/adminDashboardEngine');

// Import middleware
const { 
  authenticateToken, 
  requireRole, 
  optionalAuth,
  requireCourseInstructor
} = require('../middleware/auth');
const { asyncHandler, ValidationError } = require('../middleware/errorHandler');

// Health Check
router.get('/health', (req, res) => {
  res.json({
    status: 'OK',
    timestamp: new Date().toISOString(),
    engines: {
      authentication: 'active',
      course_builder: 'active',
      assessment: 'active',
      ai_tutor: 'active',
      payment: 'active',
      content_delivery: 'active',
      question_bank: 'active',
      certification: 'active',
      live_classroom: 'active',
      gamification: 'active',
      homework: 'active',
      learning_analytics: 'active',
      attendance: 'active',
      communication: 'active',
      notification: 'active',
      discussion_forum: 'active',
      parent_portal: 'active',
      mobile_app_backend: 'active',
      integration_apis: 'active',
      admin_dashboard: 'active'
    }
  });
});

/**
 * Authentication Routes
 */

// Register
router.post('/auth/register', asyncHandler(async (req, res) => {
  const { email, password, firstName, lastName, role, phone } = req.body;
  const result = await authEngine.register({ email, password, firstName, lastName, role, phone });
  res.status(201).json(result);
}));

// Login
router.post('/auth/login', asyncHandler(async (req, res) => {
  const { email, password } = req.body;
  const result = await authEngine.login(email, password);
  res.json(result);
}));

// Refresh Token
router.post('/auth/refresh', asyncHandler(async (req, res) => {
  const { refreshToken } = req.body;
  const result = await authEngine.refreshToken(refreshToken);
  res.json(result);
}));

// Logout
router.post('/auth/logout', authenticateToken, asyncHandler(async (req, res) => {
  const { refreshToken } = req.body;
  await authEngine.logout(req.user.id, refreshToken);
  res.json({ message: 'Logged out successfully' });
}));

// Verify Email
router.post('/auth/verify-email', asyncHandler(async (req, res) => {
  const { token } = req.body;
  const result = await authEngine.verifyEmail(token);
  res.json(result);
}));

// Change Password
router.post('/auth/change-password', authenticateToken, asyncHandler(async (req, res) => {
  const { currentPassword, newPassword } = req.body;
  await authEngine.changePassword(req.user.id, currentPassword, newPassword);
  res.json({ message: 'Password changed successfully' });
}));

// Reset Password
router.post('/auth/reset-password', asyncHandler(async (req, res) => {
  const { email } = req.body;
  const result = await authEngine.resetPassword(email);
  res.json(result);
}));

// Set New Password
router.post('/auth/set-new-password', asyncHandler(async (req, res) => {
  const { token, newPassword } = req.body;
  const result = await authEngine.setNewPassword(token, newPassword);
  res.json(result);
}));

// Get Profile
router.get('/auth/profile', authenticateToken, asyncHandler(async (req, res) => {
  const profile = await authEngine.getProfile(req.user.id);
  res.json(profile);
}));

// Update Profile
router.put('/auth/profile', authenticateToken, asyncHandler(async (req, res) => {
  const profile = await authEngine.updateProfile(req.user.id, req.body);
  res.json(profile);
}));

/**
 * Course Routes
 */

// Create Course (Instructors only)
router.post('/courses', 
  authenticateToken, 
  requireRole(['instructor', 'admin']), 
  asyncHandler(async (req, res) => {
    const course = await courseEngine.createCourse(req.user.id, req.body);
    res.status(201).json(course);
  })
);

// Get Course Details
router.get('/courses/:courseId', optionalAuth, asyncHandler(async (req, res) => {
  const { courseId } = req.params;
  const { includeContent } = req.query;
  const course = await courseEngine.getCourse(courseId, includeContent === 'true');
  res.json(course);
}));

// List Courses
router.get('/courses', optionalAuth, asyncHandler(async (req, res) => {
  const { page = 1, limit = 20, category, level, search, isPublished } = req.query;
  const filters = { category, level, search, isPublished: isPublished === 'true' };
  const courses = await courseEngine.listCourses(filters, { page: parseInt(page), limit: parseInt(limit) });
  res.json(courses);
}));

// Update Course
router.put('/courses/:courseId', 
  authenticateToken, 
  requireCourseInstructor, 
  asyncHandler(async (req, res) => {
    const { courseId } = req.params;
    const course = await courseEngine.updateCourse(courseId, req.user.id, req.body);
    res.json(course);
  })
);

// Delete Course
router.delete('/courses/:courseId', 
  authenticateToken, 
  requireCourseInstructor, 
  asyncHandler(async (req, res) => {
    const { courseId } = req.params;
    const result = await courseEngine.deleteCourse(courseId, req.user.id);
    res.json(result);
  })
);

// Publish Course
router.patch('/courses/:courseId/publish', 
  authenticateToken, 
  requireCourseInstructor, 
  asyncHandler(async (req, res) => {
    const { courseId } = req.params;
    const { isPublished = true } = req.body;
    const result = await courseEngine.publishCourse(courseId, req.user.id, isPublished);
    res.json(result);
  })
);

// Enroll in Course
router.post('/courses/:courseId/enroll', 
  authenticateToken, 
  asyncHandler(async (req, res) => {
    const { courseId } = req.params;
    const enrollment = await courseEngine.enrollInCourse(req.user.id, courseId);
    res.status(201).json(enrollment);
  })
);

// Get Student Progress
router.get('/courses/:courseId/progress', 
  authenticateToken, 
  asyncHandler(async (req, res) => {
    const { courseId } = req.params;
    const progress = await courseEngine.getStudentProgress(req.user.id, courseId);
    res.json(progress);
  })
);

/**
 * Assessment Routes
 */

// Create Assessment
router.post('/assessments', 
  authenticateToken, 
  requireRole(['instructor', 'admin']), 
  asyncHandler(async (req, res) => {
    const assessment = await assessmentEngine.createAssessment(req.user.id, req.body);
    res.status(201).json(assessment);
  })
);

// Get Assessment Details
router.get('/assessments/:assessmentId', optionalAuth, asyncHandler(async (req, res) => {
  const { assessmentId } = req.params;
  const { includeQuestions } = req.query;
  const assessment = await assessmentEngine.getAssessment(assessmentId, includeQuestions === 'true');
  res.json(assessment);
}));

// Start Assessment
router.post('/assessments/:assessmentId/start', 
  authenticateToken, 
  asyncHandler(async (req, res) => {
    const { assessmentId } = req.params;
    const attempt = await assessmentEngine.startAssessment(req.user.id, assessmentId);
    res.status(201).json(attempt);
  })
);

// Submit Assessment
router.post('/assessments/:assessmentId/submit', 
  authenticateToken, 
  asyncHandler(async (req, res) => {
    const { assessmentId } = req.params;
    const { attemptId, responses } = req.body;
    const result = await assessmentEngine.submitAssessment(req.user.id, attemptId, responses);
    res.json(result);
  })
);

// Get Student Results
router.get('/assessments/:assessmentId/results', 
  authenticateToken, 
  asyncHandler(async (req, res) => {
    const { assessmentId } = req.params;
    const results = await assessmentEngine.getStudentResults(req.user.id, assessmentId);
    res.json(results);
  })
);

// Get Assessment Analytics (Instructors only)
router.get('/assessments/:assessmentId/analytics', 
  authenticateToken, 
  requireRole(['instructor', 'admin']), 
  asyncHandler(async (req, res) => {
    const { assessmentId } = req.params;
    const analytics = await assessmentEngine.getAssessmentAnalytics(assessmentId);
    res.json(analytics);
  })
);

/**
 * AI Tutor Routes
 */

// Start AI Tutoring Session
router.post('/ai-tutor/sessions', 
  authenticateToken, 
  asyncHandler(async (req, res) => {
    const session = await aiTutorEngine.startSession(req.user.id, req.body);
    res.status(201).json(session);
  })
);

// Chat with AI Tutor
router.post('/ai-tutor/sessions/:sessionId/chat', 
  authenticateToken, 
  asyncHandler(async (req, res) => {
    const { sessionId } = req.params;
    const { message, options = {} } = req.body;
    const response = await aiTutorEngine.chat(sessionId, message, options);
    res.json(response);
  })
);

// Get Study Recommendations
router.get('/ai-tutor/recommendations', 
  authenticateToken, 
  asyncHandler(async (req, res) => {
    const recommendations = await aiTutorEngine.getStudyRecommendations(req.user.id, req.body);
    res.json(recommendations);
  })
);

// Generate Practice Questions
router.post('/ai-tutor/practice-questions', 
  authenticateToken, 
  asyncHandler(async (req, res) => {
    const { topic, difficulty = 'medium', count = 5 } = req.body;
    const questions = await aiTutorEngine.generatePracticeQuestions(req.user.id, topic, difficulty, count);
    res.json(questions);
  })
);

// Explain Concept
router.post('/ai-tutor/explain', 
  authenticateToken, 
  asyncHandler(async (req, res) => {
    const { concept, context = {} } = req.body;
    const explanation = await aiTutorEngine.explainConcept(concept, context);
    res.json(explanation);
  })
);

// Solve Step-by-Step
router.post('/ai-tutor/solve', 
  authenticateToken, 
  asyncHandler(async (req, res) => {
    const { problem, subject, problemType = 'general' } = req.body;
    const solution = await aiTutorEngine.solveStepByStep(problem, subject, problemType);
    res.json(solution);
  })
);

/**
 * Payment Routes
 */

// Create Payment Intent
router.post('/payments/create-intent', 
  authenticateToken, 
  asyncHandler(async (req, res) => {
    const { courseId, paymentMethod = 'card' } = req.body;
    const payment = await paymentEngine.createPaymentIntent(req.user.id, courseId, paymentMethod);
    res.status(201).json(payment);
  })
);

// Confirm Payment
router.post('/payments/confirm', 
  authenticateToken, 
  asyncHandler(async (req, res) => {
    const { paymentId, paymentData = {} } = req.body;
    const result = await paymentEngine.confirmPayment(paymentId, paymentData);
    res.json(result);
  })
);

// Get Payment History
router.get('/payments/history', 
  authenticateToken, 
  asyncHandler(async (req, res) => {
    const { status, courseId } = req.query;
    const filters = { status, courseId };
    const payments = await paymentEngine.getPaymentHistory(req.user.id, filters);
    res.json(payments);
  })
);

// Process Refund (Instructors/Admins only)
router.post('/payments/:paymentId/refund', 
  authenticateToken, 
  requireRole(['instructor', 'admin']), 
  asyncHandler(async (req, res) => {
    const { paymentId } = req.params;
    const { amount, reason = 'requested_by_customer' } = req.body;
    const result = await paymentEngine.processRefund(paymentId, amount, reason);
    res.json(result);
  })
);

// Get Revenue Analytics
router.get('/payments/analytics', 
  authenticateToken, 
  requireRole(['instructor', 'admin']), 
  asyncHandler(async (req, res) => {
    const { startDate, endDate, courseId } = req.query;
    const filters = { startDate, endDate, courseId };
    const analytics = await paymentEngine.getRevenueAnalytics(filters);
    res.json(analytics);
  })
);

/**
 * Content Delivery Routes
 */

// Upload Content
router.post('/content/upload', 
  authenticateToken, 
  requireRole(['instructor', 'admin']), 
  asyncHandler(async (req, res) => {
    // This would typically use multer for file uploads
    const { file, metadata } = req.body;
    const result = await contentDeliveryEngine.uploadContent(req.user.id, file, metadata);
    res.status(201).json(result);
  })
);

// Get Secure Download URL
router.get('/content/:contentId/download', 
  authenticateToken, 
  asyncHandler(async (req, res) => {
    const { contentId } = req.params;
    const { expiresIn = 3600 } = req.query;
    const downloadUrl = await contentDeliveryEngine.getSecureDownloadUrl(req.user.id, contentId, parseInt(expiresIn));
    res.json(downloadUrl);
  })
);

// Stream Video
router.get('/content/:contentId/stream', 
  authenticateToken, 
  asyncHandler(async (req, res) => {
    const { contentId } = req.params;
    const { range } = req.headers;
    const streamData = await contentDeliveryEngine.streamVideo(req.user.id, contentId, range);
    
    // Set headers for streaming
    Object.entries(streamData.headers).forEach(([key, value]) => {
      res.setHeader(key, value);
    });
    
    if (streamData.stream.pipe) {
      streamData.stream.pipe(res);
    } else {
      res.send(streamData.stream);
    }
  })
);

// Get Content List
router.get('/content/list', 
  authenticateToken, 
  requireRole(['instructor', 'admin']), 
  asyncHandler(async (req, res) => {
    const { courseId, contentType, mimetype } = req.query;
    const filters = { courseId, contentType, mimetype };
    const content = await contentDeliveryEngine.getContentList(req.user.id, filters);
    res.json(content);
  })
);

// Delete Content
router.delete('/content/:contentId', 
  authenticateToken, 
  asyncHandler(async (req, res) => {
    const { contentId } = req.params;
    const result = await contentDeliveryEngine.deleteContent(req.user.id, contentId);
    res.json(result);
  })
);

// Track Content Access
router.post('/content/:contentId/track', 
  authenticateToken, 
  asyncHandler(async (req, res) => {
    const { contentId } = req.params;
    const accessData = { ...req.body, type: 'view' };
    const result = await contentDeliveryEngine.trackAccess(req.user.id, contentId, accessData);
    res.json(result);
  })
);

/**
 * Analytics Routes
 */

// Get Content Analytics
router.get('/analytics/content/:contentId', 
  authenticateToken, 
  asyncHandler(async (req, res) => {
    const { contentId } = req.params;
    const { timeRange = '7d' } = req.query;
    const analytics = await contentDeliveryEngine.getContentAnalytics(contentId, timeRange);
    res.json(analytics);
  })
);

/**
 * Question Bank Routes
 */

// Mount question bank routes
router.use('/question-bank', require('./questionBank'));

/**
 * Certification Routes
 */

// Mount certification routes
router.use('/certification', require('./certification'));

/**
 * Live Classroom Routes
 */

// Mount live classroom routes
router.use('/live-classroom', require('./liveClassroom'));

/**
 * Gamification Routes
 */

// Mount gamification routes
router.use('/gamification', require('./gamification'));

// Mount homework routes
router.use('/homework', require('./homework'));

// Mount learning analytics routes
router.use('/learning-analytics', require('./learningAnalytics'));

// Mount attendance routes
router.use('/attendance', require('./attendance'));

// Mount communication routes
router.use('/communication', require('./communication'));

// Mount notification routes
router.use('/notification', require('./notification'));

// Mount discussion forum routes
router.use('/discussion-forum', require('./discussionForum'));

// Mount parent portal routes
router.use('/parent-portal', require('./parentPortal'));

// Mount mobile app backend routes
router.use('/mobile', require('./mobileApp'));

// Mount integration & API routes
router.use('/integrations', require('./integrationAPIs'));

// Mount admin dashboard routes
router.use('/admin', require('./adminDashboard'));

module.exports = router;