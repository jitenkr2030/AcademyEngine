/**
 * Database Configuration
 * PostgreSQL + Redis setup for AcademyEngine
 */

const { Pool } = require('pg');
const Redis = require('redis');
const knex = require('knex');

// PostgreSQL Configuration
const pgConfig = {
  host: process.env.DB_HOST || 'localhost',
  port: process.env.DB_PORT || 5432,
  database: process.env.DB_NAME || 'academyengine',
  user: process.env.DB_USER || 'postgres',
  password: process.env.DB_PASSWORD || 'password',
  max: 20,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 2000,
};

// Redis Configuration
const redisConfig = {
  host: process.env.REDIS_HOST || 'localhost',
  port: process.env.REDIS_PORT || 6379,
  password: process.env.REDIS_PASSWORD || null,
  db: process.env.REDIS_DB || 0
};

// Knex Configuration for migrations
const knexConfig = {
  client: 'postgresql',
  connection: pgConfig,
  pool: {
    min: 2,
    max: 10
  },
  migrations: {
    directory: './migrations',
    tableName: 'knex_migrations'
  },
  seeds: {
    directory: './seeds'
  }
};

let pool = null;
let redisClient = null;
let knexClient = null;

// Initialize PostgreSQL connection
const initDatabase = async () => {
  try {
    pool = new Pool(pgConfig);
    
    // Test connection
    const client = await pool.connect();
    await client.query('SELECT NOW()');
    client.release();
    
    // Initialize Knex
    knexClient = knex(knexConfig);
    
    console.log('✅ Database connection established');
    return true;
  } catch (error) {
    console.error('❌ Database connection failed:', error);
    throw error;
  }
};

// Initialize Redis connection
const initRedis = async () => {
  try {
    redisClient = Redis.createClient({
      host: redisConfig.host,
      port: redisConfig.port,
      password: redisConfig.password,
      db: redisConfig.db
    });

    redisClient.on('error', (err) => {
      console.error('Redis Client Error:', err);
    });

    await redisClient.connect();
    
    // Test connection
    await redisClient.ping();
    
    console.log('✅ Redis connection established');
    return true;
  } catch (error) {
    console.error('❌ Redis connection failed:', error);
    throw error;
  }
};

// Get PostgreSQL pool
const getPool = () => {
  if (!pool) {
    throw new Error('Database not initialized');
  }
  return pool;
};

// Get Redis client
const getRedis = () => {
  if (!redisClient) {
    throw new Error('Redis not initialized');
  }
  return redisClient;
};

// Get Knex client
const getKnex = () => {
  if (!knexClient) {
    throw new Error('Knex not initialized');
  }
  return knexClient;
};

// Close connections
const closeConnections = async () => {
  try {
    if (pool) {
      await pool.end();
    }
    if (redisClient) {
      await redisClient.quit();
    }
    if (knexClient) {
      await knexClient.destroy();
    }
    console.log('✅ Database connections closed');
  } catch (error) {
    console.error('❌ Error closing connections:', error);
  }
};

