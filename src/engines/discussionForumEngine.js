const { Pool } = require('pg');
const winston = require('winston');
const { v4: uuidv4 } = require('uuid');

class DiscussionForumEngine {
    constructor() {
        this.pool = null;
        this.logger = winston.createLogger({
            level: 'info',
            format: winston.format.combine(
                winston.format.timestamp(),
                winston.format.json()
            ),
            transports: [
                new winston.transports.File({ filename: 'logs/forum-engine.log' }),
                new winston.transports.Console()
            ]
        });
    }

    async initialize() {
        try {
            this.pool = new Pool({
                connectionString: process.env.DATABASE_URL,
                ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false
            });

            // Initialize database schema
            await this.initializeSchema();
            
            this.logger.info('✅ Discussion Forum Engine initialized successfully');
            return true;
        } catch (error) {
            this.logger.error('❌ Failed to initialize Discussion Forum Engine:', error);
            throw error;
        }
    }

    async initializeSchema() {
        const schema = `
            -- Forum categories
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

            -- Forum posts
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

            -- Forum post attachments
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

            -- Forum post votes
            CREATE TABLE IF NOT EXISTS forum_post_votes (
                id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
                post_id UUID NOT NULL REFERENCES forum_posts(id),
                user_id UUID NOT NULL REFERENCES users(id),
                vote_type VARCHAR(20) NOT NULL CHECK (vote_type IN ('upvote', 'downvote')),
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                UNIQUE(post_id, user_id)
            );

            -- Forum post tags
            CREATE TABLE IF NOT EXISTS forum_post_tags (
                id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
                post_id UUID NOT NULL REFERENCES forum_posts(id),
                tag_name VARCHAR(100) NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                UNIQUE(post_id, tag_name)
            );

            -- Forum post views
            CREATE TABLE IF NOT EXISTS forum_post_views (
                id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
                post_id UUID NOT NULL REFERENCES forum_posts(id),
                user_id UUID REFERENCES users(id),
                ip_address INET,
                user_agent TEXT,
                viewed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );

            -- Forum subscriptions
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

            -- Forum moderation logs
            CREATE TABLE IF NOT EXISTS forum_moderation_logs (
                id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
                post_id UUID REFERENCES forum_posts(id),
                category_id UUID REFERENCES forum_categories(id),
                moderator_id UUID NOT NULL REFERENCES users(id),
                action VARCHAR(100) NOT NULL,
                reason TEXT,
                previous_status VARCHAR(50),
                new_status VARCHAR(50),
                metadata JSONB DEFAULT '{}',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );

            -- Forum post reports
            CREATE TABLE IF NOT EXISTS forum_post_reports (
                id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
                post_id UUID NOT NULL REFERENCES forum_posts(id),
                reporter_id UUID NOT NULL REFERENCES users(id),
                reason VARCHAR(100) NOT NULL,
                description TEXT,
                status VARCHAR(50) DEFAULT 'pending',
                resolved_by UUID REFERENCES users(id),
                resolved_at TIMESTAMP,
                resolution_notes TEXT,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );

            -- Forum statistics
            CREATE TABLE IF NOT EXISTS forum_statistics (
                id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
                date DATE NOT NULL,
                category_id UUID REFERENCES forum_categories(id),
                total_posts INTEGER DEFAULT 0,
                total_replies INTEGER DEFAULT 0,
                total_views INTEGER DEFAULT 0,
                total_users INTEGER DEFAULT 0,
                active_users INTEGER DEFAULT 0,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                UNIQUE(date, category_id)
            );

            -- Indexes for performance
            CREATE INDEX IF NOT EXISTS idx_forum_posts_category ON forum_posts(category_id);
            CREATE INDEX IF NOT EXISTS idx_forum_posts_author ON forum_posts(author_id);
            CREATE INDEX IF NOT EXISTS idx_forum_posts_parent ON forum_posts(parent_post_id);
            CREATE INDEX IF NOT EXISTS idx_forum_posts_status ON forum_posts(status);
            CREATE INDEX IF NOT EXISTS idx_forum_posts_created_at ON forum_posts(created_at DESC);
            CREATE INDEX IF NOT EXISTS idx_forum_posts_activity ON forum_posts(last_activity_at DESC);
            CREATE INDEX IF NOT EXISTS idx_forum_post_votes_post ON forum_post_votes(post_id);
            CREATE INDEX IF NOT EXISTS idx_forum_post_tags_post ON forum_post_tags(post_id);
            CREATE INDEX IF NOT EXISTS idx_forum_subscriptions_user ON forum_subscriptions(user_id);
            CREATE INDEX IF NOT EXISTS idx_forum_moderation_logs_post ON forum_moderation_logs(post_id);
            CREATE INDEX IF NOT EXISTS idx_forum_post_reports_status ON forum_post_reports(status);
        `;

        await this.pool.query(schema);
        this.logger.info('✅ Discussion Forum Engine schema initialized');
    }

    // ==================== CATEGORY MANAGEMENT ====================

