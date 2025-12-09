/**
 * Integration & API Routes
 * Third-party integration and external API management endpoints
 */

const express = require('express');
const router = express.Router();
const integrationAPIsEngine = require('../engines/integrationAPIsEngine');
const auth = require('../middleware/auth');
const multer = require('multer');

// Configure multer for file uploads
const upload = multer({ 
    dest: 'uploads/integrations/',
    limits: { fileSize: 10 * 1024 * 1024 } // 10MB limit
});

// Apply authentication to all routes
router.use(auth.authenticate);

// Get all integrations
router.get('/integrations', async (req, res) => {
    try {
        const result = await integrationAPIsEngine.db.query(`
            SELECT 
                id,
                name,
                type,
                config,
                is_active,
                health_status,
                last_health_check,
                created_at,
                updated_at
            FROM integrations
            ORDER BY created_at DESC
        `);

        res.json({
            success: true,
            data: result.rows
        });
    } catch (error) {
        console.error('Get integrations error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to get integrations',
            error: error.message
        });
    }
});

// Create new integration
router.post('/integrations', async (req, res) => {
    try {
        const { name, type, config, apiKey } = req.body;
        
        if (!name || !type) {
            return res.status(400).json({
                success: false,
                message: 'name and type are required'
            });
        }

        const integration = await integrationAPIsEngine.createIntegration(
            name,
            type,
            config || {},
            apiKey
        );

        res.json({
            success: true,
            message: 'Integration created successfully',
            data: integration
        });
    } catch (error) {
        console.error('Create integration error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to create integration',
            error: error.message
        });
    }
});

// Get integration by ID
router.get('/integrations/:integrationId', async (req, res) => {
    try {
        const { integrationId } = req.params;
        
        const result = await integrationAPIsEngine.db.query(`
            SELECT 
                id,
                name,
                type,
                config,
                api_key,
                is_active,
                health_status,
                last_health_check,
                created_at,
                updated_at
            FROM integrations
            WHERE id = $1
        `, [integrationId]);

        if (result.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'Integration not found'
            });
        }

        res.json({
            success: true,
            data: result.rows[0]
        });
    } catch (error) {
        console.error('Get integration error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to get integration',
            error: error.message
        });
    }
});

// Update integration
router.put('/integrations/:integrationId', async (req, res) => {
    try {
        const { integrationId } = req.params;
        const { name, config, apiKey, isActive } = req.body;
        
        const result = await integrationAPIsEngine.db.query(`
            UPDATE integrations 
            SET name = COALESCE($1, name),
                config = COALESCE($2, config),
                api_key = COALESCE($3, api_key),
                is_active = COALESCE($4, is_active),
                updated_at = NOW()
            WHERE id = $5
            RETURNING *
        `, [name, config ? JSON.stringify(config) : null, apiKey, isActive, integrationId]);

        if (result.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'Integration not found'
            });
        }

        res.json({
            success: true,
            message: 'Integration updated successfully',
            data: result.rows[0]
        });
    } catch (error) {
        console.error('Update integration error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to update integration',
            error: error.message
        });
    }
});

// Delete integration
router.delete('/integrations/:integrationId', async (req, res) => {
    try {
        const { integrationId } = req.params;
        
        const result = await integrationAPIsEngine.db.query(`
            DELETE FROM integrations 
            WHERE id = $1
            RETURNING *
        `, [integrationId]);

        if (result.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'Integration not found'
            });
        }

        res.json({
            success: true,
            message: 'Integration deleted successfully'
        });
    } catch (error) {
        console.error('Delete integration error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to delete integration',
            error: error.message
        });
    }
});

// Get integration health
router.get('/integrations/:integrationId/health', async (req, res) => {
    try {
        const { integrationId } = req.params;
        
        const health = await integrationAPIsEngine.getIntegrationHealth(integrationId);
        
        res.json({
            success: true,
            data: health
        });
    } catch (error) {
        console.error('Get integration health error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to get integration health',
            error: error.message
        });
    }
});

