/**
 * Content Delivery Engine
 * Secure media streaming and content delivery
 */

const AWS = require('aws-sdk');
const path = require('path');
const fs = require('fs').promises;
const { getPool, getRedis } = require('../config/database');
const {
  ValidationError,
  NotFoundError,
  AuthorizationError,
  asyncHandler
} = require('../middleware/errorHandler');

class ContentDeliveryEngine {
  constructor() {
    this.pool = null;
    this.redis = null;
    this.s3 = null;
    this.uploadPath = path.join(__dirname, '../../uploads');
  }

  async initialize() {
    try {
      this.pool = getPool();
      this.redis = getRedis();

      // Initialize AWS S3 if configured
      if (process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY) {
        AWS.config.update({
          accessKeyId: process.env.AWS_ACCESS_KEY_ID,
          secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
          region: process.env.AWS_REGION || 'us-east-1'
        });
        this.s3 = new AWS.S3();
      }

      // Create upload directory if it doesn't exist
      await fs.mkdir(this.uploadPath, { recursive: true });

      console.log('✅ Content Delivery Engine initialized');
      return true;
    } catch (error) {
      console.error('❌ Content Delivery Engine initialization failed:', error);
      throw error;
    }
  }

  /**
   * Upload Content
   */
  async uploadContent(userId, fileData, metadata = {}) {
    const { filename, mimetype, size, buffer } = fileData;
    const { courseId, chapterId, contentType = 'general' } = metadata;

    try {
      // Generate unique filename
      const timestamp = Date.now();
      const fileExtension = path.extname(filename);
      const uniqueFilename = `${timestamp}_${userId}_${filename.replace(/[^a-zA-Z0-9.-]/g, '_')}`;
      const filePath = path.join(this.uploadPath, uniqueFilename);

      // Save file locally or to S3
      let fileUrl;
      let fileKey;

      if (this.s3) {
        // Upload to S3
        const s3Key = `content/${userId}/${uniqueFilename}`;
        
        await this.s3.upload({
          Bucket: process.env.AWS_S3_BUCKET,
          Key: s3Key,
          Body: buffer,
          ContentType: mimetype,
          ServerSideEncryption: 'AES256'
        }).promise();

        fileUrl = `https://${process.env.AWS_S3_BUCKET}.s3.${process.env.AWS_REGION}.amazonaws.com/${s3Key}`;
        fileKey = s3Key;
      } else {
        // Save locally
        await fs.writeFile(filePath, buffer);
        fileUrl = `/uploads/${uniqueFilename}`;
        fileKey = uniqueFilename;
      }

      // Save content record to database
      const result = await this.pool.query(`
        INSERT INTO content_files (
          user_id, course_id, chapter_id, filename, original_filename,
          mimetype, size, file_path, file_url, content_type,
          is_encrypted, metadata, uploaded_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, NOW())
        RETURNING *
      `, [
        userId,
        courseId || null,
        chapterId || null,
        uniqueFilename,
        filename,
        mimetype,
        size,
        filePath,
        fileUrl,
        contentType,
        metadata.encrypted || false,
        JSON.stringify(metadata)
      ]);

      const content = result.rows[0];

      return {
        contentId: content.id,
        filename: content.filename,
        originalFilename: content.original_filename,
        fileUrl: content.file_url,
        size: content.size,
        mimetype: content.mimetype,
        contentType: content.content_type,
        uploadedAt: content.uploaded_at
      };

    } catch (error) {
      console.error('Upload content error:', error);
      throw new Error('Failed to upload content');
    }
  }