    async createCategory(name, description, courseId = null, options = {}) {
        try {
            const {
                parentCategoryId = null,
                sortOrder = 0,
                isLocked = false,
                isHidden = false,
                moderatorRoles = [],
                createdBy
            } = options;

            const query = `
                INSERT INTO forum_categories (
                    name, description, course_id, parent_category_id, 
                    sort_order, is_locked, is_hidden, moderator_roles, created_by
                ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
                RETURNING *
            `;
            const values = [name, description, courseId, parentCategoryId, sortOrder, 
                          isLocked, isHidden, JSON.stringify(moderatorRoles), createdBy];
            const result = await this.pool.query(query, values);
            
            this.logger.info(`Forum category "${name}" created`);
            return result.rows[0];
        } catch (error) {
            this.logger.error('Error creating forum category:', error);
            throw error;
        }
    }

    async updateCategory(categoryId, updates) {
        try {
            const {
                name,
                description,
                sortOrder,
                isLocked,
                isHidden,
                moderatorRoles
            } = updates;

            const query = `
                UPDATE forum_categories 
                SET 
                    name = COALESCE($1, name),
                    description = COALESCE($2, description),
                    sort_order = COALESCE($3, sort_order),
                    is_locked = COALESCE($4, is_locked),
                    is_hidden = COALESCE($5, is_hidden),
                    moderator_roles = COALESCE($6, moderator_roles),
                    updated_at = CURRENT_TIMESTAMP
                WHERE id = $7
                RETURNING *
            `;
            const values = [
                name, description, sortOrder, isLocked, isHidden, 
                moderatorRoles ? JSON.stringify(moderatorRoles) : null, categoryId
            ];
            const result = await this.pool.query(query, values);
            
            if (result.rows.length === 0) {
                throw new Error('Category not found');
            }
            
            this.logger.info(`Forum category updated: ${categoryId}`);
            return result.rows[0];
        } catch (error) {
            this.logger.error('Error updating forum category:', error);
            throw error;
        }
    }

    async getCategory(categoryId) {
        try {
            const query = `
                SELECT fc.*, 
                       COUNT(fp.id) as post_count,
                       COUNT(CASE WHEN fp.parent_post_id IS NULL THEN 1 END) as topic_count,
                       COUNT(CASE WHEN fp.parent_post_id IS NOT NULL THEN 1 END) as reply_count
                FROM forum_categories fc
                LEFT JOIN forum_posts fp ON fc.id = fp.category_id AND fp.status = 'published'
                WHERE fc.id = $1
                GROUP BY fc.id
            `;
            const result = await this.pool.query(query, [categoryId]);
            return result.rows[0];
        } catch (error) {
            this.logger.error('Error fetching forum category:', error);
            throw error;
        }
    }

    async listCategories(courseId = null, includeHidden = false) {
        try {
            let query = `
                SELECT fc.*, 
                       COUNT(fp.id) as post_count,
                       COUNT(CASE WHEN fp.parent_post_id IS NULL THEN 1 END) as topic_count,
                       COUNT(CASE WHEN fp.parent_post_id IS NOT NULL THEN 1 END) as reply_count,
                       MAX(fp.last_activity_at) as last_activity_at,
                       u.name as creator_name
                FROM forum_categories fc
                LEFT JOIN forum_posts fp ON fc.id = fp.category_id AND fp.status = 'published'
                LEFT JOIN users u ON fc.created_by = u.id
                WHERE 1=1
            `;
            
            const values = [];
            let paramIndex = 1;

            if (courseId) {
                query += ` AND (fc.course_id = $${paramIndex} OR fc.course_id IS NULL)`;
                values.push(courseId);
                paramIndex++;
            }

            if (!includeHidden) {
                query += ` AND fc.is_hidden = false`;
            }

            query += ` GROUP BY fc.id, u.name ORDER BY fc.sort_order ASC, fc.name ASC`;
            
            const result = await this.pool.query(query, values);
            return result.rows;
        } catch (error) {
            this.logger.error('Error listing forum categories:', error);
            throw error;
        }
    }

    async deleteCategory(categoryId) {
        try {
            // Check if category has posts
            const postCheck = await this.pool.query(
                'SELECT COUNT(*) as count FROM forum_posts WHERE category_id = $1', 
                [categoryId]
            );
            
            if (postCheck.rows[0].count > 0) {
                throw new Error('Cannot delete category with existing posts');
            }

            const query = 'DELETE FROM forum_categories WHERE id = $1 RETURNING *';
            const result = await this.pool.query(query, [categoryId]);
            
            if (result.rows.length === 0) {
                throw new Error('Category not found');
            }
            
            this.logger.info(`Forum category deleted: ${categoryId}`);
            return result.rows[0];
        } catch (error) {
            this.logger.error('Error deleting forum category:', error);
            throw error;
        }
    }

    // ==================== POST MANAGEMENT ====================

    async createPost(title, content, categoryId, authorId, options = {}) {
        try {
            const {
                parentPostId = null,
                postType = 'discussion',
                tags = [],
                attachments = []
            } = options;

            // Validate category exists and is not locked
            const category = await this.getCategory(categoryId);
            if (!category) {
                throw new Error('Category not found');
            }
            if (category.is_locked) {
                throw new Error('Category is locked');
            }

            const query = `
                INSERT INTO forum_posts (
                    title, content, category_id, author_id, parent_post_id, post_type
                ) VALUES ($1, $2, $3, $4, $5, $6)
                RETURNING *
            `;
            const values = [title, content, categoryId, authorId, parentPostId, postType];
            const result = await this.pool.query(query, values);
            const post = result.rows[0];

            // Add tags
            for (const tag of tags) {
                await this.addTagToPost(post.id, tag);
            }

            // Add attachments
            for (const attachment of attachments) {
                await this.addAttachmentToPost(post.id, attachment, authorId);
            }

            // Update parent post reply count if this is a reply
            if (parentPostId) {
                await this.updatePostReplyCount(parentPostId);
            }

            this.logger.info(`Forum post "${title}" created by user ${authorId}`);
            return post;
        } catch (error) {
            this.logger.error('Error creating forum post:', error);
            throw error;
        }
    }