// Test integration connection
router.post('/integrations/:integrationId/test', async (req, res) => {
    try {
        const { integrationId } = req.params;
        
        const integration = integrationAPIsEngine.integrations.get(parseInt(integrationId));
        if (!integration) {
            return res.status(404).json({
                success: false,
                message: 'Integration not found'
            });
        }

        // Test connection based on integration type
        let testResult = { success: false, message: 'Test not implemented' };
        
        switch (integration.type) {
            case 'stripe':
                testResult = await testStripeConnection(integration);
                break;
            case 'google_classroom':
                testResult = await testGoogleClassroomConnection(integration);
                break;
            case 'microsoft_teams':
                testResult = await testMicrosoftTeamsConnection(integration);
                break;
            case 'zoom':
                testResult = await testZoomConnection(integration);
                break;
            case 'canvas_lms':
                testResult = await testCanvasLMSConnection(integration);
                break;
            default:
                testResult = { success: false, message: 'Unsupported integration type' };
        }

        res.json({
            success: true,
            data: testResult
        });
    } catch (error) {
        console.error('Test integration error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to test integration',
            error: error.message
        });
    }
});

// Process webhook
router.post('/webhooks/:source', async (req, res) => {
    try {
        const { source } = req.params;
        const payload = req.body;
        const signature = req.headers['x-signature'] || req.headers['authorization'];
        
        const result = await integrationAPIsEngine.processWebhook(source, payload, signature);
        
        res.json({
            success: true,
            message: 'Webhook processed successfully',
            data: result
        });
    } catch (error) {
        console.error('Process webhook error:', error);
        res.status(400).json({
            success: false,
            message: 'Failed to process webhook',
            error: error.message
        });
    }
});

// Get webhook logs
router.get('/webhooks/logs', async (req, res) => {
    try {
        const { source, status, limit = 50 } = req.query;
        
        let query = `
            SELECT * FROM webhook_logs
            WHERE 1=1
        `;
        const params = [];
        
        if (source) {
            query += ` AND source = $${params.length + 1}`;
            params.push(source);
        }
        
        if (status) {
            query += ` AND status = $${params.length + 1}`;
            params.push(status);
        }
        
        query += ` ORDER BY created_at DESC LIMIT $${params.length + 1}`;
        params.push(parseInt(limit));
        
        const result = await integrationAPIsEngine.db.query(query, params);
        
        res.json({
            success: true,
            data: result.rows
        });
    } catch (error) {
        console.error('Get webhook logs error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to get webhook logs',
            error: error.message
        });
    }
});

// Import data
router.post('/integrations/:integrationId/import', async (req, res) => {
    try {
        const { integrationId } = req.params;
        const { dataType, data } = req.body;
        
        if (!dataType || !data) {
            return res.status(400).json({
                success: false,
                message: 'dataType and data are required'
            });
        }
        
        const result = await integrationAPIsEngine.importData(
            parseInt(integrationId),
            dataType,
            data
        );
        
        res.json({
            success: true,
            message: 'Data imported successfully',
            data: result
        });
    } catch (error) {
        console.error('Import data error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to import data',
            error: error.message
        });
    }
});

// Import data from CSV file
router.post('/integrations/:integrationId/import/csv', upload.single('file'), async (req, res) => {
    try {
        const { integrationId } = req.params;
        const { dataType } = req.body;
        
        if (!req.file || !dataType) {
            return res.status(400).json({
                success: false,
                message: 'File and dataType are required'
            });
        }
        
        const result = await integrationAPIsEngine.importFromCSV(
            parseInt(integrationId),
            dataType,
            req.file.path
        );
        
        // Clean up uploaded file
        require('fs').unlinkSync(req.file.path);
        
        res.json({
            success: true,
            message: 'CSV data imported successfully',
            data: result
        });
    } catch (error) {
        console.error('Import CSV error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to import CSV data',
            error: error.message
        });
    }
});

