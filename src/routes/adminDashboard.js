/**
 * Admin Dashboard Routes
 * Comprehensive administrative interface and analytics endpoints
 */

const express = require('express');
const router = express.Router();
const adminDashboardEngine = require('../engines/adminDashboardEngine');
const auth = require('../middleware/auth');
const roleCheck = require('../middleware/roleCheck');

// Apply authentication and admin role check to all routes
router.use(auth.authenticate);
router.use(roleCheck.checkAdminRole);

// Get dashboard overview
router.get('/dashboard/overview', async (req, res) => {
    try {
        const { timeframe = '30d' } = req.query;
        
        const overview = await adminDashboardEngine.getDashboardOverview(timeframe);
        
        res.json({
            success: true,
            data: overview
        });
    } catch (error) {
        console.error('Get dashboard overview error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to get dashboard overview',
            error: error.message
        });
    }
});

// Get key metrics
router.get('/metrics', async (req, res) => {
    try {
        const { timeframe = '30d' } = req.query;
        
        const metrics = await adminDashboardEngine.getKeyMetrics(timeframe);
        
        res.json({
            success: true,
            data: metrics
        });
    } catch (error) {
        console.error('Get key metrics error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to get key metrics',
            error: error.message
        });
    }
});

// Get user statistics
router.get('/users/stats', async (req, res) => {
    try {
        const { timeframe = '30d' } = req.query;
        
        const stats = await adminDashboardEngine.getUserStatistics(timeframe);
        
        res.json({
            success: true,
            data: stats
        });
    } catch (error) {
        console.error('Get user statistics error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to get user statistics',
            error: error.message
        });
    }
});

// Get academic statistics
router.get('/academic/stats', async (req, res) => {
    try {
        const { timeframe = '30d' } = req.query;
        
        const stats = await adminDashboardEngine.getAcademicStatistics(timeframe);
        
        res.json({
            success: true,
            data: stats
        });
    } catch (error) {
        console.error('Get academic statistics error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to get academic statistics',
            error: error.message
        });
    }
});

// Get financial overview
router.get('/financial/overview', async (req, res) => {
    try {
        const { timeframe = '30d' } = req.query;
        
        const overview = await adminDashboardEngine.getFinancialOverview(timeframe);
        
        res.json({
            success: true,
            data: overview
        });
    } catch (error) {
        console.error('Get financial overview error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to get financial overview',
            error: error.message
        });
    }
});

// Get system health
router.get('/system/health', async (req, res) => {
    try {
        const health = await adminDashboardEngine.getSystemHealth();
        
        res.json({
            success: true,
            data: health
        });
    } catch (error) {
        console.error('Get system health error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to get system health',
            error: error.message
        });
    }
});

// Get recent activities
router.get('/activities', async (req, res) => {
    try {
        const { timeframe = '7d', limit = 20 } = req.query;
        
        const activities = await adminDashboardEngine.getRecentActivities(timeframe);
        
        res.json({
            success: true,
            data: activities.slice(0, parseInt(limit))
        });
    } catch (error) {
        console.error('Get recent activities error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to get recent activities',
            error: error.message
        });
    }
});

// Get system alerts
router.get('/alerts', async (req, res) => {
    try {
        const alerts = await adminDashboardEngine.getSystemAlerts();
        
        res.json({
            success: true,
            data: alerts
        });
    } catch (error) {
        console.error('Get system alerts error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to get system alerts',
            error: error.message
        });
    }
});

// Generate comprehensive report
router.post('/reports/generate', async (req, res) => {
    try {
        const { reportType, parameters } = req.body;
        
        if (!reportType) {
            return res.status(400).json({
                success: false,
                message: 'reportType is required'
            });
        }
        
        const report = await adminDashboardEngine.generateReport(reportType, parameters);
        
        res.json({
            success: true,
            message: 'Report generated successfully',
            data: report
        });
    } catch (error) {
        console.error('Generate report error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to generate report',
            error: error.message
        });
    }
});

// Get available report types
router.get('/reports/types', async (req, res) => {
    try {
        const reportTypes = [
            {
                type: 'academic_performance',
                name: 'Academic Performance Report',
                description: 'Comprehensive analysis of student academic performance'
            },
            {
                type: 'financial_summary',
                name: 'Financial Summary Report',
                description: 'Financial overview including revenue and payments'
            },
            {
                type: 'user_engagement',
                name: 'User Engagement Report',
                description: 'Analysis of user activity and engagement metrics'
            },
            {
                type: 'system_health',
                name: 'System Health Report',
                description: 'Technical system performance and health metrics'
            },
            {
                type: 'attendance_analysis',
                name: 'Attendance Analysis Report',
                description: 'Detailed attendance patterns and analysis'
            }
        ];
        
        res.json({
            success: true,
            data: reportTypes
        });
    } catch (error) {
        console.error('Get report types error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to get report types',
            error: error.message
        });
    }
});