    async updatePost(postId, authorId, updates) {
        try {
            const { title, content, tags } = updates;

            // Check if user owns the post or is a moderator
            const existingPost = await this.getPost(postId);
            if (!existingPost) {
                throw new Error('Post not found');
            }

            const isOwner = existingPost.author_id === authorId;
            const isModerator = await this.isUserModerator(existingPost.category_id, authorId);
            
            if (!isOwner && !isModerator) {
                throw new Error('Unauthorized to edit this post');
            }

            const query = `
                UPDATE forum_posts 
                SET 
                    title = COALESCE($1, title),
                    content = COALESCE($2, content),
                    updated_at = CURRENT_TIMESTAMP
                WHERE id = $3
                RETURNING *
            `;
            const result = await this.pool.query(query, [title, content, postId]);
            const post = result.rows[0];

            // Update tags if provided
            if (tags) {
                await this.updatePostTags(postId, tags);
            }

            this.logger.info(`Forum post updated: ${postId}`);
            return post;
        } catch (error) {
            this.logger.error('Error updating forum post:', error);
            throw error;
        }
    }

    async deletePost(postId, userId) {
        try {
            const existingPost = await this.getPost(postId);
            if (!existingPost) {
                throw new Error('Post not found');
            }

            const isOwner = existingPost.author_id === userId;
            const isModerator = await this.isUserModerator(existingPost.category_id, userId);
            
            if (!isOwner && !isModerator) {
                throw new Error('Unauthorized to delete this post');
            }

            const query = `
                UPDATE forum_posts 
                SET status = 'deleted', updated_at = CURRENT_TIMESTAMP
                WHERE id = $1
                RETURNING *
            `;
            const result = await this.pool.query(query, [postId]);
            
            // Log moderation action
            await this.logModerationAction({
                postId,
                moderatorId: userId,
                action: 'delete',
                reason: isOwner ? 'User deletion' : 'Moderator action'
            });

            this.logger.info(`Forum post deleted: ${postId}`);
            return result.rows[0];
        } catch (error) {
            this.logger.error('Error deleting forum post:', error);
            throw error;
        }
    }

    async getPost(postId) {
        try {
            const query = `
                SELECT fp.*, 
                       u.name as author_name, u.email as author_email,
                       fc.name as category_name,
                       COALESCE(votes.upvotes, 0) as upvotes,
                       COALESCE(votes.downvotes, 0) as downvotes,
                       COALESCE(votes.vote_score, 0) as vote_score
                FROM forum_posts fp
                JOIN users u ON fp.author_id = u.id
                JOIN forum_categories fc ON fp.category_id = fc.id
                LEFT JOIN (
                    SELECT 
                        post_id,
                        SUM(CASE WHEN vote_type = 'upvote' THEN 1 ELSE 0 END) as upvotes,
                        SUM(CASE WHEN vote_type = 'downvote' THEN 1 ELSE 0 END) as downvotes,
                        SUM(CASE WHEN vote_type = 'upvote' THEN 1 WHEN vote_type = 'downvote' THEN -1 ELSE 0 END) as vote_score
                    FROM forum_post_votes
                    GROUP BY post_id
                ) votes ON fp.id = votes.post_id
                WHERE fp.id = $1
            `;
            const result = await this.pool.query(query, [postId]);
            return result.rows[0];
        } catch (error) {
            this.logger.error('Error fetching forum post:', error);
            throw error;
        }
    }

    async getPosts(categoryId, options = {}) {
        try {
            const {
                limit = 20,
                offset = 0,
                sortBy = 'last_activity_at',
                sortOrder = 'DESC',
                postType = null,
                status = 'published',
                includeReplies = false
            } = options;

            let query = `
                SELECT fp.*, 
                       u.name as author_name, u.email as author_email,
                       COALESCE(votes.upvotes, 0) as upvotes,
                       COALESCE(votes.downvotes, 0) as downvotes,
                       COALESCE(votes.vote_score, 0) as vote_score
                FROM forum_posts fp
                JOIN users u ON fp.author_id = u.id
                LEFT JOIN (
                    SELECT 
                        post_id,
                        SUM(CASE WHEN vote_type = 'upvote' THEN 1 ELSE 0 END) as upvotes,
                        SUM(CASE WHEN vote_type = 'downvote' THEN 1 ELSE 0 END) as downvotes,
                        SUM(CASE WHEN vote_type = 'upvote' THEN 1 WHEN vote_type = 'downvote' THEN -1 ELSE 0 END) as vote_score
                    FROM forum_post_votes
                    GROUP BY post_id
                ) votes ON fp.id = votes.post_id
                WHERE fp.category_id = $1 AND fp.status = $2
            `;

            const values = [categoryId, status];
            let paramIndex = 3;

            if (postType) {
                query += ` AND fp.post_type = $${paramIndex}`;
                values.push(postType);
                paramIndex++;
            }

            if (!includeReplies) {
                query += ` AND fp.parent_post_id IS NULL`;
            }

            // Validate sort column
            const validSortColumns = ['created_at', 'last_activity_at', 'view_count', 'reply_count', 'vote_score'];
            const sortColumn = validSortColumns.includes(sortBy) ? sortBy : 'last_activity_at';
            const order = sortOrder.toUpperCase() === 'ASC' ? 'ASC' : 'DESC';

            query += ` ORDER BY fp.is_pinned DESC, fp.${sortColumn} ${order} LIMIT $${paramIndex} OFFSET $${paramIndex + 1}`;
            values.push(limit, offset);

            const result = await this.pool.query(query, values);
            return result.rows;
        } catch (error) {
            this.logger.error('Error fetching forum posts:', error);
            throw error;
        }
    }