  /**
   * Get Secure Download URL
   */
  async getSecureDownloadUrl(userId, contentId, expiresIn = 3600) {
    try {
      // Get content details
      const result = await this.pool.query(`
        SELECT cf.*, 
               CASE 
                 WHEN cf.course_id IS NOT NULL THEN EXISTS(
                   SELECT 1 FROM enrollments e 
                   WHERE e.user_id = $1 AND e.course_id = cf.course_id
                 )
                 WHEN cf.chapter_id IS NOT NULL THEN EXISTS(
                   SELECT 1 FROM course_chapters cc
                   JOIN course_modules cm ON cc.module_id = cm.id
                   JOIN enrollments e ON e.course_id = cm.course_id
                   WHERE e.user_id = $1 AND cc.id = cf.chapter_id
                 )
                 ELSE cf.user_id = $1
               END as has_access
        FROM content_files cf
        WHERE cf.id = $2
      `, [userId, contentId]);

      if (result.rows.length === 0) {
        throw new NotFoundError('Content not found');
      }

      const content = result.rows[0];

      if (!content.has_access) {
        throw new AuthorizationError('You do not have access to this content');
      }

      // Generate secure download URL
      let downloadUrl = content.file_url;

      if (this.s3) {
        // Generate presigned URL for S3
        const presignedUrl = this.s3.getSignedUrl('getObject', {
          Bucket: process.env.AWS_S3_BUCKET,
          Key: content.file_path,
          Expires: expiresIn
        });
        downloadUrl = presignedUrl;
      } else {
        // For local files, generate a secure token
        const token = this.generateSecureToken(contentId, userId, expiresIn);
        downloadUrl = `/api/content/download/${contentId}?token=${token}`;
      }

      return {
        downloadUrl,
        expiresIn,
        contentId,
        filename: content.original_filename,
        mimetype: content.mimetype,
        size: content.size
      };

    } catch (error) {
      if (error instanceof NotFoundError || error instanceof AuthorizationError) {
        throw error;
      }
      console.error('Get secure download URL error:', error);
      throw new Error('Failed to generate secure download URL');
    }
  }

  /**
   * Stream Video Content
   */
  async streamVideo(userId, contentId, range) {
    try {
      // Verify access
      const contentResult = await this.pool.query(`
        SELECT cf.*, 
               CASE 
                 WHEN cf.course_id IS NOT NULL THEN EXISTS(
                   SELECT 1 FROM enrollments e 
                   WHERE e.user_id = $1 AND e.course_id = cf.course_id
                 )
                 WHEN cf.chapter_id IS NOT NULL THEN EXISTS(
                   SELECT 1 FROM course_chapters cc
                   JOIN course_modules cm ON cc.module_id = cm.id
                   JOIN enrollments e ON e.course_id = cm.course_id
                   WHERE e.user_id = $1 AND cc.id = cf.chapter_id
                 )
                 ELSE cf.user_id = $1
               END as has_access
        FROM content_files cf
        WHERE cf.id = $2 AND cf.mimetype LIKE 'video/%'
      `, [userId, contentId]);

      if (contentResult.rows.length === 0) {
        throw new NotFoundError('Video content not found');
      }

      const content = contentResult.rows[0];

      if (!content.has_access) {
        throw new AuthorizationError('You do not have access to this video');
      }

      if (this.s3) {
        // Stream from S3
        return this.streamFromS3(content, range);
      } else {
        // Stream from local file
        return this.streamFromLocal(content, range);
      }

    } catch (error) {
      if (error instanceof NotFoundError || error instanceof AuthorizationError) {
        throw error;
      }
      console.error('Stream video error:', error);
      throw new Error('Failed to stream video');
    }
  }