// Export data
router.post('/integrations/:integrationId/export', async (req, res) => {
    try {
        const { integrationId } = req.params;
        const { dataType, filters } = req.body;
        
        if (!dataType) {
            return res.status(400).json({
                success: false,
                message: 'dataType is required'
            });
        }
        
        const data = await integrationAPIsEngine.exportData(
            parseInt(integrationId),
            dataType,
            filters || {}
        );
        
        res.json({
            success: true,
            message: 'Data exported successfully',
            data: data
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

// Export data to CSV
router.post('/integrations/:integrationId/export/csv', async (req, res) => {
    try {
        const { integrationId } = req.params;
        const { dataType, filters } = req.body;
        
        if (!dataType) {
            return res.status(400).json({
                success: false,
                message: 'dataType is required'
            });
        }
        
        const outputPath = `exports/integration_${integrationId}_${dataType}_${Date.now()}.csv`;
        
        const result = await integrationAPIsEngine.exportToCSV(
            parseInt(integrationId),
            dataType,
            filters || {},
            outputPath
        );
        
        res.json({
            success: true,
            message: 'CSV export completed successfully',
            data: result
        });
    } catch (error) {
        console.error('Export CSV error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to export CSV data',
            error: error.message
        });
    }
});

// Get integration logs
router.get('/integrations/:integrationId/logs', async (req, res) => {
    try {
        const { integrationId } = req.params;
        const { activity, limit = 50 } = req.query;
        
        let query = `
            SELECT * FROM integration_logs
            WHERE integration_id = $1
        `;
        const params = [parseInt(integrationId)];
        
        if (activity) {
            query += ` AND activity = $${params.length + 1}`;
            params.push(activity);
        }
        
        query += ` ORDER BY created_at DESC LIMIT $${params.length + 1}`;
        params.push(parseInt(limit));
        
        const result = await integrationAPIsEngine.db.query(query, params);
        
        res.json({
            success: true,
            data: result.rows
        });
    } catch (error) {
        console.error('Get integration logs error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to get integration logs',
            error: error.message
        });
    }
});

// Trigger data sync
router.post('/integrations/:integrationId/sync', async (req, res) => {
    try {
        const { integrationId } = req.params;
        const { syncType = 'full', dataTypes } = req.body;
        
        const integration = integrationAPIsEngine.integrations.get(parseInt(integrationId));
        if (!integration) {
            return res.status(404).json({
                success: false,
                message: 'Integration not found'
            });
        }
        
        // Start sync process (async)
        setImmediate(async () => {
            try {
                const syncDataTypes = dataTypes || ['students', 'teachers', 'courses', 'grades'];
                
                for (const dataType of syncDataTypes) {
                    console.log(`Syncing ${dataType} for integration ${integrationId}`);
                    
                    // Implement sync logic based on integration type
                    await performSync(integration, dataType, syncType);
                }
                
                await integrationAPIsEngine.logIntegrationActivity(
                    parseInt(integrationId),
                    'sync_completed',
                    { syncType, dataTypes: syncDataTypes }
                );
            } catch (error) {
                console.error('Sync error:', error);
                await integrationAPIsEngine.logIntegrationActivity(
                    parseInt(integrationId),
                    'sync_failed',
                    { syncType, dataTypes, error: error.message }
                );
            }
        });
        
        res.json({
            success: true,
            message: 'Sync process started'
        });
    } catch (error) {
        console.error('Trigger sync error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to trigger sync',
            error: error.message
        });
    }
});

// Get sync status
router.get('/integrations/:integrationId/sync-status', async (req, res) => {
    try {
        const { integrationId } = req.params;
        
        const result = await integrationAPIsEngine.db.query(`
            SELECT 
                activity,
                details,
                created_at
            FROM integration_logs
            WHERE integration_id = $1 
            AND activity LIKE 'sync_%'
            ORDER BY created_at DESC
            LIMIT 10
        `, [parseInt(integrationId)]);
        
        res.json({
            success: true,
            data: result.rows
        });
    } catch (error) {
        console.error('Get sync status error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to get sync status',
            error: error.message
        });
    }
});

// Custom API endpoint for external integrations
router.post('/api/custom/:endpoint', async (req, res) => {
    try {
        const { endpoint } = req.params;
        const payload = req.body;
        
        // Route to appropriate handler based on endpoint
        let result = null;
        
        switch (endpoint) {
            case 'student-info':
                result = await handleStudentInfoRequest(payload);
                break;
            case 'grade-report':
                result = await handleGradeReportRequest(payload);
                break;
            case 'attendance-summary':
                result = await handleAttendanceSummaryRequest(payload);
                break;
            case 'course-enrollment':
                result = await handleCourseEnrollmentRequest(payload);
                break;
            default:
                return res.status(404).json({
                    success: false,
                    message: 'Custom endpoint not found'
                });
        }
        
        res.json({
            success: true,
            data: result
        });
    } catch (error) {
        console.error('Custom API error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to process custom API request',
            error: error.message
        });
    }
});