    async getPostReplies(postId, options = {}) {
        try {
            const { limit = 50, offset = 0 } = options;

            const query = `
                SELECT fp.*, 
                       u.name as author_name, u.email as author_email,
                       COALESCE(votes.upvotes, 0) as upvotes,
                       COALESCE(votes.downvotes, 0) as downvotes,
                       COALESCE(votes.vote_score, 0) as vote_score
                FROM forum_posts fp
                JOIN users u ON fp.author_id = u.id
                LEFT JOIN (
                    SELECT 
                        post_id,
                        SUM(CASE WHEN vote_type = 'upvote' THEN 1 ELSE 0 END) as upvotes,
                        SUM(CASE WHEN vote_type = 'downvote' THEN 1 ELSE 0 END) as downvotes,
                        SUM(CASE WHEN vote_type = 'upvote' THEN 1 WHEN vote_type = 'downvote' THEN -1 ELSE 0 END) as vote_score
                    FROM forum_post_votes
                    GROUP BY post_id
                ) votes ON fp.id = votes.post_id
                WHERE fp.parent_post_id = $1 AND fp.status = 'published'
                ORDER BY fp.created_at ASC
                LIMIT $2 OFFSET $3
            `;
            const result = await this.pool.query(query, [postId, limit, offset]);
            return result.rows;
        } catch (error) {
            this.logger.error('Error fetching post replies:', error);
            throw error;
        }
    }

    // ==================== VOTING SYSTEM ====================

    async votePost(postId, userId, voteType) {
        try {
            if (!['upvote', 'downvote'].includes(voteType)) {
                throw new Error('Invalid vote type');
            }

            // Check if user already voted
            const existingVote = await this.pool.query(
                'SELECT vote_type FROM forum_post_votes WHERE post_id = $1 AND user_id = $2',
                [postId, userId]
            );

            if (existingVote.rows.length > 0) {
                if (existingVote.rows[0].vote_type === voteType) {
                    // Remove vote if same type
                    await this.pool.query(
                        'DELETE FROM forum_post_votes WHERE post_id = $1 AND user_id = $2',
                        [postId, userId]
                    );
                    this.logger.info(`Vote removed for post ${postId} by user ${userId}`);
                    return { action: 'removed', voteType };
                } else {
                    // Update vote type
                    await this.pool.query(
                        'UPDATE forum_post_votes SET vote_type = $1 WHERE post_id = $2 AND user_id = $3',
                        [voteType, postId, userId]
                    );
                    this.logger.info(`Vote updated for post ${postId} by user ${userId}`);
                    return { action: 'updated', voteType };
                }
            } else {
                // Add new vote
                await this.pool.query(
                    'INSERT INTO forum_post_votes (post_id, user_id, vote_type) VALUES ($1, $2, $3)',
                    [postId, userId, voteType]
                );
                this.logger.info(`Vote added for post ${postId} by user ${userId}`);
                return { action: 'added', voteType };
            }
        } catch (error) {
            this.logger.error('Error voting on post:', error);
            throw error;
        }
    }

    async getPostVotes(postId) {
        try {
            const query = `
                SELECT 
                    SUM(CASE WHEN vote_type = 'upvote' THEN 1 ELSE 0 END) as upvotes,
                    SUM(CASE WHEN vote_type = 'downvote' THEN 1 ELSE 0 END) as downvotes,
                    SUM(CASE WHEN vote_type = 'upvote' THEN 1 WHEN vote_type = 'downvote' THEN -1 ELSE 0 END) as vote_score
                FROM forum_post_votes
                WHERE post_id = $1
            `;
            const result = await this.pool.query(query, [postId]);
            return result.rows[0];
        } catch (error) {
            this.logger.error('Error fetching post votes:', error);
            throw error;
        }
    }

    // ==================== TAGS MANAGEMENT ====================

    async addTagToPost(postId, tagName) {
        try {
            const query = `
                INSERT INTO forum_post_tags (post_id, tag_name)
                VALUES ($1, $2)
                ON CONFLICT (post_id, tag_name) DO NOTHING
                RETURNING *
            `;
            const result = await this.pool.query(query, [postId, tagName.toLowerCase()]);
            return result.rows[0];
        } catch (error) {
            this.logger.error('Error adding tag to post:', error);
            throw error;
        }
    }