  /**
   * Stream from S3
   */
  async streamFromS3(content, range) {
    const fileSize = content.size;
    const chunkSize = 1 * 1024 * 1024; // 1MB chunks
    const start = range ? parseInt(range.replace(/bytes=/, '').split('-')[0]) : 0;
    const end = range ? Math.min(start + chunkSize, fileSize - 1) : fileSize - 1;
    const contentLength = end - start + 1;

    const params = {
      Bucket: process.env.AWS_S3_BUCKET,
      Key: content.file_path,
      Range: `bytes=${start}-${end}`
    };

    const file = await this.s3.getObject(params).promise();

    return {
      stream: file.Body,
      headers: {
        'Content-Range': `bytes ${start}-${end}/${fileSize}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': contentLength,
        'Content-Type': content.mimetype,
        'Cache-Control': 'private, max-age=3600'
      }
    };
  }

  /**
   * Stream from Local File
   */
  async streamFromLocal(content, range) {
    const filePath = content.file_path;
    const fileSize = content.size;
    const chunkSize = 1 * 1024 * 1024; // 1MB chunks
    const start = range ? parseInt(range.replace(/bytes=/, '').split('-')[0]) : 0;
    const end = range ? Math.min(start + chunkSize, fileSize - 1) : fileSize - 1;
    const contentLength = end - start + 1;

    const file = await fs.readFile(filePath);
    const stream = file.slice(start, end + 1);

    return {
      stream,
      headers: {
        'Content-Range': `bytes ${start}-${end}/${fileSize}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': contentLength,
        'Content-Type': content.mimetype,
        'Cache-Control': 'private, max-age=3600'
      }
    };
  }

  /**
   * Track Content Access
   */
  async trackAccess(userId, contentId, accessData = {}) {
    try {
      await this.pool.query(`
        INSERT INTO content_access_logs (
          user_id, content_id, access_type, ip_address, user_agent, access_data, accessed_at
        ) VALUES ($1, $2, $3, $4, $5, $6, NOW())
      `, [
        userId,
        contentId,
        accessData.type || 'view',
        accessData.ipAddress || null,
        accessData.userAgent || null,
        JSON.stringify(accessData.metadata || {})
      ]);

      // Update access count in Redis for real-time analytics
      const key = `content_access:${contentId}`;
      await this.redis.incr(key);
      await this.redis.expire(key, 86400); // 24 hours

      return { message: 'Access tracked successfully' };

    } catch (error) {
      console.error('Track content access error:', error);
      // Don't throw error to avoid breaking content delivery
      return { message: 'Access tracking failed' };
    }
  }

  /**
   * Get Content Analytics
   */
  async getContentAnalytics(contentId, timeRange = '7d') {
    try {
      // Get access statistics from database
      const statsResult = await this.pool.query(`
        SELECT 
          COUNT(*) as total_accesses,
          COUNT(DISTINCT user_id) as unique_users,
          COUNT(CASE WHEN access_type = 'download' THEN 1 END) as downloads,
          COUNT(CASE WHEN access_type = 'stream' THEN 1 END) as streams,
          MIN(accessed_at) as first_access,
          MAX(accessed_at) as last_access
        FROM content_access_logs
        WHERE content_id = $1
        AND accessed_at >= NOW() - INTERVAL $2
      `, [contentId, timeRange]);

      const stats = statsResult.rows[0];

      // Get real-time access count from Redis
      const realTimeAccess = await this.redis.get(`content_access:${contentId}`);

      return {
        contentId,
        totalAccesses: parseInt(stats.total_accesses) || 0,
        uniqueUsers: parseInt(stats.unique_users) || 0,
        downloads: parseInt(stats.downloads) || 0,
        streams: parseInt(stats.streams) || 0,
        realTimeAccess: parseInt(realTimeAccess) || 0,
        firstAccess: stats.first_access,
        lastAccess: stats.last_access,
        timeRange,
        generatedAt: new Date().toISOString()
      };

    } catch (error) {
      console.error('Get content analytics error:', error);
      throw new Error('Failed to get content analytics');
    }
  }