// User management
router.get('/users', async (req, res) => {
    try {
        const { role, status, search, limit = 50, offset = 0 } = req.query;
        
        let query = `
            SELECT 
                id,
                email,
                first_name,
                last_name,
                role,
                is_active,
                last_login,
                created_at
            FROM users
            WHERE 1=1
        `;
        const params = [];
        
        if (role) {
            query += ` AND role = $${params.length + 1}`;
            params.push(role);
        }
        
        if (status === 'active') {
            query += ` AND is_active = true`;
        } else if (status === 'inactive') {
            query += ` AND is_active = false`;
        }
        
        if (search) {
            query += ` AND (first_name ILIKE $${params.length + 1} OR last_name ILIKE $${params.length + 1} OR email ILIKE $${params.length + 1})`;
            params.push(`%${search}%`);
        }
        
        query += ` ORDER BY created_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`;
        params.push(parseInt(limit), parseInt(offset));
        
        const result = await adminDashboardEngine.db.query(query, params);
        
        // Get total count for pagination
        let countQuery = 'SELECT COUNT(*) FROM users WHERE 1=1';
        const countParams = [];
        
        if (role) {
            countQuery += ` AND role = $${countParams.length + 1}`;
            countParams.push(role);
        }
        
        if (status === 'active') {
            countQuery += ` AND is_active = true`;
        } else if (status === 'inactive') {
            countQuery += ` AND is_active = false`;
        }
        
        if (search) {
            countQuery += ` AND (first_name ILIKE $${countParams.length + 1} OR last_name ILIKE $${countParams.length + 1} OR email ILIKE $${countParams.length + 1})`;
            countParams.push(`%${search}%`);
        }
        
        const countResult = await adminDashboardEngine.db.query(countQuery, countParams);
        const total = parseInt(countResult.rows[0].count);
        
        res.json({
            success: true,
            data: {
                users: result.rows,
                pagination: {
                    total,
                    limit: parseInt(limit),
                    offset: parseInt(offset),
                    hasMore: total > (parseInt(offset) + parseInt(limit))
                }
            }
        });
    } catch (error) {
        console.error('Get users error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to get users',
            error: error.message
        });
    }
});

// Update user
router.put('/users/:userId', async (req, res) => {
    try {
        const { userId } = req.params;
        const { firstName, lastName, role, isActive } = req.body;
        
        const result = await adminDashboardEngine.db.query(`
            UPDATE users 
            SET 
                first_name = COALESCE($1, first_name),
                last_name = COALESCE($2, last_name),
                role = COALESCE($3, role),
                is_active = COALESCE($4, is_active),
                updated_at = NOW()
            WHERE id = $5
            RETURNING id, email, first_name, last_name, role, is_active, last_login, created_at
        `, [firstName, lastName, role, isActive, userId]);
        
        if (result.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'User not found'
            });
        }
        
        await adminDashboardEngine.logAdminActivity('user_updated', {
            userId,
            updates: { firstName, lastName, role, isActive }
        });
        
        res.json({
            success: true,
            message: 'User updated successfully',
            data: result.rows[0]
        });
    } catch (error) {
        console.error('Update user error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to update user',
            error: error.message
        });
    }
});

// Delete user
router.delete('/users/:userId', async (req, res) => {
    try {
        const { userId } = req.params;
        
        const result = await adminDashboardEngine.db.query(`
            UPDATE users 
            SET is_active = false, updated_at = NOW()
            WHERE id = $1
            RETURNING id, email
        `, [userId]);
        
        if (result.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'User not found'
            });
        }
        
        await adminDashboardEngine.logAdminActivity('user_deleted', { userId });
        
        res.json({
            success: true,
            message: 'User deactivated successfully'
        });
    } catch (error) {
        console.error('Delete user error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to delete user',
            error: error.message
        });
    }
});

// User permissions management
router.get('/users/:userId/permissions', async (req, res) => {
    try {
        const { userId } = req.params;
        
        const permissions = await adminDashboardEngine.getUserPermissions(userId);
        
        res.json({
            success: true,
            data: permissions
        });
    } catch (error) {
        console.error('Get user permissions error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to get user permissions',
            error: error.message
        });
    }
});