    async removeTagFromPost(postId, tagName) {
        try {
            const query = `
                DELETE FROM forum_post_tags 
                WHERE post_id = $1 AND tag_name = $2
                RETURNING *
            `;
            const result = await this.pool.query(query, [postId, tagName.toLowerCase()]);
            return result.rows[0];
        } catch (error) {
            this.logger.error('Error removing tag from post:', error);
            throw error;
        }
    }

    async updatePostTags(postId, tags) {
        try {
            // Remove existing tags
            await this.pool.query('DELETE FROM forum_post_tags WHERE post_id = $1', [postId]);
            
            // Add new tags
            for (const tag of tags) {
                await this.addTagToPost(postId, tag);
            }
        } catch (error) {
            this.logger.error('Error updating post tags:', error);
            throw error;
        }
    }

    async getPostTags(postId) {
        try {
            const query = `
                SELECT tag_name FROM forum_post_tags 
                WHERE post_id = $1 
                ORDER BY tag_name
            `;
            const result = await this.pool.query(query, [postId]);
            return result.rows.map(row => row.tag_name);
        } catch (error) {
            this.logger.error('Error fetching post tags:', error);
            throw error;
        }
    }

    async searchByTag(tagName, categoryId = null) {
        try {
            let query = `
                SELECT fp.*, 
                       u.name as author_name,
                       fpt.tag_name
                FROM forum_posts fp
                JOIN users u ON fp.author_id = u.id
                JOIN forum_post_tags fpt ON fp.id = fpt.post_id
                WHERE fpt.tag_name = $1 AND fp.status = 'published'
            `;
            const values = [tagName.toLowerCase()];
            let paramIndex = 2;

            if (categoryId) {
                query += ` AND fp.category_id = $${paramIndex}`;
                values.push(categoryId);
                paramIndex++;
            }

            query += ` ORDER BY fp.last_activity_at DESC LIMIT 50`;
            const result = await this.pool.query(query, values);
            return result.rows;
        } catch (error) {
            this.logger.error('Error searching posts by tag:', error);
            throw error;
        }
    }

    // ==================== ATTACHMENTS ====================

    async addAttachmentToPost(postId, attachment, uploadedBy) {
        try {
            const query = `
                INSERT INTO forum_post_attachments (
                    post_id, file_name, original_name, file_path, file_size, mime_type, uploaded_by
                ) VALUES ($1, $2, $3, $4, $5, $6, $7)
                RETURNING *
            `;
            const values = [
                postId, attachment.fileName, attachment.originalName, 
                attachment.filePath, attachment.fileSize, attachment.mimeType, uploadedBy
            ];
            const result = await this.pool.query(query, values);
            return result.rows[0];
        } catch (error) {
            this.logger.error('Error adding attachment to post:', error);
            throw error;
        }
    }

    async getPostAttachments(postId) {
        try {
            const query = `
                SELECT fpa.*, u.name as uploader_name
                FROM forum_post_attachments fpa
                LEFT JOIN users u ON fpa.uploaded_by = u.id
                WHERE fpa.post_id = $1
                ORDER BY fpa.created_at ASC
            `;
            const result = await this.pool.query(query, [postId]);
            return result.rows;
        } catch (error) {
            this.logger.error('Error fetching post attachments:', error);
            throw error;
        }
    }

    async deleteAttachment(attachmentId, userId) {
        try {
            // Verify ownership
            const attachment = await this.pool.query(
                'SELECT * FROM forum_post_attachments WHERE id = $1', 
                [attachmentId]
            );
            
            if (attachment.rows.length === 0) {
                throw new Error('Attachment not found');
            }

            const isOwner = attachment.rows[0].uploaded_by === userId;
            const post = await this.getPost(attachment.rows[0].post_id);
            const isModerator = await this.isUserModerator(post.category_id, userId);
            
            if (!isOwner && !isModerator) {
                throw new Error('Unauthorized to delete this attachment');
            }

            const query = 'DELETE FROM forum_post_attachments WHERE id = $1 RETURNING *';
            const result = await this.pool.query(query, [attachmentId]);
            
            this.logger.info(`Forum attachment deleted: ${attachmentId}`);
            return result.rows[0];
        } catch (error) {
            this.logger.error('Error deleting attachment:', error);
            throw error;
        }
    }

    // ==================== VIEWS & ANALYTICS ====================

    async recordPostView(postId, userId = null, ipAddress = null, userAgent = null) {
        try {
            const query = `
                INSERT INTO forum_post_views (post_id, user_id, ip_address, user_agent)
                VALUES ($1, $2, $3, $4)
            `;
            await this.pool.query(query, [postId, userId, ipAddress, userAgent]);

            // Update view count
            await this.pool.query(
                'UPDATE forum_posts SET view_count = view_count + 1 WHERE id = $1',
                [postId]
            );
        } catch (error) {
            this.logger.error('Error recording post view:', error);
        }
    }

    async getPostViews(postId, timeRange = '24 hours') {
        try {
            const query = `
                SELECT DATE_TRUNC('hour', viewed_at) as hour,
                       COUNT(*) as view_count
                FROM forum_post_views
                WHERE post_id = $1 
                AND viewed_at >= CURRENT_TIMESTAMP - INTERVAL $2
                GROUP BY DATE_TRUNC('hour', viewed_at)
                ORDER BY hour ASC
            `;
            const result = await this.pool.query(query, [postId, timeRange]);
            return result.rows;
        } catch (error) {
            this.logger.error('Error fetching post views:', error);
            throw error;
        }
    }

