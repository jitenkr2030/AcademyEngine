const { Pool } = require('pg');
const { Server } = require('socket.io');
const jwt = require('jsonwebtoken');

// Initialize database connection
const pool = new Pool({
  connectionString: process.env.DATABASE_URL
});

class LiveClassroomEngine {
  // Create a live classroom session
  static async createSession(sessionData) {
    const {
      title,
      description,
      courseId,
      instructorId,
      scheduledStart,
      scheduledEnd,
      maxParticipants,
      isRecorded = false,
      recordingSettings = {},
      features = {},
      settings = {}
    } = sessionData;

    const client = await pool.connect();
    
    try {
      await client.query('BEGIN');

      const query = `
        INSERT INTO live_classroom_sessions (
          title, description, course_id, instructor_id,
          scheduled_start, scheduled_end, max_participants,
          is_recorded, recording_settings, features, settings,
          status, created_at, updated_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, NOW(), NOW())
        RETURNING *;
      `;

      const values = [
        title, description, courseId, instructorId,
        scheduledStart, scheduledEnd, maxParticipants,
        isRecorded, recordingSettings, features, settings,
        'scheduled'
      ];

      const result = await client.query(query, values);
      
      await client.query('COMMIT');
      return result.rows[0];
    } catch (error) {
      await client.query('ROLLBACK');
      throw new Error(`Failed to create live classroom session: ${error.message}`);
    } finally {
      client.release();
    }
  }

  // Get live classroom sessions
  static async getSessions(filters = {}, page = 1, limit = 20) {
    const offset = (page - 1) * limit;
    let query = `
      SELECT lcs.*, 
             u.name as instructor_name, u.email as instructor_email,
             c.title as course_title,
             COUNT(lcp.id) as participant_count
      FROM live_classroom_sessions lcs
      LEFT JOIN users u ON lcs.instructor_id = u.id
      LEFT JOIN courses c ON lcs.course_id = c.id
      LEFT JOIN live_classroom_participants lcp ON lcs.id = lcp.session_id
      WHERE 1=1
    `;
    
    const values = [];
    let paramCount = 1;

    // Apply filters
    if (filters.courseId) {
      query += ` AND lcs.course_id = $${paramCount}`;
      values.push(filters.courseId);
      paramCount++;
    }

    if (filters.instructorId) {
      query += ` AND lcs.instructor_id = $${paramCount}`;
      values.push(filters.instructorId);
      paramCount++;
    }

    if (filters.status) {
      query += ` AND lcs.status = $${paramCount}`;
      values.push(filters.status);
      paramCount++;
    }

    if (filters.dateFrom) {
      query += ` AND lcs.scheduled_start >= $${paramCount}`;
      values.push(filters.dateFrom);
      paramCount++;
    }

    if (filters.dateTo) {
      query += ` AND lcs.scheduled_start <= $${paramCount}`;
      values.push(filters.dateTo);
      paramCount++;
    }

    // Group by session to avoid duplicate counting
    query += ` GROUP BY lcs.id, u.name, u.email, c.title`;
    
    // Add ordering and pagination
    query += ` ORDER BY lcs.scheduled_start DESC LIMIT $${paramCount} OFFSET $${paramCount + 1}`;
    values.push(limit, offset);

    const result = await pool.query(query, values);
    
    // Get total count for pagination
    const countQuery = query.replace(/SELECT lcs\.\*.*?FROM live_classroom_sessions lcs/, 'SELECT COUNT(DISTINCT lcs.id) FROM live_classroom_sessions lcs')
                           .replace(/LEFT JOIN.*?GROUP BY.*?ORDER BY.*?LIMIT.*?OFFSET.*?/, '');
    
    const countResult = await pool.query(countQuery, values.slice(0, -2)); // Remove limit and offset
    const total = parseInt(countResult.rows[0].count);

    return {
      sessions: result.rows,
      pagination: {
        page,
        limit,
        total,
        pages: Math.ceil(total / limit)
      }
    };
  }

