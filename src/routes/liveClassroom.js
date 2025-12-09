const express = require('express');
const router = express.Router();
const LiveClassroomEngine = require('../engines/liveClassroomEngine');
const { requireAuth, requireRole, requirePermission } = require('../middleware/auth');

// Create a live classroom session
router.post('/sessions', requireAuth, requireRole(['instructor', 'admin', 'super_admin']), async (req, res) => {
  try {
    const sessionData = {
      ...req.body,
      instructorId: req.user.id
    };
    
    const session = await LiveClassroomEngine.createSession(sessionData);
    res.status(201).json({
      success: true,
      data: session
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: error.message
    });
  }
});

// Get live classroom sessions
router.get('/sessions', requireAuth, async (req, res) => {
  try {
    const { 
      courseId, instructorId, status, dateFrom, dateTo,
      page = 1, limit = 20 
    } = req.query;

    const filters = {
      courseId,
      instructorId,
      status,
      dateFrom,
      dateTo
    };

    // Students can only see sessions for their enrolled courses
    if (req.user.role === 'student') {
      // Add course enrollment check here if needed
    }

    const result = await LiveClassroomEngine.getSessions(filters, parseInt(page), parseInt(limit));
    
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

// Join a live classroom session
router.post('/sessions/:id/join', requireAuth, async (req, res) => {
  try {
    const { role = 'participant' } = req.body;
    
    const participant = await LiveClassroomEngine.joinSession(req.params.id, req.user.id, role);
    
    res.json({
      success: true,
      data: participant,
      message: 'Successfully joined the session'
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: error.message
    });
  }
});

// Leave a live classroom session
router.post('/sessions/:id/leave', requireAuth, async (req, res) => {
  try {
    const participant = await LiveClassroomEngine.leaveSession(req.params.id, req.user.id);
    
    res.json({
      success: true,
      data: participant,
      message: 'Successfully left the session'
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: error.message
    });
  }
});

// Send chat message in a session
router.post('/sessions/:id/messages', requireAuth, async (req, res) => {
  try {
    const { message, messageType = 'text' } = req.body;
    
    if (!message || message.trim().length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Message content is required'
      });
    }

    const chatMessage = await LiveClassroomEngine.sendMessage(
      req.params.id, 
      req.user.id, 
      message.trim(), 
      messageType
    );
    
    res.status(201).json({
      success: true,
      data: chatMessage
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: error.message
    });
  }
});

// Get chat messages for a session
router.get('/sessions/:id/messages', requireAuth, async (req, res) => {
  try {
    const { page = 1, limit = 50 } = req.query;
    
    const result = await LiveClassroomEngine.getMessages(
      req.params.id, 
      parseInt(page), 
      parseInt(limit)
    );
    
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

// Create a poll in a session
router.post('/sessions/:id/polls', requireAuth, requireRole(['instructor', 'admin', 'super_admin']), async (req, res) => {
  try {
    const { question, options, allowMultiple = false, duration = 60, anonymous = false } = req.body;
    
    if (!question || !options || !Array.isArray(options) || options.length < 2) {
      return res.status(400).json({
        success: false,
        message: 'Question and at least 2 options are required'
      });
    }

    const pollData = {
      question,
      options,
      allowMultiple,
      duration,
      anonymous
    };
    
    const poll = await LiveClassroomEngine.createPoll(req.params.id, req.user.id, pollData);
    
    res.status(201).json({
      success: true,
      data: poll
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: error.message
    });
  }
});

// Vote on a poll
router.post('/polls/:id/vote', requireAuth, async (req, res) => {
  try {
    const { selectedOptions } = req.body;
    
    if (!selectedOptions || !Array.isArray(selectedOptions) || selectedOptions.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Selected options are required'
      });
    }

    const result = await LiveClassroomEngine.votePoll(req.params.id, req.user.id, selectedOptions);
    
    res.json({
      success: true,
      data: result,
      message: 'Vote recorded successfully'
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: error.message
    });
  }
});

// Get poll results
router.get('/polls/:id/results', requireAuth, async (req, res) => {
  try {
    const results = await LiveClassroomEngine.getPollResults(req.params.id);
    
    res.json({
      success: true,
      data: results
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Record attendance for a session
router.post('/sessions/:id/attendance', requireAuth, async (req, res) => {
  try {
    const { status = 'present' } = req.body;
    
    const attendance = await LiveClassroomEngine.recordAttendance(req.params.id, req.user.id, status);
    
    res.status(201).json({
      success: true,
      data: attendance
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: error.message
    });
  }
});

// Get session statistics
router.get('/sessions/:id/stats', requireAuth, async (req, res) => {
  try {
    const stats = await LiveClassroomEngine.getSessionStats(req.params.id);
    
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

// Update session
router.put('/sessions/:id', requireAuth, requireRole(['instructor', 'admin', 'super_admin']), async (req, res) => {
  try {
    const session = await LiveClassroomEngine.updateSession(req.params.id, req.body);
    
    res.json({
      success: true,
      data: session
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: error.message
    });
  }
});

// End a session
router.post('/sessions/:id/end', requireAuth, requireRole(['instructor', 'admin', 'super_admin']), async (req, res) => {
  try {
    const session = await LiveClassroomEngine.endSession(req.params.id, req.user.id);
    
    res.json({
      success: true,
      data: session,
      message: 'Session ended successfully'
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: error.message
    });
  }
});

// Get session recordings
router.get('/sessions/:id/recordings', requireAuth, async (req, res) => {
  try {
    const recordings = await LiveClassroomEngine.getRecordings(req.params.id);
    
    res.json({
      success: true,
      data: recordings
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Start recording
router.post('/sessions/:id/recordings', requireAuth, requireRole(['instructor', 'admin', 'super_admin']), async (req, res) => {
  try {
    const { recordingUrl, duration, fileSize } = req.body;
    
    if (!recordingUrl) {
      return res.status(400).json({
        success: false,
        message: 'Recording URL is required'
      });
    }

    const recordingData = {
      recordingUrl,
      duration,
      fileSize
    };
    
    const recording = await LiveClassroomEngine.startRecording(req.params.id, req.user.id, recordingData);
    
    res.status(201).json({
      success: true,
      data: recording
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: error.message
    });
  }
});

// Get upcoming sessions for a user
router.get('/upcoming', requireAuth, async (req, res) => {
  try {
    const { limit = 10 } = req.query;
    const sessions = await LiveClassroomEngine.getUpcomingSessions(req.user.id, parseInt(limit));
    
    res.json({
      success: true,
      data: sessions
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

module.exports = router;