    // ==================== SEARCH ====================

    async searchPosts(query, options = {}) {
        try {
            const {
                categoryId = null,
                authorId = null,
                tags = [],
                dateFrom = null,
                dateTo = null,
                limit = 20,
                offset = 0
            } = options;

            let searchQuery = `
                SELECT fp.*, 
                       u.name as author_name,
                       fc.name as category_name,
                       COALESCE(votes.vote_score, 0) as vote_score,
                       array_agg(DISTINCT fpt.tag_name) FILTER (WHERE fpt.tag_name IS NOT NULL) as tags
                FROM forum_posts fp
                JOIN users u ON fp.author_id = u.id
                JOIN forum_categories fc ON fp.category_id = fc.id
                LEFT JOIN (
                    SELECT 
                        post_id,
                        SUM(CASE WHEN vote_type = 'upvote' THEN 1 WHEN vote_type = 'downvote' THEN -1 ELSE 0 END) as vote_score
                    FROM forum_post_votes
                    GROUP BY post_id
                ) votes ON fp.id = votes.post_id
                LEFT JOIN forum_post_tags fpt ON fp.id = fpt.post_id
                WHERE fp.status = 'published'
                AND (fp.title ILIKE $1 OR fp.content ILIKE $1)
            `;

            const values = [`%${query}%`];
            let paramIndex = 2;

            if (categoryId) {
                searchQuery += ` AND fp.category_id = $${paramIndex}`;
                values.push(categoryId);
                paramIndex++;
            }

            if (authorId) {
                searchQuery += ` AND fp.author_id = $${paramIndex}`;
                values.push(authorId);
                paramIndex++;
            }

            if (tags.length > 0) {
                searchQuery += ` AND EXISTS (
                    SELECT 1 FROM forum_post_tags fpt2 
                    WHERE fpt2.post_id = fp.id AND fpt2.tag_name = ANY($${paramIndex}::text[])
                )`;
                values.push(tags);
                paramIndex++;
            }

            if (dateFrom) {
                searchQuery += ` AND fp.created_at >= $${paramIndex}`;
                values.push(dateFrom);
                paramIndex++;
            }

            if (dateTo) {
                searchQuery += ` AND fp.created_at <= $${paramIndex}`;
                values.push(dateTo);
                paramIndex++;
            }

            searchQuery += `
                GROUP BY fp.id, u.name, fc.name, votes.vote_score
                ORDER BY fp.last_activity_at DESC
                LIMIT $${paramIndex} OFFSET $${paramIndex + 1}
            `;
            values.push(limit, offset);

            const result = await this.pool.query(searchQuery, values);
            return result.rows;
        } catch (error) {
            this.logger.error('Error searching posts:', error);
            throw error;
        }
    }

    // ==================== SUBSCRIPTIONS ====================

    async subscribeToCategory(userId, categoryId, subscriptionType = 'all') {
        try {
            const query = `
                INSERT INTO forum_subscriptions (user_id, category_id, subscription_type)
                VALUES ($1, $2, $3)
                ON CONFLICT (user_id, category_id, post_id)
                DO UPDATE SET subscription_type = EXCLUDED.subscription_type, is_active = true
                RETURNING *
            `;
            const result = await this.pool.query(query, [userId, categoryId, subscriptionType]);
            return result.rows[0];
        } catch (error) {
            this.logger.error('Error subscribing to category:', error);
            throw error;
        }
    }

    async subscribeToPost(userId, postId, subscriptionType = 'replies') {
        try {
            const query = `
                INSERT INTO forum_subscriptions (user_id, post_id, subscription_type)
                VALUES ($1, $2, $3)
                ON CONFLICT (user_id, category_id, post_id)
                DO UPDATE SET subscription_type = EXCLUDED.subscription_type, is_active = true
                RETURNING *
            `;
            const result = await this.pool.query(query, [userId, postId, subscriptionType]);
            return result.rows[0];
        } catch (error) {
            this.logger.error('Error subscribing to post:', error);
            throw error;
        }
    }

    async unsubscribeFromCategory(userId, categoryId) {
        try {
            const query = `
                UPDATE forum_subscriptions 
                SET is_active = false
                WHERE user_id = $1 AND category_id = $2 AND post_id IS NULL
                RETURNING *
            `;
            const result = await this.pool.query(query, [userId, categoryId]);
            return result.rows[0];
        } catch (error) {
            this.logger.error('Error unsubscribing from category:', error);
            throw error;
        }
    }

    async unsubscribeFromPost(userId, postId) {
        try {
            const query = `
                UPDATE forum_subscriptions 
                SET is_active = false
                WHERE user_id = $1 AND post_id = $2
                RETURNING *
            `;
            const result = await this.pool.query(query, [userId, postId]);
            return result.rows[0];
        } catch (error) {
            this.logger.error('Error unsubscribing from post:', error);
            throw error;
        }
    }

    async getUserSubscriptions(userId) {
        try {
            const query = `
                SELECT fs.*, 
                       fc.name as category_name,
                       fp.title as post_title
                FROM forum_subscriptions fs
                LEFT JOIN forum_categories fc ON fs.category_id = fc.id
                LEFT JOIN forum_posts fp ON fs.post_id = fp.id
                WHERE fs.user_id = $1 AND fs.is_active = true
                ORDER BY fs.created_at DESC
            `;
            const result = await this.pool.query(query, [userId]);
            return result.rows;
        } catch (error) {
            this.logger.error('Error fetching user subscriptions:', error);
            throw error;
        }
    }