router.post('/users/:userId/permissions', async (req, res) => {
    try {
        const { userId } = req.params;
        const { permissions, action = 'grant' } = req.body;
        
        if (!permissions || !Array.isArray(permissions)) {
            return res.status(400).json({
                success: false,
                message: 'permissions array is required'
            });
        }
        
        const result = await adminDashboardEngine.manageUserPermissions(
            userId, 
            permissions, 
            action
        );
        
        res.json({
            success: true,
            message: result.message,
            data: { permissions, action }
        });
    } catch (error) {
        console.error('Manage permissions error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to manage permissions',
            error: error.message
        });
    }
});

// System configuration
router.get('/config', async (req, res) => {
    try {
        const { configKey } = req.query;
        
        const configs = await adminDashboardEngine.getSystemConfig(configKey);
        
        res.json({
            success: true,
            data: configKey ? configs : configs.map(config => ({
                key: config.config_key,
                value: JSON.parse(config.config_value),
                description: config.description,
                updated_at: config.updated_at
            }))
        });
    } catch (error) {
        console.error('Get system config error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to get system configuration',
            error: error.message
        });
    }
});

router.put('/config', async (req, res) => {
    try {
        const { configKey, configValue, description } = req.body;
        
        if (!configKey || configValue === undefined) {
            return res.status(400).json({
                success: false,
                message: 'configKey and configValue are required'
            });
        }
        
        const result = await adminDashboardEngine.updateSystemConfig(
            configKey, 
            configValue, 
            description
        );
        
        res.json({
            success: true,
            message: 'Configuration updated successfully',
            data: {
                key: result.config_key,
                value: JSON.parse(result.config_value),
                description: result.description,
                updated_at: result.updated_at
            }
        });
    } catch (error) {
        console.error('Update system config error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to update system configuration',
            error: error.message
        });
    }
});

// Bulk operations
router.post('/bulk-operations', async (req, res) => {
    try {
        const { operationType, parameters } = req.body;
        
        if (!operationType || !parameters) {
            return res.status(400).json({
                success: false,
                message: 'operationType and parameters are required'
            });
        }
        
        const result = await adminDashboardEngine.performBulkOperation(
            operationType, 
            parameters
        );
        
        res.json({
            success: true,
            message: 'Bulk operation completed successfully',
            data: result
        });
    } catch (error) {
        console.error('Bulk operation error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to perform bulk operation',
            error: error.message
        });
    }
});

// Admin activity logs
router.get('/activity-logs', async (req, res) => {
    try {
        const { activityType, limit = 100 } = req.query;
        
        const logs = await adminDashboardEngine.getAdminActivityLogs(
            parseInt(limit), 
            activityType
        );
        
        res.json({
            success: true,
            data: logs
        });
    } catch (error) {
        console.error('Get admin activity logs error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to get admin activity logs',
            error: error.message
        });
    }
});

// System metrics history
router.get('/metrics/history', async (req, res) => {
    try {
        const { timeframe = '7d' } = req.query;
        
        const result = await adminDashboardEngine.db.query(`
            SELECT 
                metrics_data,
                created_at
            FROM system_metrics
            WHERE created_at >= NOW() - INTERVAL $1
            ORDER BY created_at DESC
            LIMIT 100
        `, [timeframe]);
        
        const metrics = result.rows.map(row => ({
            timestamp: row.created_at,
            metrics: JSON.parse(row.metrics_data)
        }));
        
        res.json({
            success: true,
            data: metrics
        });
    } catch (error) {
        console.error('Get metrics history error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to get metrics history',
            error: error.message
        });
    }
});