  // Join a live classroom session
  static async joinSession(sessionId, userId, role = 'participant') {
    const client = await pool.connect();
    
    try {
      await client.query('BEGIN');

      // Check if session exists and is active
      const sessionQuery = 'SELECT * FROM live_classroom_sessions WHERE id = $1;';
      const sessionResult = await client.query(sessionQuery, [sessionId]);

      if (sessionResult.rows.length === 0) {
        throw new Error('Live classroom session not found');
      }

      const session = sessionResult.rows[0];

      // Check if session is active
      const now = new Date();
      const sessionStart = new Date(session.scheduled_start);
      const sessionEnd = new Date(session.scheduled_end);

      if (now < sessionStart || now > sessionEnd) {
        throw new Error('Session is not currently active');
      }

      // Check participant limit
      const participantCountQuery = `
        SELECT COUNT(*) as count 
        FROM live_classroom_participants 
        WHERE session_id = $1 AND status = 'joined';
      `;
      
      const participantCountResult = await client.query(participantCountQuery, [sessionId]);
      const currentCount = parseInt(participantCountResult.rows[0].count);

      if (currentCount >= session.max_participants && role === 'participant') {
        throw new Error('Session is at maximum capacity');
      }

      // Check if user is already joined
      const existingParticipantQuery = `
        SELECT * FROM live_classroom_participants 
        WHERE session_id = $1 AND user_id = $2;
      `;
      
      const existingResult = await client.query(existingParticipantQuery, [sessionId, userId]);

      let participant;
      if (existingResult.rows.length > 0) {
        // Update existing participant
        const updateQuery = `
          UPDATE live_classroom_participants 
          SET status = 'joined', joined_at = NOW(), left_at = NULL
          WHERE session_id = $1 AND user_id = $2
          RETURNING *;
        `;
        
        const updateResult = await client.query(updateQuery, [sessionId, userId]);
        participant = updateResult.rows[0];
      } else {
        // Add new participant
        const insertQuery = `
          INSERT INTO live_classroom_participants (
            session_id, user_id, role, status, joined_at, created_at
          ) VALUES ($1, $2, $3, $4, NOW(), NOW())
          RETURNING *;
        `;
        
        const insertResult = await client.query(insertQuery, [sessionId, userId, role, 'joined']);
        participant = insertResult.rows[0];
      }

      // Update session status to active if it was scheduled
      if (session.status === 'scheduled') {
        await client.query(
          'UPDATE live_classroom_sessions SET status = $1, actual_start = NOW() WHERE id = $2',
          ['active', sessionId]
        );
      }

      await client.query('COMMIT');
      return participant;
    } catch (error) {
      await client.query('ROLLBACK');
      throw new Error(`Failed to join session: ${error.message}`);
    } finally {
      client.release();
    }
  }

  // Leave a live classroom session
  static async leaveSession(sessionId, userId) {
    const client = await pool.connect();
    
    try {
      await client.query('BEGIN');

      const query = `
        UPDATE live_classroom_participants 
        SET status = 'left', left_at = NOW()
        WHERE session_id = $1 AND user_id = $2 AND status = 'joined'
        RETURNING *;
      `;

      const result = await client.query(query, [sessionId, userId]);
      
      if (result.rows.length === 0) {
        throw new Error('User is not currently in the session');
      }

      // Check if session should be ended (no more active participants)
      const activeParticipantsQuery = `
        SELECT COUNT(*) as count 
        FROM live_classroom_participants 
        WHERE session_id = $1 AND status = 'joined';
      `;
      
      const activeParticipantsResult = await client.query(activeParticipantsQuery, [sessionId]);
      const activeCount = parseInt(activeParticipantsResult.rows[0].count);

      if (activeCount === 0) {
        // End the session
        await client.query(
          'UPDATE live_classroom_sessions SET status = $1, actual_end = NOW() WHERE id = $2',
          ['ended', sessionId]
        );
      }

      await client.query('COMMIT');
      return result.rows[0];
    } catch (error) {
      await client.query('ROLLBACK');
      throw new Error(`Failed to leave session: ${error.message}`);
    } finally {
      client.release();
    }
  }