    // ==================== MODERATION ====================

    async isUserModerator(categoryId, userId) {
        try {
            const query = `
                SELECT moderator_roles FROM forum_categories WHERE id = $1
            `;
            const result = await this.pool.query(query, [categoryId]);
            
            if (result.rows.length === 0) return false;
            
            const moderatorRoles = result.rows[0].moderator_roles || [];
            return moderatorRoles.includes('moderator') || moderatorRoles.includes('admin');
        } catch (error) {
            this.logger.error('Error checking moderator status:', error);
            return false;
        }
    }

    async moderatePost(postId, moderatorId, action, reason = null) {
        try {
            const post = await this.getPost(postId);
            if (!post) {
                throw new Error('Post not found');
            }

            const isModerator = await this.isUserModerator(post.category_id, moderatorId);
            if (!isModerator) {
                throw new Error('Unauthorized to moderate this post');
            }

            const updates = { status: post.status };
            let newStatus = post.status;

            switch (action) {
                case 'approve':
                    newStatus = 'published';
                    break;
                case 'reject':
                    newStatus = 'rejected';
                    break;
                case 'lock':
                    updates.isLocked = true;
                    break;
                case 'unlock':
                    updates.isLocked = false;
                    break;
                case 'pin':
                    updates.isPinned = true;
                    break;
                case 'unpin':
                    updates.isPinned = false;
                    break;
                case 'feature':
                    updates.isFeatured = true;
                    break;
                case 'unfeature':
                    updates.isFeatured = false;
                    break;
                default:
                    throw new Error('Invalid moderation action');
            }

            if (newStatus !== post.status) {
                updates.status = newStatus;
            }

            // Update the post
            const updateQuery = `
                UPDATE forum_posts 
                SET ${Object.keys(updates).map((key, index) => `${key} = $${index + 2}`).join(', ')}, 
                    updated_at = CURRENT_TIMESTAMP
                WHERE id = $1
                RETURNING *
            `;
            const result = await this.pool.query(updateQuery, [postId, ...Object.values(updates)]);

            // Log moderation action
            await this.logModerationAction({
                postId,
                moderatorId,
                action,
                reason,
                previousStatus: post.status,
                newStatus
            });

            this.logger.info(`Post ${postId} moderated: ${action} by user ${moderatorId}`);
            return result.rows[0];
        } catch (error) {
            this.logger.error('Error moderating post:', error);
            throw error;
        }
    }

    async logModerationAction(actionData) {
        try {
            const {
                postId,
                categoryId = null,
                moderatorId,
                action,
                reason = null,
                previousStatus = null,
                newStatus = null,
                metadata = {}
            } = actionData;

            const query = `
                INSERT INTO forum_moderation_logs (
                    post_id, category_id, moderator_id, action, reason,
                    previous_status, new_status, metadata
                ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
            `;
            const values = [
                postId, categoryId, moderatorId, action, reason,
                previousStatus, newStatus, JSON.stringify(metadata)
            ];
            await this.pool.query(query, values);
        } catch (error) {
            this.logger.error('Error logging moderation action:', error);
        }
    }

    async getModerationLog(categoryId = null, limit = 50) {
        try {
            let query = `
                SELECT fml.*, 
                       u.name as moderator_name,
                       fp.title as post_title,
                       fc.name as category_name
                FROM forum_moderation_logs fml
                JOIN users u ON fml.moderator_id = u.id
                LEFT JOIN forum_posts fp ON fml.post_id = fp.id
                LEFT JOIN forum_categories fc ON fml.category_id = fc.id
                WHERE 1=1
            `;
            const values = [];
            let paramIndex = 1;

            if (categoryId) {
                query += ` AND fml.category_id = $${paramIndex}`;
                values.push(categoryId);
                paramIndex++;
            }

            query += ` ORDER BY fml.created_at DESC LIMIT $${paramIndex}`;
            values.push(limit);

            const result = await this.pool.query(query, values);
            return result.rows;
        } catch (error) {
            this.logger.error('Error fetching moderation log:', error);
            throw error;
        }
    }

    // ==================== REPORTING ====================

    async reportPost(postId, reporterId, reason, description = null) {
        try {
            const query = `
                INSERT INTO forum_post_reports (post_id, reporter_id, reason, description)
                VALUES ($1, $2, $3, $4)
                RETURNING *
            `;
            const result = await this.pool.query(query, [postId, reporterId, reason, description]);
            
            this.logger.info(`Post ${postId} reported by user ${reporterId}: ${reason}`);
            return result.rows[0];
        } catch (error) {
            this.logger.error('Error reporting post:', error);
            throw error;
        }
    }

    async getPostReports(status = 'pending', limit = 50) {
        try {
            const query = `
                SELECT fpr.*, 
                       fp.title as post_title,
                       fp.content as post_content,
                       u1.name as reporter_name,
                       u2.name as post_author_name
                FROM forum_post_reports fpr
                JOIN forum_posts fp ON fpr.post_id = fp.id
                JOIN users u1 ON fpr.reporter_id = u1.id
                JOIN users u2 ON fp.author_id = u2.id
                WHERE fpr.status = $1
                ORDER BY fpr.created_at DESC
                LIMIT $2
            `;
            const result = await this.pool.query(query, [status, limit]);
            return result.rows;
        } catch (error) {
            this.logger.error('Error fetching post reports:', error);
            throw error;
        }
    }