// Database schema initialization
const initializeSchema = async () => {
  try {
    const pool = getPool();
    
    // Create extensions
    await pool.query('CREATE EXTENSION IF NOT EXISTS "uuid-ossp";');
    await pool.query('CREATE EXTENSION IF NOT EXISTS "pgcrypto";');
    
    // Create tables
    await pool.query(`
      CREATE TABLE IF NOT EXISTS users (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        email VARCHAR(255) UNIQUE NOT NULL,
        password_hash VARCHAR(255) NOT NULL,
        first_name VARCHAR(100) NOT NULL,
        last_name VARCHAR(100) NOT NULL,
        role VARCHAR(50) NOT NULL DEFAULT 'student',
        avatar_url TEXT,
        phone VARCHAR(20),
        date_of_birth DATE,
        address JSONB,
        is_active BOOLEAN DEFAULT true,
        is_verified BOOLEAN DEFAULT false,
        last_login TIMESTAMP,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS institutions (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        name VARCHAR(255) NOT NULL,
        type VARCHAR(50) NOT NULL,
        description TEXT,
        logo_url TEXT,
        website_url TEXT,
        address JSONB,
        contact_info JSONB,
        settings JSONB DEFAULT '{}',
        is_active BOOLEAN DEFAULT true,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS user_institutions (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        user_id UUID REFERENCES users(id) ON DELETE CASCADE,
        institution_id UUID REFERENCES institutions(id) ON DELETE CASCADE,
        role VARCHAR(50) NOT NULL,
        permissions JSONB DEFAULT '[]',
        joined_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(user_id, institution_id)
      );

      CREATE TABLE IF NOT EXISTS courses (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        title VARCHAR(255) NOT NULL,
        description TEXT,
        instructor_id UUID REFERENCES users(id),
        institution_id UUID REFERENCES institutions(id),
        category VARCHAR(100),
        level VARCHAR(50),
        duration_hours INTEGER,
        price DECIMAL(10,2) DEFAULT 0,
        currency VARCHAR(3) DEFAULT 'USD',
        thumbnail_url TEXT,
        is_published BOOLEAN DEFAULT false,
        is_free BOOLEAN DEFAULT true,
        prerequisites JSONB DEFAULT '[]',
        learning_outcomes JSONB DEFAULT '[]',
        tags JSONB DEFAULT '[]',
        settings JSONB DEFAULT '{}',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS course_modules (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        course_id UUID REFERENCES courses(id) ON DELETE CASCADE,
        title VARCHAR(255) NOT NULL,
        description TEXT,
        order_index INTEGER NOT NULL,
        is_published BOOLEAN DEFAULT false,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS course_chapters (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        module_id UUID REFERENCES course_modules(id) ON DELETE CASCADE,
        title VARCHAR(255) NOT NULL,
        description TEXT,
        content_type VARCHAR(50) NOT NULL,
        content_url TEXT,
        content_data JSONB,
        duration_minutes INTEGER,
        order_index INTEGER NOT NULL,
        is_published BOOLEAN DEFAULT false,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS enrollments (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        user_id UUID REFERENCES users(id) ON DELETE CASCADE,
        course_id UUID REFERENCES courses(id) ON DELETE CASCADE,
        progress DECIMAL(5,2) DEFAULT 0,
        status VARCHAR(50) DEFAULT 'active',
        enrolled_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        completed_at TIMESTAMP,
        last_accessed TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(user_id, course_id)
      );

      CREATE TABLE IF NOT EXISTS assessments (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        title VARCHAR(255) NOT NULL,
        description TEXT,
        course_id UUID REFERENCES courses(id),
        instructor_id UUID REFERENCES users(id),
        type VARCHAR(50) NOT NULL,
        duration_minutes INTEGER,
        total_marks INTEGER NOT NULL,
        passing_marks INTEGER,
        attempts_allowed INTEGER DEFAULT 1,
        is_published BOOLEAN DEFAULT false,
        settings JSONB DEFAULT '{}',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS questions (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        title VARCHAR(255),
        content TEXT NOT NULL,
        question_type VARCHAR(50) NOT NULL,
        options JSONB,
        correct_answer JSONB,
        explanation TEXT,
        difficulty VARCHAR(20) DEFAULT 'medium',
        subject VARCHAR(100),
        topic VARCHAR(100),
        tags JSONB DEFAULT '[]',
        course_id UUID REFERENCES courses(id),
        module_id UUID REFERENCES course_modules(id),
        lesson_id UUID REFERENCES course_chapters(id),
        created_by UUID REFERENCES users(id),
        marks INTEGER DEFAULT 1,
        time_limit INTEGER,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS assessment_questions (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        assessment_id UUID REFERENCES assessments(id) ON DELETE CASCADE,
        question_id UUID REFERENCES questions(id) ON DELETE CASCADE,
        marks INTEGER,
        order_index INTEGER,
        UNIQUE(assessment_id, question_id)
      );

      CREATE TABLE IF NOT EXISTS student_assessments (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        student_id UUID REFERENCES users(id) ON DELETE CASCADE,
        assessment_id UUID REFERENCES assessments(id) ON DELETE CASCADE,
        status VARCHAR(50) DEFAULT 'not_started',
        started_at TIMESTAMP,
        submitted_at TIMESTAMP,
        total_marks INTEGER DEFAULT 0,
        obtained_marks INTEGER DEFAULT 0,
        percentage DECIMAL(5,2) DEFAULT 0,
        attempt_number INTEGER DEFAULT 1,
        responses JSONB DEFAULT '{}',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(student_id, assessment_id, attempt_number)
      );

      CREATE TABLE IF NOT EXISTS certificates (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        template_id UUID,
        certificate_number VARCHAR(100) UNIQUE NOT NULL,
        recipient_id UUID REFERENCES users(id) ON DELETE CASCADE,
        recipient_name VARCHAR(255) NOT NULL,
        recipient_email VARCHAR(255),
        course_id UUID REFERENCES courses(id) ON DELETE CASCADE,
        completion_date TIMESTAMP,
        grade VARCHAR(10),
        score DECIMAL(5,2),
        issued_by UUID REFERENCES users(id),
        blockchain_hash VARCHAR(255),
        pdf_path TEXT,
        qr_code TEXT,
        verification_url TEXT,
        expiry_date TIMESTAMP,
        status VARCHAR(50) DEFAULT 'issued',
        status_reason TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS live_classroom_sessions (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        title VARCHAR(255) NOT NULL,
        description TEXT,
        course_id UUID REFERENCES courses(id),
        instructor_id UUID REFERENCES users(id),
        scheduled_start TIMESTAMP NOT NULL,
        scheduled_end TIMESTAMP NOT NULL,
        actual_start TIMESTAMP,
        actual_end TIMESTAMP,
        max_participants INTEGER,
        is_recorded BOOLEAN DEFAULT false,
        recording_settings JSONB DEFAULT '{}',
        features JSONB DEFAULT '{}',
        settings JSONB DEFAULT '{}',
        status VARCHAR(50) DEFAULT 'scheduled',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS live_classroom_participants (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        session_id UUID REFERENCES live_classroom_sessions(id) ON DELETE CASCADE,
        user_id UUID REFERENCES users(id) ON DELETE CASCADE,
        role VARCHAR(50) DEFAULT 'participant',
        status VARCHAR(50) DEFAULT 'invited',
        joined_at TIMESTAMP,
        left_at TIMESTAMP,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(session_id, user_id)
      );

      CREATE TABLE IF NOT EXISTS live_classroom_messages (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        session_id UUID REFERENCES live_classroom_sessions(id) ON DELETE CASCADE,
        user_id UUID REFERENCES users(id) ON DELETE CASCADE,
        message TEXT NOT NULL,
        message_type VARCHAR(50) DEFAULT 'text',
        sent_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS live_classroom_polls (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        session_id UUID REFERENCES live_classroom_sessions(id) ON DELETE CASCADE,
        question TEXT NOT NULL,
        options JSONB NOT NULL,
        allow_multiple BOOLEAN DEFAULT false,
        duration INTEGER DEFAULT 60,
        anonymous BOOLEAN DEFAULT false,
        created_by UUID REFERENCES users(id),
        status VARCHAR(50) DEFAULT 'active',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS live_classroom_poll_votes (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        poll_id UUID REFERENCES live_classroom_polls(id) ON DELETE CASCADE,
        user_id UUID REFERENCES users(id) ON DELETE CASCADE,
        selected_option INTEGER NOT NULL,
        voted_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(poll_id, user_id, selected_option)
      );

      CREATE TABLE IF NOT EXISTS live_classroom_attendance (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        session_id UUID REFERENCES live_classroom_sessions(id) ON DELETE CASCADE,
        user_id UUID REFERENCES users(id) ON DELETE CASCADE,
        status VARCHAR(50) DEFAULT 'present',
        recorded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(session_id, user_id)
      );

      CREATE TABLE IF NOT EXISTS live_classroom_recordings (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        session_id UUID REFERENCES live_classroom_sessions(id) ON DELETE CASCADE,
        recording_url TEXT NOT NULL,
        duration INTEGER,
        file_size BIGINT,
        status VARCHAR(50) DEFAULT 'processing',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS payments (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        user_id UUID REFERENCES users(id) ON DELETE CASCADE,
        course_id UUID REFERENCES courses(id) ON DELETE CASCADE,
        amount DECIMAL(10,2) NOT NULL,
        currency VARCHAR(3) DEFAULT 'USD',
        payment_method VARCHAR(50),
        transaction_id VARCHAR(255),
        payment_gateway VARCHAR(50),
        status VARCHAR(50) DEFAULT 'pending',
        payment_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        metadata JSONB DEFAULT '{}'
      );

      CREATE TABLE IF NOT EXISTS gamification_profiles (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        user_id UUID REFERENCES users(id) ON DELETE CASCADE UNIQUE,
        total_points INTEGER DEFAULT 0,
        current_level_id UUID,
        streak_days INTEGER DEFAULT 0,
        last_activity_date TIMESTAMP,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS gamification_levels (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        name VARCHAR(100) NOT NULL,
        required_points INTEGER NOT NULL,
        description TEXT,
        icon VARCHAR(10),
        benefits JSONB DEFAULT '{}',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS gamification_badges (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        name VARCHAR(100) NOT NULL,
        description TEXT,
        icon VARCHAR(10),
        category VARCHAR(50),
        criteria JSONB NOT NULL,
        points_reward INTEGER DEFAULT 0,
        rarity VARCHAR(20) DEFAULT 'common',
        is_active BOOLEAN DEFAULT true,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS gamification_user_badges (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        user_id UUID REFERENCES users(id) ON DELETE CASCADE,
        badge_id UUID REFERENCES gamification_badges(id) ON DELETE CASCADE,
        reason TEXT,
        awarded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(user_id, badge_id)
      );

      CREATE TABLE IF NOT EXISTS gamification_points_transactions (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        user_id UUID REFERENCES users(id) ON DELETE CASCADE,
        points INTEGER NOT NULL,
        reason VARCHAR(255) NOT NULL,
        category VARCHAR(50) DEFAULT 'general',
        metadata JSONB DEFAULT '{}',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS gamification_achievements (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        name VARCHAR(100) NOT NULL,
        description TEXT,
        category VARCHAR(50),
        difficulty VARCHAR(20) DEFAULT 'easy',
        required_progress INTEGER NOT NULL,
        points_reward INTEGER DEFAULT 0,
        icon VARCHAR(10),
        is_active BOOLEAN DEFAULT true,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS gamification_user_achievements (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        user_id UUID REFERENCES users(id) ON DELETE CASCADE,
        achievement_id UUID REFERENCES gamification_achievements(id) ON DELETE CASCADE,
        status VARCHAR(50) DEFAULT 'not_started',
        progress INTEGER DEFAULT 0,
        completed_at TIMESTAMP,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(user_id, achievement_id)
      );

      CREATE TABLE IF NOT EXISTS analytics_events (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        user_id UUID REFERENCES users(id),
        event_type VARCHAR(100) NOT NULL,
        event_data JSONB DEFAULT '{}',
        session_id VARCHAR(255),
        ip_address INET,
        user_agent TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS certificate_templates (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        name VARCHAR(255) NOT NULL,
        description TEXT,
        design_config JSONB DEFAULT '{}',
        fields JSONB DEFAULT '[]',
        issued_by UUID REFERENCES users(id),
        validity_period INTEGER,
        category VARCHAR(50),
        is_active BOOLEAN DEFAULT true,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Homework & Assignment Engine Tables
      CREATE TABLE IF NOT EXISTS homework_assignments (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        title VARCHAR(255) NOT NULL,
        description TEXT,
        subject_id UUID REFERENCES subjects(id),
        course_id UUID REFERENCES courses(id),
        class_id UUID REFERENCES classes(id),
        created_by UUID REFERENCES users(id),
        due_date TIMESTAMP NOT NULL,
        max_points INTEGER DEFAULT 100,
        submission_type VARCHAR(50) DEFAULT 'file',
        attachments JSONB DEFAULT '[]',
        instructions TEXT,
        allow_late_submission BOOLEAN DEFAULT false,
        late_penalty_percentage INTEGER DEFAULT 0,
        auto_grading_enabled BOOLEAN DEFAULT false,
        grading_rubric JSONB DEFAULT '{}',
        is_published BOOLEAN DEFAULT false,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS homework_submissions (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        assignment_id UUID REFERENCES homework_assignments(id) ON DELETE CASCADE,
        student_id UUID REFERENCES users(id) ON DELETE CASCADE,
        content TEXT,
        attachments JSONB DEFAULT '[]',
        submission_type VARCHAR(50) DEFAULT 'file',
        attempted_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        is_late_submission BOOLEAN DEFAULT false,
        is_resubmission BOOLEAN DEFAULT false,
        grade DECIMAL(5,2),
        feedback TEXT,
        graded_by UUID REFERENCES users(id),
        graded_at TIMESTAMP,
        auto_graded BOOLEAN DEFAULT false,
        rubric_scores JSONB DEFAULT '{}',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(assignment_id, student_id)
      );

      -- Learning Analytics Engine Tables
      CREATE TABLE IF NOT EXISTS learning_activities (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        user_id UUID REFERENCES users(id) ON DELETE CASCADE,
        activity_type VARCHAR(100) NOT NULL,
        entity_type VARCHAR(50) NOT NULL,
        entity_id UUID NOT NULL,
        duration INTEGER DEFAULT 0,
        metadata JSONB DEFAULT '{}',
        session_id VARCHAR(255),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Attendance Engine Tables
      CREATE TABLE IF NOT EXISTS attendance_sessions (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        title VARCHAR(255) NOT NULL,
        description TEXT,
        session_type VARCHAR(50) NOT NULL,
        course_id UUID REFERENCES courses(id),
        class_id UUID REFERENCES classes(id),
        subject_id UUID REFERENCES subjects(id),
        scheduled_start_time TIMESTAMP NOT NULL,
        scheduled_end_time TIMESTAMP NOT NULL,
        actual_start_time TIMESTAMP,
        actual_end_time TIMESTAMP,
        created_by UUID REFERENCES users(id),
        location VARCHAR(255),
        is_mandatory BOOLEAN DEFAULT true,
        allow_late_entry BOOLEAN DEFAULT false,
        late_entry_cutoff INTEGER DEFAULT 15,
        auto_close_enabled BOOLEAN DEFAULT false,
        auto_close_time INTEGER DEFAULT 60,
        status VARCHAR(50) DEFAULT 'scheduled',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS attendance_records (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        session_id UUID REFERENCES attendance_sessions(id) ON DELETE CASCADE,
        student_id UUID REFERENCES users(id) ON DELETE CASCADE,
        status VARCHAR(50) NOT NULL DEFAULT 'absent',
        check_in_time TIMESTAMP,
        check_out_time TIMESTAMP,
        notes TEXT,
        marked_by UUID REFERENCES users(id),
        location_data JSONB DEFAULT '{}',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(session_id, student_id)
      );

      -- Communication & Messaging Engine Tables
      CREATE TABLE IF NOT EXISTS direct_messages (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        sender_id UUID NOT NULL REFERENCES users(id),
        recipient_id UUID NOT NULL REFERENCES users(id),
        content TEXT NOT NULL,
        message_type VARCHAR(50) DEFAULT 'text',
        file_url TEXT,
        file_name VARCHAR(255),
        file_size INTEGER,
        is_read BOOLEAN DEFAULT false,
        read_at TIMESTAMP,
        is_edited BOOLEAN DEFAULT false,
        edited_at TIMESTAMP,
        is_deleted BOOLEAN DEFAULT false,
        deleted_at TIMESTAMP,
        reply_to_id UUID REFERENCES direct_messages(id),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS group_conversations (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        name VARCHAR(255) NOT NULL,
        description TEXT,
        created_by UUID NOT NULL REFERENCES users(id),
        is_private BOOLEAN DEFAULT false,
        max_members INTEGER DEFAULT 50,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS group_conversation_members (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        conversation_id UUID NOT NULL REFERENCES group_conversations(id),
        user_id UUID NOT NULL REFERENCES users(id),
        role VARCHAR(50) DEFAULT 'member',
        joined_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        is_active BOOLEAN DEFAULT true,
        last_read_at TIMESTAMP,
        UNIQUE(conversation_id, user_id)
      );

      CREATE TABLE IF NOT EXISTS group_messages (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        conversation_id UUID NOT NULL REFERENCES group_conversations(id),
        sender_id UUID NOT NULL REFERENCES users(id),
        content TEXT NOT NULL,
        message_type VARCHAR(50) DEFAULT 'text',
        file_url TEXT,
        file_name VARCHAR(255),
        file_size INTEGER,
        reply_to_id UUID REFERENCES group_messages(id),
        is_edited BOOLEAN DEFAULT false,
        edited_at TIMESTAMP,
        is_deleted BOOLEAN DEFAULT false,
        deleted_at TIMESTAMP,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS message_reactions (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        message_id UUID NOT NULL,
        message_type VARCHAR(20) NOT NULL CHECK (message_type IN ('direct', 'group')),
        user_id UUID NOT NULL REFERENCES users(id),
        emoji VARCHAR(10) NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(message_id, message_type, user_id, emoji)
      );

      CREATE TABLE IF NOT EXISTS user_online_status (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        user_id UUID NOT NULL REFERENCES users(id),
        is_online BOOLEAN DEFAULT false,
        last_seen TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        device_info JSONB DEFAULT '{}',
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Notification Engine Tables
      CREATE TABLE IF NOT EXISTS notification_templates (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        name VARCHAR(255) NOT NULL UNIQUE,
        title VARCHAR(255) NOT NULL,
        content TEXT NOT NULL,
        channels JSONB DEFAULT '["email", "sms", "push", "inapp"]',
        variables JSONB DEFAULT '[]',
        is_active BOOLEAN DEFAULT true,
        created_by UUID REFERENCES users(id),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS user_notification_preferences (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        user_id UUID NOT NULL REFERENCES users(id),
        notification_type VARCHAR(100) NOT NULL,
        email_enabled BOOLEAN DEFAULT true,
        sms_enabled BOOLEAN DEFAULT false,
        push_enabled BOOLEAN DEFAULT true,
        inapp_enabled BOOLEAN DEFAULT true,
        frequency VARCHAR(20) DEFAULT 'immediate',
        quiet_hours_start TIME,
        quiet_hours_end TIME,
        timezone VARCHAR(50) DEFAULT 'UTC',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(user_id, notification_type)
      );

      CREATE TABLE IF NOT EXISTS notification_queue (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        user_id UUID NOT NULL REFERENCES users(id),
        recipient_email VARCHAR(255),
        recipient_phone VARCHAR(20),
        template_id UUID REFERENCES notification_templates(id),
        notification_type VARCHAR(100) NOT NULL,
        title VARCHAR(255),
        content TEXT NOT NULL,
        channels JSONB NOT NULL DEFAULT '[]',
        data JSONB DEFAULT '{}',
        priority INTEGER DEFAULT 1,
        status VARCHAR(50) DEFAULT 'pending',
        scheduled_at TIMESTAMP,
        sent_at TIMESTAMP,
        delivered_at TIMESTAMP,
        failed_at TIMESTAMP,
        error_message TEXT,
        retry_count INTEGER DEFAULT 0,
        max_retries INTEGER DEFAULT 3,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS notification_delivery_logs (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        notification_id UUID NOT NULL REFERENCES notification_queue(id),
        channel VARCHAR(20) NOT NULL,
        status VARCHAR(50) NOT NULL,
        sent_at TIMESTAMP,
        delivered_at TIMESTAMP,
        response_data JSONB DEFAULT '{}',
        error_message TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS push_notification_tokens (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        user_id UUID NOT NULL REFERENCES users(id),
        device_type VARCHAR(20) NOT NULL,
        token VARCHAR(500) NOT NULL,
        is_active BOOLEAN DEFAULT true,
        last_used TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(user_id, device_type, token)
      );

      CREATE TABLE IF NOT EXISTS notification_statistics (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        date DATE NOT NULL,
        notification_type VARCHAR(100) NOT NULL,
        channel VARCHAR(20) NOT NULL,
        total_sent INTEGER DEFAULT 0,
        total_delivered INTEGER DEFAULT 0,
        total_failed INTEGER DEFAULT 0,
        total_opened INTEGER DEFAULT 0,
        total_clicked INTEGER DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(date, notification_type, channel)
      );

      -- Discussion Forum Engine Tables
      CREATE TABLE IF NOT EXISTS forum_categories (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        name VARCHAR(255) NOT NULL,
        description TEXT,
        course_id UUID REFERENCES courses(id),
        parent_category_id UUID REFERENCES forum_categories(id),
        sort_order INTEGER DEFAULT 0,
        is_locked BOOLEAN DEFAULT false,
        is_hidden BOOLEAN DEFAULT false,
        moderator_roles JSONB DEFAULT '[]',
        created_by UUID REFERENCES users(id),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS forum_posts (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        title VARCHAR(500) NOT NULL,
        content TEXT NOT NULL,
        category_id UUID NOT NULL REFERENCES forum_categories(id),
        author_id UUID NOT NULL REFERENCES users(id),
        parent_post_id UUID REFERENCES forum_posts(id),
        post_type VARCHAR(50) DEFAULT 'discussion',
        status VARCHAR(50) DEFAULT 'published',
        is_pinned BOOLEAN DEFAULT false,
        is_locked BOOLEAN DEFAULT false,
        is_featured BOOLEAN DEFAULT false,
        view_count INTEGER DEFAULT 0,
        reply_count INTEGER DEFAULT 0,
        last_reply_at TIMESTAMP,
        last_activity_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS forum_post_attachments (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        post_id UUID NOT NULL REFERENCES forum_posts(id),
        file_name VARCHAR(255) NOT NULL,
        original_name VARCHAR(255) NOT NULL,
        file_path TEXT NOT NULL,
        file_size INTEGER NOT NULL,
        mime_type VARCHAR(100),
        uploaded_by UUID REFERENCES users(id),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS forum_post_votes (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        post_id UUID NOT NULL REFERENCES forum_posts(id),
        user_id UUID NOT NULL REFERENCES users(id),
        vote_type VARCHAR(20) NOT NULL CHECK (vote_type IN ('upvote', 'downvote')),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(post_id, user_id)
      );

      CREATE TABLE IF NOT EXISTS forum_post_tags (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        post_id UUID NOT NULL REFERENCES forum_posts(id),
        tag_name VARCHAR(100) NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(post_id, tag_name)
      );

      CREATE TABLE IF NOT EXISTS forum_subscriptions (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        user_id UUID NOT NULL REFERENCES users(id),
        category_id UUID REFERENCES forum_categories(id),
        post_id UUID REFERENCES forum_posts(id),
        subscription_type VARCHAR(20) DEFAULT 'all' CHECK (subscription_type IN ('all', 'replies', 'mentions', 'none')),
        is_active BOOLEAN DEFAULT true,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(user_id, category_id, post_id)
      );

      -- Parent Portal Engine Tables
      CREATE TABLE IF NOT EXISTS parent_student_links (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        parent_id UUID NOT NULL REFERENCES users(id),
        student_id UUID NOT NULL REFERENCES students(id),
        relationship VARCHAR(50) DEFAULT 'parent',
        access_level VARCHAR(20) DEFAULT 'full' CHECK (access_level IN ('full', 'limited', 'view_only')),
        is_active BOOLEAN DEFAULT true,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(parent_id, student_id)
      );

      CREATE TABLE IF NOT EXISTS parent_messages (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        parent_id UUID NOT NULL REFERENCES users(id),
        staff_id UUID REFERENCES users(id),
        student_id UUID REFERENCES students(id),
        subject VARCHAR(255) NOT NULL,
        message TEXT NOT NULL,
        priority VARCHAR(20) DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
        is_read BOOLEAN DEFAULT false,
        read_at TIMESTAMP,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS parent_teacher_conferences (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        parent_id UUID NOT NULL REFERENCES users(id),
        teacher_id UUID NOT NULL REFERENCES users(id),
        student_id UUID NOT NULL REFERENCES students(id),
        requested_date DATE NOT NULL,
        requested_time TIME NOT NULL,
        actual_date DATE,
        actual_time TIME,
        duration_minutes INTEGER DEFAULT 60,
        status VARCHAR(20) DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'completed', 'cancelled', 'no_show')),
        location VARCHAR(255),
        notes TEXT,
        agenda JSONB DEFAULT '[]',
        outcome TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS parent_finances (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        parent_id UUID NOT NULL REFERENCES users(id),
        student_id UUID NOT NULL REFERENCES students(id),
        fee_type VARCHAR(100) NOT NULL,
        amount DECIMAL(10,2) NOT NULL,
        due_date DATE NOT NULL,
        paid_date DATE,
        status VARCHAR(20) DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'overdue', 'waived')),
        payment_method VARCHAR(50),
        transaction_id VARCHAR(255),
        notes TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS emergency_alerts (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        student_id UUID NOT NULL REFERENCES students(id),
        alert_type VARCHAR(100) NOT NULL,
        description TEXT NOT NULL,
        severity VARCHAR(20) DEFAULT 'medium' CHECK (severity IN ('low', 'medium', 'high', 'critical')),
        location VARCHAR(255),
        resolved_at TIMESTAMP,
        resolved_by UUID REFERENCES users(id),
        is_active BOOLEAN DEFAULT true,
        created_by UUID REFERENCES users(id),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS parent_activity_logs (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        parent_id UUID NOT NULL REFERENCES users(id),
        activity_type VARCHAR(100) NOT NULL,
        details JSONB DEFAULT '{}',
        ip_address INET,
        user_agent TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Mobile App Backend Engine Tables
      CREATE TABLE IF NOT EXISTS mobile_devices (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        user_id UUID NOT NULL REFERENCES users(id),
        device_token VARCHAR(500) NOT NULL,
        platform VARCHAR(20) NOT NULL CHECK (platform IN ('ios', 'android', 'web')),
        app_version VARCHAR(20),
        device_info JSONB DEFAULT '{}',
        is_active BOOLEAN DEFAULT true,
        last_seen TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(device_token)
      );

      CREATE TABLE IF NOT EXISTS mobile_sessions (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        session_id VARCHAR(255) NOT NULL UNIQUE,
        user_id UUID NOT NULL REFERENCES users(id),
        device_token VARCHAR(500) NOT NULL,
        expires_at TIMESTAMP NOT NULL,
        session_data JSONB DEFAULT '{}',
        is_active BOOLEAN DEFAULT true,
        last_seen TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        revoked_at TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS mobile_media (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        user_id UUID NOT NULL REFERENCES users(id),
        file_name VARCHAR(255) NOT NULL,
        file_path TEXT NOT NULL,
        file_size INTEGER NOT NULL,
        mime_type VARCHAR(100),
        media_type VARCHAR(50) DEFAULT 'general' CHECK (media_type IN ('general', 'profile', 'assignment', 'message')),
        metadata JSONB DEFAULT '{}',
        is_processed BOOLEAN DEFAULT false,
        processed_at TIMESTAMP,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS mobile_analytics (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        user_id UUID NOT NULL REFERENCES users(id),
        session_id VARCHAR(255),
        event VARCHAR(100) NOT NULL,
        properties JSONB DEFAULT '{}',
        timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS mobile_crashes (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        user_id UUID REFERENCES users(id),
        session_id VARCHAR(255),
        app_version VARCHAR(20),
        platform VARCHAR(20) NOT NULL,
        crash_type VARCHAR(100) NOT NULL,
        stack_trace TEXT,
        device_info JSONB DEFAULT '{}',
        resolved BOOLEAN DEFAULT false,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS mobile_feedback (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        user_id UUID NOT NULL REFERENCES users(id),
        feedback_type VARCHAR(50) NOT NULL CHECK (feedback_type IN ('bug_report', 'feature_request', 'general_feedback', 'rating')),
        rating INTEGER CHECK (rating >= 1 AND rating <= 5),
        message TEXT NOT NULL,
        device_info JSONB DEFAULT '{}',
        status VARCHAR(20) DEFAULT 'new' CHECK (status IN ('new', 'reviewed', 'in_progress', 'resolved')),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS feature_flags (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        flag_name VARCHAR(100) NOT NULL UNIQUE,
        flag_value TEXT,
        flag_config JSONB DEFAULT '{}',
        platform VARCHAR(20) NOT NULL CHECK (platform IN ('ios', 'android', 'web', 'all')),
        target_audience VARCHAR(20) DEFAULT 'all' CHECK (target_audience IN ('all', 'beta', 'internal')),
        is_active BOOLEAN DEFAULT true,
        priority INTEGER DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS app_versions (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        version VARCHAR(20) NOT NULL,
        platform VARCHAR(20) NOT NULL CHECK (platform IN ('ios', 'android', 'web')),
        release_date DATE NOT NULL,
        is_active BOOLEAN DEFAULT true,
        download_url TEXT,
        release_notes TEXT,
        min_os_version VARCHAR(20),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(version, platform)
      );

      -- Integration & APIs Engine Tables
      CREATE TABLE IF NOT EXISTS integrations (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        name VARCHAR(255) NOT NULL,
        type VARCHAR(50) NOT NULL CHECK (type IN ('stripe', 'google_classroom', 'microsoft_teams', 'zoom', 'canvas_lms', 'blackboard', 'custom')),
        config JSONB DEFAULT '{}',
        api_key TEXT,
        is_active BOOLEAN DEFAULT true,
        health_status VARCHAR(20) DEFAULT 'unknown' CHECK (health_status IN ('healthy', 'degraded', 'error', 'unknown')),
        last_health_check TIMESTAMP,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS webhook_logs (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        source VARCHAR(50) NOT NULL,
        payload JSONB NOT NULL,
        status VARCHAR(20) NOT NULL CHECK (status IN ('processed', 'failed', 'skipped')),
        result JSONB DEFAULT '{}',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS integration_logs (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        integration_id UUID NOT NULL REFERENCES integrations(id),
        activity VARCHAR(100) NOT NULL,
        details JSONB DEFAULT '{}',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS api_logs (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        user_id UUID REFERENCES users(id),
        endpoint VARCHAR(255) NOT NULL,
        method VARCHAR(10) NOT NULL,
        status_code INTEGER,
        response_time_ms INTEGER,
        ip_address INET,
        user_agent TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Admin Dashboard Engine Tables
      CREATE TABLE IF NOT EXISTS dashboard_configs (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        name VARCHAR(255) NOT NULL,
        config JSONB NOT NULL,
        is_active BOOLEAN DEFAULT true,
        created_by UUID REFERENCES users(id),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS system_configs (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        config_key VARCHAR(255) NOT NULL UNIQUE,
        config_value JSONB NOT NULL,
        description TEXT,
        created_by UUID REFERENCES users(id),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS system_metrics (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        metrics_data JSONB NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS admin_activity_logs (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        activity_type VARCHAR(100) NOT NULL,
        details JSONB DEFAULT '{}',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS user_permissions (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        user_id UUID NOT NULL REFERENCES users(id),
        permission VARCHAR(255) NOT NULL,
        granted_by UUID REFERENCES users(id),
        granted_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        revoked_at TIMESTAMP,
        UNIQUE(user_id, permission)
      );

      -- Create indexes for better performance
      CREATE INDEX IF NOT EXISTS idx_parent_student_links_parent_id ON parent_student_links(parent_id);
      CREATE INDEX IF NOT EXISTS idx_parent_student_links_student_id ON parent_student_links(student_id);
      CREATE INDEX IF NOT EXISTS idx_parent_messages_parent_id ON parent_messages(parent_id);
      CREATE INDEX IF NOT EXISTS idx_parent_messages_staff_id ON parent_messages(staff_id);
      CREATE INDEX IF NOT EXISTS idx_parent_teacher_conferences_parent_id ON parent_teacher_conferences(parent_id);
      CREATE INDEX IF NOT EXISTS idx_parent_teacher_conferences_teacher_id ON parent_teacher_conferences(teacher_id);
      CREATE INDEX IF NOT EXISTS idx_parent_finances_parent_id ON parent_finances(parent_id);
      CREATE INDEX IF NOT EXISTS idx_emergency_alerts_student_id ON emergency_alerts(student_id);
      CREATE INDEX IF NOT EXISTS idx_emergency_alerts_active ON emergency_alerts(is_active);

      CREATE INDEX IF NOT EXISTS idx_mobile_devices_user_id ON mobile_devices(user_id);
      CREATE INDEX IF NOT EXISTS idx_mobile_devices_token ON mobile_devices(device_token);
      CREATE INDEX IF NOT EXISTS idx_mobile_sessions_user_id ON mobile_sessions(user_id);
      CREATE INDEX IF NOT EXISTS idx_mobile_analytics_user_id ON mobile_analytics(user_id);
      CREATE INDEX IF NOT EXISTS idx_mobile_crashes_user_id ON mobile_crashes(user_id);

      CREATE INDEX IF NOT EXISTS idx_integrations_type ON integrations(type);
      CREATE INDEX IF NOT EXISTS idx_integrations_active ON integrations(is_active);
      CREATE INDEX IF NOT EXISTS idx_webhook_logs_source ON webhook_logs(source);
      CREATE INDEX IF NOT EXISTS idx_integration_logs_integration_id ON integration_logs(integration_id);
      CREATE INDEX IF NOT EXISTS idx_api_logs_endpoint ON api_logs(endpoint);
      CREATE INDEX IF NOT EXISTS idx_api_logs_created_at ON api_logs(created_at);

      CREATE INDEX IF NOT EXISTS idx_system_configs_key ON system_configs(config_key);
      CREATE INDEX IF NOT EXISTS idx_system_metrics_created_at ON system_metrics(created_at);
      CREATE INDEX IF NOT EXISTS idx_admin_activity_logs_type ON admin_activity_logs(activity_type);
      CREATE INDEX IF NOT EXISTS idx_user_permissions_user_id ON user_permissions(user_id);
    `);

    console.log('✅ Database schema initialized');
    return true;
  } catch (error) {
    console.error('❌ Schema initialization failed:', error);
    throw error;
  }
};

module.exports = {
  initDatabase,
  initRedis,
  getPool,
  getRedis,
  getKnex,
  closeConnections,
  initializeSchema
};