  // Send chat message in a session
  static async sendMessage(sessionId, userId, message, messageType = 'text') {
    const client = await pool.connect();
    
    try {
      await client.query('BEGIN');

      // Verify user is in the session
      const participantQuery = `
        SELECT * FROM live_classroom_participants 
        WHERE session_id = $1 AND user_id = $2 AND status = 'joined';
      `;
      
      const participantResult = await client.query(participantQuery, [sessionId, userId]);
      
      if (participantResult.rows.length === 0) {
        throw new Error('User is not currently in the session');
      }

      // Insert message
      const insertQuery = `
        INSERT INTO live_classroom_messages (
          session_id, user_id, message, message_type, sent_at
        ) VALUES ($1, $2, $3, $4, NOW())
        RETURNING *;
      `;

      const result = await client.query(insertQuery, [sessionId, userId, message, messageType]);

      await client.query('COMMIT');
      return result.rows[0];
    } catch (error) {
      await client.query('ROLLBACK');
      throw new Error(`Failed to send message: ${error.message}`);
    } finally {
      client.release();
    }
  }

  // Get chat messages for a session
  static async getMessages(sessionId, page = 1, limit = 50) {
    const offset = (page - 1) * limit;
    
    const query = `
      SELECT lcm.*, u.name as user_name, u.role as user_role
      FROM live_classroom_messages lcm
      LEFT JOIN users u ON lcm.user_id = u.id
      WHERE lcm.session_id = $1
      ORDER BY lcm.sent_at DESC
      LIMIT $2 OFFSET $3;
    `;

    const result = await pool.query(query, [sessionId, limit, offset]);
    
    // Get total count for pagination
    const countQuery = `
      SELECT COUNT(*) as total
      FROM live_classroom_messages
      WHERE session_id = $1;
    `;

    const countResult = await pool.query(countQuery, [sessionId]);
    const total = parseInt(countResult.rows[0].total);

    return {
      messages: result.rows.reverse(), // Reverse to get chronological order
      pagination: {
        page,
        limit,
        total,
        pages: Math.ceil(total / limit)
      }
    };
  }

  // Create a poll in a session
  static async createPoll(sessionId, instructorId, pollData) {
    const {
      question,
      options,
      allowMultiple = false,
      duration = 60, // seconds
      anonymous = false
    } = pollData;

    const client = await pool.connect();
    
    try {
      await client.query('BEGIN');

      // Verify instructor permissions
      const sessionQuery = `
        SELECT * FROM live_classroom_sessions 
        WHERE id = $1 AND instructor_id = $2;
      `;
      
      const sessionResult = await client.query(sessionQuery, [sessionId, instructorId]);
      
      if (sessionResult.rows.length === 0) {
        throw new Error('Session not found or unauthorized');
      }

      // Create poll
      const insertQuery = `
        INSERT INTO live_classroom_polls (
          session_id, question, options, allow_multiple, duration,
          anonymous, created_by, created_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())
        RETURNING *;
      `;

      const result = await client.query(insertQuery, [
        sessionId, question, options, allowMultiple, duration, anonymous, instructorId
      ]);

      await client.query('COMMIT');
      return result.rows[0];
    } catch (error) {
      await client.query('ROLLBACK');
      throw new Error(`Failed to create poll: ${error.message}`);
    } finally {
      client.release();
    }
  }

  // Vote on a poll
  static async votePoll(pollId, userId, selectedOptions) {
    const client = await pool.connect();
    
    try {
      await client.query('BEGIN');

      // Check if poll exists and is active
      const pollQuery = `
        SELECT * FROM live_classroom_polls 
        WHERE id = $1 AND status = 'active';
      `;
      
      const pollResult = await client.query(pollQuery, [pollId]);
      
      if (pollResult.rows.length === 0) {
        throw new Error('Poll not found or inactive');
      }

      // Remove previous votes from this user
      await client.query(
        'DELETE FROM live_classroom_poll_votes WHERE poll_id = $1 AND user_id = $2',
        [pollId, userId]
      );

      // Add new votes
      for (const option of selectedOptions) {
        await client.query(
          'INSERT INTO live_classroom_poll_votes (poll_id, user_id, selected_option, voted_at) VALUES ($1, $2, $3, NOW())',
          [pollId, userId, option]
        );
      }

      await client.query('COMMIT');
      return { success: true, votes: selectedOptions.length };
    } catch (error) {
      await client.query('ROLLBACK');
      throw new Error(`Failed to vote on poll: ${error.message}`);
    } finally {
      client.release();
    }
  }

