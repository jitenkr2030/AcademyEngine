/**
 * AcademyEngine - Main Server Entry Point
 * Production-grade Education Infrastructure Platform
 * 
 * @author MiniMax Agent
 * @version 1.0.0
 */

require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const compression = require('compression');
const rateLimit = require('express-rate-limit');
const { createServer } = require('http');
const { Server } = require('socket.io');
const winston = require('winston');
const path = require('path');

// Import engine modules
const authEngine = require('./engines/authEngine');
const courseEngine = require('./engines/courseEngine');
const assessmentEngine = require('./engines/assessmentEngine');
const aiTutorEngine = require('./engines/aiTutorEngine');
const paymentEngine = require('./engines/paymentEngine');
const contentDeliveryEngine = require('./engines/contentDeliveryEngine');
const questionBankEngine = require('./engines/questionBankEngine');
const certificationEngine = require('./engines/certificationEngine');
const liveClassroomEngine = require('./engines/liveClassroomEngine');
const gamificationEngine = require('./engines/gamificationEngine');
const homeworkEngine = require('./engines/homeworkEngine');
const learningAnalyticsEngine = require('./engines/learningAnalyticsEngine');
const attendanceEngine = require('./engines/attendanceEngine');
const communicationEngine = require('./engines/communicationEngine');
const notificationEngine = require('./engines/notificationEngine');
const discussionForumEngine = require('./engines/discussionForumEngine');
const parentPortalEngine = require('./engines/parentPortalEngine');
const mobileAppBackendEngine = require('./engines/mobileAppBackendEngine');
const integrationAPIsEngine = require('./engines/integrationAPIsEngine');
const adminDashboardEngine = require('./engines/adminDashboardEngine');

// Import middleware
const { authenticateToken } = require('./middleware/auth');
const { errorHandler } = require('./middleware/errorHandler');
const { logger } = require('./middleware/logger');

// Import database
const { initDatabase } = require('./config/database');
const { initRedis } = require('./config/redis');

// Import routes
const routes = require('./routes');

// Initialize Express app
const app = express();
const server = createServer(app);
const io = new Server(server, {
  cors: {
    origin: process.env.CLIENT_URL || "http://localhost:3000",
    methods: ["GET", "POST"]
  }
});

// Configure Winston Logger
const winstonLogger = winston.createLogger({
  level: 'info',
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.errors({ stack: true }),
    winston.format.json()
  ),
  defaultMeta: { service: 'academyengine' },
  transports: [
    new winston.transports.File({ filename: 'logs/error.log', level: 'error' }),
    new winston.transports.File({ filename: 'logs/combined.log' }),
    new winston.transports.Console({
      format: winston.format.simple()
    })
  ]
});

// Middleware
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      scriptSrc: ["'self'"],
      imgSrc: ["'self'", "data:", "https:"],
    },
  },
}));

app.use(compression());
app.use(cors({
  origin: process.env.CLIENT_URL || "http://localhost:3000",
  credentials: true
}));

app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Rate limiting
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100, // limit each IP to 100 requests per windowMs
  message: 'Too many requests from this IP, please try again later.'
});
app.use(limiter);

// Health check endpoint
app.get('/health', (req, res) => {
  res.status(200).json({
    status: 'OK',
    timestamp: new Date().toISOString(),
    version: process.env.npm_package_version || '1.0.0',
    uptime: process.uptime(),
    engines: [
      'Authentication',
      'Course Builder',
      'Assessment',
      'AI Tutor',
      'Payment',
      'Content Delivery',
      'Question Bank',
      'Certification',
      'Live Classroom',
      'Gamification',
      'Homework',
      'Learning Analytics',
      'Attendance',
      'Communication',
      'Notification',
      'Discussion Forum'
    ]
  });
});

// API Documentation
app.get('/api', (req, res) => {
  res.json({
    name: 'AcademyEngine API',
    version: '1.0.0',
    description: 'Education Infrastructure Platform API',
    engines: {
      auth: '/api/auth',
      courses: '/api/courses',
      assessments: '/api/assessments',
      aiTutor: '/api/ai-tutor',
      payments: '/api/payments',
      content: '/api/content',
      questionBank: '/api/question-bank',
      certification: '/api/certification',
      liveClassroom: '/api/live-classroom',
      gamification: '/api/gamification',
      homework: '/api/homework',
      learningAnalytics: '/api/learning-analytics',
      attendance: '/api/attendance',
      communication: '/api/communication',
      notification: '/api/notification',
      discussionForum: '/api/discussion-forum'
    },
    documentation: '/docs',
    websocket: '/socket.io'
  });
});