    async resolvePostReport(reportId, moderatorId, resolutionNotes = null) {
        try {
            const query = `
                UPDATE forum_post_reports 
                SET status = 'resolved', 
                    resolved_by = $1, 
                    resolved_at = CURRENT_TIMESTAMP,
                    resolution_notes = $2
                WHERE id = $3
                RETURNING *
            `;
            const result = await this.pool.query(query, [moderatorId, resolutionNotes, reportId]);
            
            if (result.rows.length === 0) {
                throw new Error('Report not found');
            }
            
            this.logger.info(`Report ${reportId} resolved by user ${moderatorId}`);
            return result.rows[0];
        } catch (error) {
            this.logger.error('Error resolving post report:', error);
            throw error;
        }
    }

    // ==================== UTILITY METHODS ====================

    async updatePostReplyCount(postId) {
        try {
            const query = `
                UPDATE forum_posts 
                SET reply_count = (
                    SELECT COUNT(*) FROM forum_posts 
                    WHERE parent_post_id = $1 AND status = 'published'
                ),
                last_reply_at = (
                    SELECT MAX(created_at) FROM forum_posts 
                    WHERE parent_post_id = $1 AND status = 'published'
                ),
                last_activity_at = CURRENT_TIMESTAMP,
                updated_at = CURRENT_TIMESTAMP
                WHERE id = $1
            `;
            await this.pool.query(query, [postId]);
        } catch (error) {
            this.logger.error('Error updating post reply count:', error);
        }
    }

    async getTrendingPosts(categoryId = null, timeRange = '7 days', limit = 10) {
        try {
            let query = `
                SELECT fp.*, 
                       u.name as author_name,
                       fc.name as category_name,
                       COALESCE(votes.vote_score, 0) as vote_score,
                       COALESCE(views.view_count, 0) as recent_views
                FROM forum_posts fp
                JOIN users u ON fp.author_id = u.id
                JOIN forum_categories fc ON fp.category_id = fc.id
                LEFT JOIN (
                    SELECT 
                        post_id,
                        SUM(CASE WHEN vote_type = 'upvote' THEN 1 WHEN vote_type = 'downvote' THEN -1 ELSE 0 END) as vote_score
                    FROM forum_post_votes
                    GROUP BY post_id
                ) votes ON fp.id = votes.post_id
                LEFT JOIN (
                    SELECT post_id, COUNT(*) as view_count
                    FROM forum_post_views
                    WHERE viewed_at >= CURRENT_TIMESTAMP - INTERVAL $1
                    GROUP BY post_id
                ) views ON fp.id = views.post_id
                WHERE fp.status = 'published' AND fp.parent_post_id IS NULL
                AND fp.created_at >= CURRENT_TIMESTAMP - INTERVAL $1
            `;
            
            const values = [timeRange];
            let paramIndex = 2;

            if (categoryId) {
                query += ` AND fp.category_id = $${paramIndex}`;
                values.push(categoryId);
                paramIndex++;
            }

            query += ` ORDER BY (COALESCE(votes.vote_score, 0) + COALESCE(views.view_count, 0) * 0.1) DESC LIMIT $${paramIndex}`;
            values.push(limit);

            const result = await this.pool.query(query, values);
            return result.rows;
        } catch (error) {
            this.logger.error('Error fetching trending posts:', error);
            throw error;
        }
    }

    async getForumStatistics(categoryId = null, dateRange = '30 days') {
        try {
            let query = `
                SELECT 
                    COUNT(*) as total_posts,
                    COUNT(CASE WHEN parent_post_id IS NULL THEN 1 END) as total_topics,
                    COUNT(CASE WHEN parent_post_id IS NOT NULL THEN 1 END) as total_replies,
                    COUNT(DISTINCT author_id) as unique_authors,
                    SUM(view_count) as total_views,
                    AVG(CASE WHEN parent_post_id IS NULL THEN reply_count END) as avg_replies_per_topic
                FROM forum_posts
                WHERE status = 'published' 
                AND created_at >= CURRENT_TIMESTAMP - INTERVAL $1
            `;
            
            const values = [dateRange];
            let paramIndex = 2;

            if (categoryId) {
                query += ` AND category_id = $${paramIndex}`;
                values.push(categoryId);
                paramIndex++;
            }

            const result = await this.pool.query(query, values);
            return result.rows[0];
        } catch (error) {
            this.logger.error('Error fetching forum statistics:', error);
            throw error;
        }
    }

    // ==================== CLEANUP & HEALTH ====================

    async cleanup() {
        try {
            if (this.pool) {
                await this.pool.end();
            }
            this.logger.info('Discussion Forum Engine cleaned up');
        } catch (error) {
            this.logger.error('Error during cleanup:', error);
        }
    }

    getHealthStatus() {
        return {
            engine: 'Discussion Forum',
            status: 'healthy',
            database: this.pool ? 'connected' : 'disconnected',
            timestamp: new Date().toISOString()
        };
    }
}

module.exports = new DiscussionForumEngine();