  // Get poll results
  static async getPollResults(pollId) {
    const query = `
      SELECT 
        lcpv.selected_option,
        COUNT(*) as vote_count,
        ROUND(COUNT(*) * 100.0 / (SELECT COUNT(*) FROM live_classroom_poll_votes WHERE poll_id = $1), 2) as percentage
      FROM live_classroom_poll_votes lcpv
      WHERE lcpv.poll_id = $1
      GROUP BY lcpv.selected_option
      ORDER BY vote_count DESC;
    `;

    const result = await pool.query(query, [pollId]);
    return result.rows;
  }

  // Record attendance for a session
  static async recordAttendance(sessionId, userId, status = 'present') {
    const client = await pool.connect();
    
    try {
      await client.query('BEGIN');

      // Check if user is enrolled in the course
      const enrollmentQuery = `
        SELECT * FROM enrollments 
        WHERE student_id = $1 AND course_id = (
          SELECT course_id FROM live_classroom_sessions WHERE id = $2
        ) AND status = 'active';
      `;
      
      const enrollmentResult = await client.query(enrollmentQuery, [userId, sessionId]);
      
      if (enrollmentResult.rows.length === 0) {
        throw new Error('User is not enrolled in this course');
      }

      // Insert or update attendance record
      const upsertQuery = `
        INSERT INTO live_classroom_attendance (
          session_id, user_id, status, recorded_at
        ) VALUES ($1, $2, $3, NOW())
        ON CONFLICT (session_id, user_id)
        DO UPDATE SET status = $3, recorded_at = NOW()
        RETURNING *;
      `;

      const result = await client.query(upsertQuery, [sessionId, userId, status]);

      await client.query('COMMIT');
      return result.rows[0];
    } catch (error) {
      await client.query('ROLLBACK');
      throw new Error(`Failed to record attendance: ${error.message}`);
    } finally {
      client.release();
    }
  }

  // Get session statistics
  static async getSessionStats(sessionId) {
    const client = await pool.connect();
    
    try {
      // Get basic session info
      const sessionQuery = `
        SELECT lcs.*, u.name as instructor_name
        FROM live_classroom_sessions lcs
        LEFT JOIN users u ON lcs.instructor_id = u.id
        WHERE lcs.id = $1;
      `;
      
      const sessionResult = await client.query(sessionQuery, [sessionId]);
      
      if (sessionResult.rows.length === 0) {
        throw new Error('Session not found');
      }

      const session = sessionResult.rows[0];

      // Get participant statistics
      const participantQuery = `
        SELECT 
          COUNT(*) as total_participants,
          COUNT(CASE WHEN status = 'joined' THEN 1 END) as active_participants,
          COUNT(CASE WHEN role = 'instructor' THEN 1 END) as instructors,
          COUNT(CASE WHEN role = 'participant' THEN 1 END) as students
        FROM live_classroom_participants
        WHERE session_id = $1;
      `;
      
      const participantResult = await client.query(participantQuery, [sessionId]);

      // Get message count
      const messageQuery = `
        SELECT COUNT(*) as message_count
        FROM live_classroom_messages
        WHERE session_id = $1;
      `;
      
      const messageResult = await client.query(messageQuery, [sessionId]);

      // Get poll count
      const pollQuery = `
        SELECT COUNT(*) as poll_count
        FROM live_classroom_polls
        WHERE session_id = $1;
      `;
      
      const pollResult = await client.query(pollQuery, [sessionId]);

      // Get attendance count
      const attendanceQuery = `
        SELECT COUNT(*) as attendance_count
        FROM live_classroom_attendance
        WHERE session_id = $1 AND status = 'present';
      `;
      
      const attendanceResult = await client.query(attendanceQuery, [sessionId]);

      return {
        session,
        participants: participantResult.rows[0],
        messageCount: parseInt(messageResult.rows[0].message_count),
        pollCount: parseInt(pollResult.rows[0].poll_count),
        attendanceCount: parseInt(attendanceResult.rows[0].attendance_count)
      };
    } finally {
      client.release();
    }
  }