// Initialize engines
const initializeEngines = async () => {
  try {
    winstonLogger.info('🚀 Initializing AcademyEngine engines...');

    // Initialize database
    await initDatabase();
    winstonLogger.info('✅ Database initialized');

    // Initialize Redis
    await initRedis();
    winstonLogger.info('✅ Redis initialized');

    // Initialize engines
    await authEngine.initialize();
    winstonLogger.info('✅ Authentication Engine initialized');

    await courseEngine.initialize();
    winstonLogger.info('✅ Course Builder Engine initialized');

    await assessmentEngine.initialize();
    winstonLogger.info('✅ Assessment Engine initialized');

    await aiTutorEngine.initialize();
    winstonLogger.info('✅ AI Tutor Engine initialized');

    await paymentEngine.initialize();
    winstonLogger.info('✅ Payment Engine initialized');

    await contentDeliveryEngine.initialize();
    winstonLogger.info('✅ Content Delivery Engine initialized');

    await questionBankEngine.initialize();
    winstonLogger.info('✅ Question Bank Engine initialized');

    await certificationEngine.initialize();
    winstonLogger.info('✅ Certification Engine initialized');

    await liveClassroomEngine.initializeSocketHandlers(io);
    winstonLogger.info('✅ Live Classroom Engine initialized');

    await gamificationEngine.initializeDefaultData();
    winstonLogger.info('✅ Gamification Engine initialized');

    await homeworkEngine.initialize();
    winstonLogger.info('✅ Homework Engine initialized');

    await learningAnalyticsEngine.initialize();
    winstonLogger.info('✅ Learning Analytics Engine initialized');

    await attendanceEngine.initialize();
    winstonLogger.info('✅ Attendance Engine initialized');

    await communicationEngine.initialize();
    winstonLogger.info('✅ Communication Engine initialized');

    await notificationEngine.initialize();
    winstonLogger.info('✅ Notification Engine initialized');

    await discussionForumEngine.initialize();
    winstonLogger.info('✅ Discussion Forum Engine initialized');

    await parentPortalEngine.initialize();
    winstonLogger.info('✅ Parent Portal Engine initialized');

    await mobileAppBackendEngine.initialize();
    winstonLogger.info('✅ Mobile App Backend Engine initialized');

    await integrationAPIsEngine.initialize();
    winstonLogger.info('✅ Integration & APIs Engine initialized');

    await adminDashboardEngine.initialize();
    winstonLogger.info('✅ Admin Dashboard Engine initialized');

    // Set engines on app for route access
    app.set('authEngine', authEngine);
    app.set('courseEngine', courseEngine);
    app.set('assessmentEngine', assessmentEngine);
    app.set('aiTutorEngine', aiTutorEngine);
    app.set('paymentEngine', paymentEngine);
    app.set('contentDeliveryEngine', contentDeliveryEngine);
    app.set('questionBankEngine', questionBankEngine);
    app.set('certificationEngine', certificationEngine);
    app.set('liveClassroomEngine', liveClassroomEngine);
    app.set('gamificationEngine', gamificationEngine);
    app.set('homeworkEngine', homeworkEngine);
    app.set('learningAnalyticsEngine', learningAnalyticsEngine);
    app.set('attendanceEngine', attendanceEngine);
    app.set('communicationEngine', communicationEngine);
    app.set('notificationEngine', notificationEngine);
    app.set('discussionForumEngine', discussionForumEngine);

    // Set database pools for new engines
    const { getPool } = require('./config/database');
    const pool = getPool();
    
    homeworkEngine.setDatabasePool(pool);
    learningAnalyticsEngine.setDatabasePool(pool);
    attendanceEngine.setDatabasePool(pool);
    communicationEngine.setDatabasePool(pool);
    notificationEngine.setDatabasePool(pool);
    discussionForumEngine.setDatabasePool(pool);

    winstonLogger.info('🎉 All engines initialized successfully!');
  } catch (error) {
    winstonLogger.error('❌ Engine initialization failed:', error);
    process.exit(1);
  }
};

// Socket.IO for real-time features
// Live Classroom Engine will handle all real-time functionality
liveClassroomEngine.initializeSocketHandlers(io);

// Mount API routes
app.use('/api', routes);

// Error handling middleware
app.use(errorHandler);

// 404 handler
app.use('*', (req, res) => {
  res.status(404).json({
    error: 'Not Found',
    message: 'The requested resource was not found',
    path: req.originalUrl
  });
});

// Graceful shutdown
process.on('SIGTERM', () => {
  winstonLogger.info('SIGTERM received. Shutting down gracefully...');
  server.close(() => {
    winstonLogger.info('Process terminated');
    process.exit(0);
  });
});

process.on('SIGINT', () => {
  winstonLogger.info('SIGINT received. Shutting down gracefully...');
  server.close(() => {
    winstonLogger.info('Process terminated');
    process.exit(0);
  });
});

// Start server
const PORT = process.env.PORT || 3000;

server.listen(PORT, async () => {
  winstonLogger.info(`🚀 AcademyEngine server running on port ${PORT}`);
  winstonLogger.info(`📚 API Documentation: http://localhost:${PORT}/api`);
  winstonLogger.info(`🏥 Health Check: http://localhost:${PORT}/health`);
  
  await initializeEngines();
  
  winstonLogger.info('🎓 AcademyEngine is ready for production!');
});

// Export for testing
module.exports = { app, server, io };