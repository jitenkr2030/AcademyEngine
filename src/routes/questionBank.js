const express = require('express');
const router = express.Router();
const QuestionBankEngine = require('../engines/questionBankEngine');
const { requireAuth, requireRole, requirePermission } = require('../middleware/auth');
const multer = require('multer');

// Configure multer for file uploads
const upload = multer({ dest: 'uploads/' });

// Create a new question
router.post('/questions', requireAuth, requireRole(['instructor', 'admin', 'super_admin']), async (req, res) => {
  try {
    const questionData = {
      ...req.body,
      createdBy: req.user.id
    };
    
    const question = await QuestionBankEngine.createQuestion(questionData);
    res.status(201).json({
      success: true,
      data: question
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: error.message
    });
  }
});

// Get questions with filtering and pagination
router.get('/questions', requireAuth, async (req, res) => {
  try {
    const { 
      subject, topic, difficulty, questionType, courseId, search,
      page = 1, limit = 20 
    } = req.query;

    const filters = {
      subject,
      topic,
      difficulty,
      questionType,
      courseId,
      search
    };

    const result = await QuestionBankEngine.getQuestions(filters, parseInt(page), parseInt(limit));
    
    res.json({
      success: true,
      data: result
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Get question by ID
router.get('/questions/:id', requireAuth, async (req, res) => {
  try {
    const question = await QuestionBankEngine.getQuestionById(req.params.id);
    
    if (!question) {
      return res.status(404).json({
        success: false,
        message: 'Question not found'
      });
    }

    res.json({
      success: true,
      data: question
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Update a question
router.put('/questions/:id', requireAuth, requireRole(['instructor', 'admin', 'super_admin']), async (req, res) => {
  try {
    const question = await QuestionBankEngine.updateQuestion(req.params.id, req.body);
    
    res.json({
      success: true,
      data: question
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: error.message
    });
  }
});

// Delete a question
router.delete('/questions/:id', requireAuth, requireRole(['instructor', 'admin', 'super_admin']), async (req, res) => {
  try {
    const question = await QuestionBankEngine.deleteQuestion(req.params.id);
    
    res.json({
      success: true,
      data: question,
      message: 'Question deleted successfully'
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: error.message
    });
  }
});

// Import questions from CSV/Excel file
router.post('/import', requireAuth, requireRole(['instructor', 'admin', 'super_admin']), upload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: 'No file uploaded'
      });
    }

    const { courseId } = req.body;
    const result = await QuestionBankEngine.importQuestions(
      req.file.path, 
      req.user.id, 
      courseId
    );

    res.json({
      success: true,
      data: result
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: error.message
    });
  }
});

// Export questions to Excel
router.get('/export', requireAuth, requireRole(['instructor', 'admin', 'super_admin']), async (req, res) => {
  try {
    const { subject, topic, difficulty, questionType, courseId } = req.query;

    const filters = {
      subject,
      topic,
      difficulty,
      questionType,
      courseId
    };

    const filePath = await QuestionBankEngine.exportQuestions(filters, 'excel');
    
    res.download(filePath);
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Search questions with advanced filters
router.post('/search', requireAuth, async (req, res) => {
  try {
    const result = await QuestionBankEngine.searchQuestions(req.body);
    
    res.json({
      success: true,
      data: result
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Get question statistics
router.get('/stats', requireAuth, requireRole(['instructor', 'admin', 'super_admin']), async (req, res) => {
  try {
    const { courseId, subject } = req.query;
    
    const filters = { courseId, subject };
    const stats = await QuestionBankEngine.getQuestionStats(filters);
    
    res.json({
      success: true,
      data: stats
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Get popular topics
router.get('/topics/popular', requireAuth, async (req, res) => {
  try {
    const { limit = 10 } = req.query;
    const topics = await QuestionBankEngine.getPopularTopics(parseInt(limit));
    
    res.json({
      success: true,
      data: topics
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Bulk update questions
router.put('/bulk-update', requireAuth, requireRole(['instructor', 'admin', 'super_admin']), async (req, res) => {
  try {
    const { questionIds, updates } = req.body;
    
    if (!questionIds || !Array.isArray(questionIds) || questionIds.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Question IDs array is required'
      });
    }

    const result = await QuestionBankEngine.bulkUpdateQuestions(questionIds, updates);
    
    res.json({
      success: true,
      data: result,
      message: `${result.length} questions updated successfully`
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: error.message
    });
  }
});

// Clone a question
router.post('/questions/:id/clone', requireAuth, requireRole(['instructor', 'admin', 'super_admin']), async (req, res) => {
  try {
    const clonedQuestion = await QuestionBankEngine.cloneQuestion(req.params.id, req.user.id);
    
    res.status(201).json({
      success: true,
      data: clonedQuestion,
      message: 'Question cloned successfully'
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: error.message
    });
  }
});

module.exports = router;