  // Update session
  static async updateSession(sessionId, updates) {
    const client = await pool.connect();
    
    try {
      await client.query('BEGIN');

      const allowedFields = [
        'title', 'description', 'scheduled_start', 'scheduled_end',
        'max_participants', 'is_recorded', 'recording_settings', 
        'features', 'settings'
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
      values.push(sessionId);

      const query = `
        UPDATE live_classroom_sessions 
        SET ${setClause.join(', ')}
        WHERE id = $${paramCount}
        RETURNING *;
      `;

      const result = await client.query(query, values);
      
      if (result.rows.length === 0) {
        throw new Error('Session not found');
      }

      await client.query('COMMIT');
      return result.rows[0];
    } catch (error) {
      await client.query('ROLLBACK');
      throw new Error(`Failed to update session: ${error.message}`);
    } finally {
      client.release();
    }
  }

  // End a session
  static async endSession(sessionId, instructorId) {
    const client = await pool.connect();
    
    try {
      await client.query('BEGIN');

      // Verify instructor permissions
      const sessionQuery = `
        UPDATE live_classroom_sessions 
        SET status = 'ended', actual_end = NOW(), updated_at = NOW()
        WHERE id = $1 AND instructor_id = $2
        RETURNING *;
      `;
      
      const result = await client.query(sessionQuery, [sessionId, instructorId]);
      
      if (result.rows.length === 0) {
        throw new Error('Session not found or unauthorized');
      }

      // Mark all active participants as left
      await client.query(
        'UPDATE live_classroom_participants SET status = $1, left_at = NOW() WHERE session_id = $2 AND status = $3',
        ['left', sessionId, 'joined']
      );

      await client.query('COMMIT');
      return result.rows[0];
    } catch (error) {
      await client.query('ROLLBACK');
      throw new Error(`Failed to end session: ${error.message}`);
    } finally {
      client.release();
    }
  }

  // Get session recordings
  static async getRecordings(sessionId) {
    const query = `
      SELECT * FROM live_classroom_recordings
      WHERE session_id = $1
      ORDER BY created_at DESC;
    `;

    const result = await pool.query(query, [sessionId]);
    return result.rows;
  }

  // Start recording
  static async startRecording(sessionId, instructorId, recordingData) {
    const client = await pool.connect();
    
    try {
      await client.query('BEGIN');

      // Verify instructor permissions and session status
      const sessionQuery = `
        SELECT * FROM live_classroom_sessions 
        WHERE id = $1 AND instructor_id = $2 AND status IN ('active', 'scheduled');
      `;
      
      const sessionResult = await client.query(sessionQuery, [sessionId, instructorId]);
      
      if (sessionResult.rows.length === 0) {
        throw new Error('Session not found, unauthorized, or already ended');
      }

      // Create recording record
      const insertQuery = `
        INSERT INTO live_classroom_recordings (
          session_id, recording_url, duration, file_size,
          status, created_at
        ) VALUES ($1, $2, $3, $4, $5, NOW())
        RETURNING *;
      `;

      const { recordingUrl, duration, fileSize } = recordingData;
      
      const result = await client.query(insertQuery, [
        sessionId, recordingUrl, duration, fileSize, 'processing'
      ]);

      await client.query('COMMIT');
      return result.rows[0];
    } catch (error) {
      await client.query('ROLLBACK');
      throw new Error(`Failed to start recording: ${error.message}`);
    } finally {
      client.release();
    }
  }

  // Get upcoming sessions for a user
  static async getUpcomingSessions(userId, limit = 10) {
    const query = `
      SELECT lcs.*, u.name as instructor_name, c.title as course_title,
             COUNT(lcp.id) as participant_count
      FROM live_classroom_sessions lcs
      LEFT JOIN users u ON lcs.instructor_id = u.id
      LEFT JOIN courses c ON lcs.course_id = c.id
      LEFT JOIN live_classroom_participants lcp ON lcs.id = lcp.session_id
      LEFT JOIN enrollments e ON c.id = e.course_id AND e.student_id = $1
      WHERE lcs.status = 'scheduled' 
        AND lcs.scheduled_start > NOW()
        AND (e.student_id = $1 OR lcs.instructor_id = $1)
      GROUP BY lcs.id, u.name, c.title
      ORDER BY lcs.scheduled_start ASC
      LIMIT $2;
    `;

    const result = await pool.query(query, [userId, limit]);
    return result.rows;
  }

  // Initialize WebSocket handlers for real-time features
  static initializeSocketHandlers(io) {
    io.on('connection', (socket) => {
      console.log('User connected:', socket.id);

      // Join session room
      socket.on('join-session', async (data) => {
        try {
          const { sessionId, userId, token } = data;
          
          // Verify JWT token
          const decoded = jwt.verify(token, process.env.JWT_SECRET);
          if (decoded.id !== userId) {
            throw new Error('Token mismatch');
          }

          // Join the session room
          socket.join(`session-${sessionId}`);
          
          // Join session in database
          await LiveClassroomEngine.joinSession(sessionId, userId);
          
          // Notify other participants
          socket.to(`session-${sessionId}`).emit('user-joined', {
            userId,
            timestamp: new Date().toISOString()
          });

          socket.emit('joined-session', { sessionId });
        } catch (error) {
          socket.emit('error', { message: error.message });
        }
      });

      // Leave session room
      socket.on('leave-session', async (data) => {
        try {
          const { sessionId, userId } = data;
          
          // Leave the session room
          socket.leave(`session-${sessionId}`);
          
          // Leave session in database
          await LiveClassroomEngine.leaveSession(sessionId, userId);
          
          // Notify other participants
          socket.to(`session-${sessionId}`).emit('user-left', {
            userId,
            timestamp: new Date().toISOString()
          });

          socket.emit('left-session', { sessionId });
        } catch (error) {
          socket.emit('error', { message: error.message });
        }
      });

      // Handle chat messages
      socket.on('send-message', async (data) => {
        try {
          const { sessionId, userId, message, messageType = 'text' } = data;
          
          // Send message to database
          const savedMessage = await LiveClassroomEngine.sendMessage(
            sessionId, userId, message, messageType
          );
          
          // Broadcast to all participants in the session
          io.to(`session-${sessionId}`).emit('new-message', savedMessage);
        } catch (error) {
          socket.emit('error', { message: error.message });
        }
      });

      // Handle poll creation
      socket.on('create-poll', async (data) => {
        try {
          const { sessionId, instructorId, pollData } = data;
          
          // Create poll in database
          const poll = await LiveClassroomEngine.createPoll(
            sessionId, instructorId, pollData
          );
          
          // Broadcast poll to all participants
          io.to(`session-${sessionId}`).emit('new-poll', poll);
        } catch (error) {
          socket.emit('error', { message: error.message });
        }
      });

      // Handle poll voting
      socket.on('vote-poll', async (data) => {
        try {
          const { pollId, userId, selectedOptions } = data;
          
          // Vote in database
          await LiveClassroomEngine.votePoll(pollId, userId, selectedOptions);
          
          // Get updated results
          const results = await LiveClassroomEngine.getPollResults(pollId);
          
          // Broadcast results (you might want to find the session ID from poll)
          socket.emit('poll-voted', { pollId, results });
        } catch (error) {
          socket.emit('error', { message: error.message });
        }
      });

      // Handle disconnection
      socket.on('disconnect', () => {
        console.log('User disconnected:', socket.id);
      });
    });
  }
}

module.exports = LiveClassroomEngine;