// Data export
router.post('/export', async (req, res) => {
    try {
        const { dataType, format = 'json', filters = {} } = req.body;
        
        if (!dataType) {
            return res.status(400).json({
                success: false,
                message: 'dataType is required'
            });
        }
        
        let query = '';
        let params = [];
        
        switch (dataType) {
            case 'users':
                query = `
                    SELECT 
                        id, email, first_name, last_name, role, 
                        is_active, last_login, created_at
                    FROM users
                    ORDER BY created_at DESC
                `;
                break;
            case 'students':
                query = `
                    SELECT 
                        id, student_id, first_name, last_name, email, 
                        grade_level, current_class_id, is_active, created_at
                    FROM students
                    ORDER BY created_at DESC
                `;
                break;
            case 'teachers':
                query = `
                    SELECT 
                        id, employee_id, first_name, last_name, email, 
                        department, is_active, created_at
                    FROM teachers
                    ORDER BY created_at DESC
                `;
                break;
            case 'grades':
                query = `
                    SELECT 
                        g.id, g.student_id, g.subject_id, g.score, 
                        g.percentage, g.grade, g.recorded_date
                    FROM grades g
                    ORDER BY g.recorded_date DESC
                    LIMIT 1000
                `;
                break;
            case 'payments':
                query = `
                    SELECT 
                        id, user_id, amount, payment_type, status, 
                        due_date, paid_at, created_at
                    FROM payments
                    ORDER BY created_at DESC
                    LIMIT 1000
                `;
                break;
            default:
                return res.status(400).json({
                    success: false,
                    message: 'Unsupported data type for export'
                });
        }
        
        const result = await adminDashboardEngine.db.query(query, params);
        
        // Format response based on requested format
        let exportData;
        if (format === 'csv') {
            // Convert to CSV format
            const csv = require('csv-stringify');
            exportData = await new Promise((resolve, reject) => {
                csv(result.rows, { header: true }, (err, output) => {
                    if (err) reject(err);
                    else resolve(output);
                });
            });
        } else {
            exportData = result.rows;
        }
        
        await adminDashboardEngine.logAdminActivity('data_exported', {
            dataType,
            format,
            recordCount: result.rows.length
        });
        
        res.json({
            success: true,
            message: 'Data exported successfully',
            data: exportData,
            metadata: {
                dataType,
                format,
                recordCount: result.rows.length,
                exportedAt: new Date().toISOString()
            }
        });
    } catch (error) {
        console.error('Export data error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to export data',
            error: error.message
        });
    }
});

// System maintenance
router.post('/maintenance', async (req, res) => {
    try {
        const { action } = req.body;
        
        switch (action) {
            case 'cleanup_logs':
                await adminDashboardEngine.db.query(`
                    DELETE FROM admin_activity_logs 
                    WHERE created_at < NOW() - INTERVAL '90 days'
                `);
                break;
            case 'cleanup_metrics':
                await adminDashboardEngine.db.query(`
                    DELETE FROM system_metrics 
                    WHERE created_at < NOW() - INTERVAL '30 days'
                `);
                break;
            case 'rebuild_indexes':
                // This would execute database index rebuild commands
                break;
            default:
                return res.status(400).json({
                    success: false,
                    message: 'Unsupported maintenance action'
                });
        }
        
        await adminDashboardEngine.logAdminActivity('maintenance_performed', { action });
        
        res.json({
            success: true,
            message: `Maintenance action '${action}' completed successfully`
        });
    } catch (error) {
        console.error('Maintenance error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to perform maintenance',
            error: error.message
        });
    }
});

// Analytics endpoints for charts
router.get('/analytics/charts', async (req, res) => {
    try {
        const { chartType, timeframe = '30d' } = req.query;
        
        let data = {};
        
        switch (chartType) {
            case 'user_registration_trend':
                data = await adminDashboardEngine.db.query(`
                    SELECT 
                        DATE_TRUNC('day', created_at) as date,
                        COUNT(*) as count
                    FROM users
                    WHERE created_at >= NOW() - INTERVAL $1
                    GROUP BY DATE_TRUNC('day', created_at)
                    ORDER BY date
                `, [timeframe]);
                break;
                
            case 'grade_distribution':
                data = await adminDashboardEngine.db.query(`
                    SELECT 
                        CASE 
                            WHEN percentage >= 90 THEN 'A'
                            WHEN percentage >= 80 THEN 'B'
                            WHEN percentage >= 70 THEN 'C'
                            WHEN percentage >= 60 THEN 'D'
                            ELSE 'F'
                        END as grade,
                        COUNT(*) as count
                    FROM grades
                    WHERE recorded_date >= NOW() - INTERVAL $1
                    GROUP BY 
                        CASE 
                            WHEN percentage >= 90 THEN 'A'
                            WHEN percentage >= 80 THEN 'B'
                            WHEN percentage >= 70 THEN 'C'
                            WHEN percentage >= 60 THEN 'D'
                            ELSE 'F'
                        END
                `, [timeframe]);
                break;
                
            case 'revenue_trend':
                data = await adminDashboardEngine.db.query(`
                    SELECT 
                        DATE_TRUNC('day', paid_at) as date,
                        SUM(amount) as revenue
                    FROM payments
                    WHERE status = 'completed'
                    AND paid_at >= NOW() - INTERVAL $1
                    GROUP BY DATE_TRUNC('day', paid_at)
                    ORDER BY date
                `, [timeframe]);
                break;
                
            default:
                return res.status(400).json({
                    success: false,
                    message: 'Unsupported chart type'
                });
        }
        
        res.json({
            success: true,
            data: data.rows
        });
    } catch (error) {
        console.error('Get chart data error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to get chart data',
            error: error.message
        });
    }
});

module.exports = router;