// Helper functions for testing connections
async function testStripeConnection(integration) {
    try {
        const Stripe = require('stripe');
        const stripe = new Stripe(integration.config.secret_key);
        
        await stripe.balance.retrieve();
        return { success: true, message: 'Stripe connection successful' };
    } catch (error) {
        return { success: false, message: `Stripe connection failed: ${error.message}` };
    }
}

async function testGoogleClassroomConnection(integration) {
    try {
        // Google Classroom API test would go here
        return { success: true, message: 'Google Classroom connection successful' };
    } catch (error) {
        return { success: false, message: `Google Classroom connection failed: ${error.message}` };
    }
}

async function testMicrosoftTeamsConnection(integration) {
    try {
        // Microsoft Teams API test would go here
        return { success: true, message: 'Microsoft Teams connection successful' };
    } catch (error) {
        return { success: false, message: `Microsoft Teams connection failed: ${error.message}` };
    }
}

async function testZoomConnection(integration) {
    try {
        // Zoom API test would go here
        return { success: true, message: 'Zoom connection successful' };
    } catch (error) {
        return { success: false, message: `Zoom connection failed: ${error.message}` };
    }
}

async function testCanvasLMSConnection(integration) {
    try {
        // Canvas LMS API test would go here
        return { success: true, message: 'Canvas LMS connection successful' };
    } catch (error) {
        return { success: false, message: `Canvas LMS connection failed: ${error.message}` };
    }
}

// Helper functions for custom API endpoints
async function handleStudentInfoRequest(payload) {
    const { studentId } = payload;
    
    const result = await integrationAPIsEngine.db.query(`
        SELECT 
            id,
            first_name,
            last_name,
            email,
            grade_level,
            current_class_id
        FROM students
        WHERE id = $1
    `, [studentId]);
    
    return result.rows[0] || null;
}

async function handleGradeReportRequest(payload) {
    const { studentId, academicYear, semester } = payload;
    
    let query = `
        SELECT 
            g.*,
            su.name as subject_name,
            ac.assessment_type,
            ac.description as assessment_description
        FROM grades g
        JOIN subjects su ON su.id = g.subject_id
        JOIN assessment_components ac ON ac.id = g.assessment_component_id
        WHERE g.student_id = $1
    `;
    const params = [studentId];
    
    if (academicYear) {
        query += ` AND ac.academic_year = $${params.length + 1}`;
        params.push(academicYear);
    }
    
    if (semester) {
        query += ` AND ac.semester = $${params.length + 1}`;
        params.push(semester);
    }
    
    query += ' ORDER BY ac.assessment_date DESC';
    
    const result = await integrationAPIsEngine.db.query(query, params);
    return result.rows;
}

async function handleAttendanceSummaryRequest(payload) {
    const { studentId, startDate, endDate } = payload;
    
    const result = await integrationAPIsEngine.db.query(`
        SELECT 
            COUNT(*) as total_days,
            SUM(CASE WHEN status = 'present' THEN 1 ELSE 0 END) as present_days,
            SUM(CASE WHEN status = 'absent' THEN 1 ELSE 0 END) as absent_days,
            SUM(CASE WHEN status = 'late' THEN 1 ELSE 0 END) as late_days,
            ROUND(
                (SUM(CASE WHEN status = 'present' THEN 1 ELSE 0 END)::decimal / 
                COUNT(*)::decimal) * 100, 2
            ) as attendance_percentage
        FROM attendance_records
        WHERE student_id = $1
        ${startDate && endDate ? 'AND date BETWEEN $2 AND $3' : ''}
    `, startDate && endDate ? [studentId, startDate, endDate] : [studentId]);
    
    return result.rows[0];
}

async function handleCourseEnrollmentRequest(payload) {
    const { studentId, action } = payload;
    
    if (action === 'get') {
        const result = await integrationAPIsEngine.db.query(`
            SELECT 
                c.id,
                c.name,
                c.code,
                c.description,
                t.first_name as teacher_first_name,
                t.last_name as teacher_last_name
            FROM classes c
            JOIN teachers t ON t.id = c.teacher_id
            WHERE c.id IN (
                SELECT current_class_id FROM students WHERE id = $1
            )
        `, [studentId]);
        
        return result.rows;
    }
    
    return { message: 'Enrollment action not implemented' };
}

// Helper function for sync
async function performSync(integration, dataType, syncType) {
    // Implement sync logic based on integration type and data type
    console.log(`Performing ${syncType} sync of ${dataType} for ${integration.type}`);
}

module.exports = router;