  /**
   * Delete Content
   */
  async deleteContent(userId, contentId) {
    try {
      // Verify ownership
      const contentResult = await this.pool.query(
        'SELECT * FROM content_files WHERE id = $1 AND user_id = $2',
        [contentId, userId]
      );

      if (contentResult.rows.length === 0) {
        throw new NotFoundError('Content not found or you do not have permission to delete it');
      }

      const content = contentResult.rows[0];

      // Delete from storage
      if (this.s3) {
        await this.s3.deleteObject({
          Bucket: process.env.AWS_S3_BUCKET,
          Key: content.file_path
        }).promise();
      } else {
        try {
          await fs.unlink(content.file_path);
        } catch (fileError) {
          console.warn('Local file deletion failed:', fileError);
        }
      }

      // Delete from database
      await this.pool.query('DELETE FROM content_files WHERE id = $1', [contentId]);

      return { message: 'Content deleted successfully' };

    } catch (error) {
      if (error instanceof NotFoundError) {
        throw error;
      }
      console.error('Delete content error:', error);
      throw new Error('Failed to delete content');
    }
  }

  /**
   * Generate Secure Token
   */
  generateSecureToken(contentId, userId, expiresIn) {
    const crypto = require('crypto');
    const tokenData = `${contentId}:${userId}:${Date.now() + (expiresIn * 1000)}`;
    const hash = crypto.createHmac('sha256', process.env.JWT_SECRET || 'academyengine-secret-key')
                      .update(tokenData)
                      .digest('hex');
    
    return Buffer.from(`${tokenData}:${hash}`).toString('base64');
  }

  /**
   * Verify Secure Token
   */
  verifySecureToken(token) {
    try {
      const crypto = require('crypto');
      const decoded = Buffer.from(token, 'base64').toString('ascii');
      const [contentId, userId, expiry, hash] = decoded.split(':');

      // Verify hash
      const tokenData = `${contentId}:${userId}:${expiry}`;
      const expectedHash = crypto.createHmac('sha256', process.env.JWT_SECRET || 'academyengine-secret-key')
                                .update(tokenData)
                                .digest('hex');

      if (hash !== expectedHash) {
        return null;
      }

      // Check expiry
      if (Date.now() > parseInt(expiry)) {
        return null;
      }

      return { contentId: parseInt(contentId), userId: parseInt(userId) };

    } catch (error) {
      return null;
    }
  }

  /**
   * Get Content List
   */
  async getContentList(userId, filters = {}) {
    try {
      let query = `
        SELECT cf.*, 
               c.title as course_title,
               cc.title as chapter_title
        FROM content_files cf
        LEFT JOIN courses c ON cf.course_id = c.id
        LEFT JOIN course_chapters cc ON cf.chapter_id = cc.id
        WHERE cf.user_id = $1
      `;

      const values = [userId];
      let paramCount = 2;

      // Apply filters
      if (filters.courseId) {
        query += ` AND cf.course_id = $${paramCount}`;
        values.push(filters.courseId);
        paramCount++;
      }

      if (filters.contentType) {
        query += ` AND cf.content_type = $${paramCount}`;
        values.push(filters.contentType);
        paramCount++;
      }

      if (filters.mimetype) {
        query += ` AND cf.mimetype LIKE $${paramCount}`;
        values.push(`${filters.mimetype}%`);
        paramCount++;
      }

      query += ' ORDER BY cf.uploaded_at DESC';

      const result = await this.pool.query(query, values);

      return result.rows.map(content => ({
        id: content.id,
        filename: content.original_filename,
        fileUrl: content.file_url,
        size: content.size,
        mimetype: content.mimetype,
        contentType: content.content_type,
        courseId: content.course_id,
        courseTitle: content.course_title,
        chapterId: content.chapter_id,
        chapterTitle: content.chapter_title,
        uploadedAt: content.uploaded_at,
        metadata: content.metadata ? JSON.parse(content.metadata) : {}
      }));

    } catch (error) {
      console.error('Get content list error:', error);
      throw new Error('Failed to get content list');
    }
  }
}

// Export singleton instance
const contentDeliveryEngine = new ContentDeliveryEngine();

module.exports = contentDeliveryEngine;