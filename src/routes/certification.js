const express = require('express');
const router = express.Router();
const CertificationEngine = require('../engines/certificationEngine');
const { requireAuth, requireRole, requirePermission } = require('../middleware/auth');

// Create a certificate template
router.post('/templates', requireAuth, requireRole(['instructor', 'admin', 'super_admin']), async (req, res) => {
  try {
    const templateData = {
      ...req.body,
      issuedBy: req.user.id
    };
    
    const template = await CertificationEngine.createTemplate(templateData);
    res.status(201).json({
      success: true,
      data: template
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: error.message
    });
  }
});

// Get certificate templates
router.get('/templates', requireAuth, async (req, res) => {
  try {
    const { activeOnly = true } = req.query;
    const templates = await CertificationEngine.getTemplates(activeOnly === 'true');
    
    res.json({
      success: true,
      data: templates
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Update certificate template
router.put('/templates/:id', requireAuth, requireRole(['instructor', 'admin', 'super_admin']), async (req, res) => {
  try {
    const template = await CertificationEngine.updateTemplate(req.params.id, req.body);
    
    res.json({
      success: true,
      data: template
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: error.message
    });
  }
});

// Delete certificate template
router.delete('/templates/:id', requireAuth, requireRole(['admin', 'super_admin']), async (req, res) => {
  try {
    const template = await CertificationEngine.deleteTemplate(req.params.id);
    
    res.json({
      success: true,
      data: template,
      message: 'Template deleted successfully'
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: error.message
    });
  }
});

// Issue a certificate
router.post('/issue', requireAuth, requireRole(['instructor', 'admin', 'super_admin']), async (req, res) => {
  try {
    const certificateData = {
      ...req.body,
      issuedBy: req.user.id
    };
    
    const certificate = await CertificationEngine.issueCertificate(certificateData);
    res.status(201).json({
      success: true,
      data: certificate
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: error.message
    });
  }
});

// Bulk issue certificates
router.post('/bulk-issue', requireAuth, requireRole(['instructor', 'admin', 'super_admin']), async (req, res) => {
  try {
    const { certificates } = req.body;
    
    if (!certificates || !Array.isArray(certificates) || certificates.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Certificates array is required'
      });
    }

    const result = await CertificationEngine.bulkIssueCertificates(certificates);
    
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

// Verify a certificate
router.get('/verify/:certificateNumber', async (req, res) => {
  try {
    const verification = await CertificationEngine.verifyCertificate(req.params.certificateNumber);
    
    res.json({
      success: true,
      data: verification
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// Get certificates for a recipient
router.get('/recipient/:recipientId', requireAuth, async (req, res) => {
  try {
    const { page = 1, limit = 20 } = req.query;
    
    // Users can only view their own certificates unless they have admin privileges
    if (req.user.role === 'student' && req.user.id !== parseInt(req.params.recipientId)) {
      return res.status(403).json({
        success: false,
        message: 'Access denied'
      });
    }

    const result = await CertificationEngine.getCertificatesByRecipient(
      req.params.recipientId, 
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

// Get certificates for a course
router.get('/course/:courseId', requireAuth, async (req, res) => {
  try {
    const { page = 1, limit = 20 } = req.query;
    
    // Check if user has access to this course
    // This is a simplified check - you might want to add proper course enrollment verification
    if (req.user.role === 'student') {
      // Students can only view certificates for courses they're enrolled in
      // Implementation depends on your enrollment logic
    }

    const result = await CertificationEngine.getCertificatesByCourse(
      req.params.courseId, 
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

// Update certificate status
router.put('/:certificateId/status', requireAuth, requireRole(['instructor', 'admin', 'super_admin']), async (req, res) => {
  try {
    const { status, reason } = req.body;
    
    const certificate = await CertificationEngine.updateCertificateStatus(
      req.params.certificateId, 
      status, 
      reason
    );
    
    res.json({
      success: true,
      data: certificate
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: error.message
    });
  }
});

// Revoke a certificate
router.post('/:certificateId/revoke', requireAuth, requireRole(['instructor', 'admin', 'super_admin']), async (req, res) => {
  try {
    const { reason } = req.body;
    
    const certificate = await CertificationEngine.revokeCertificate(
      req.params.certificateId, 
      reason, 
      req.user.id
    );
    
    res.json({
      success: true,
      data: certificate,
      message: 'Certificate revoked successfully'
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: error.message
    });
  }
});

// Get certificate statistics
router.get('/stats', requireAuth, requireRole(['instructor', 'admin', 'super_admin']), async (req, res) => {
  try {
    const { courseId, templateId, issuedBy } = req.query;
    
    const filters = { courseId, templateId, issuedBy };
    const stats = await CertificationEngine.getCertificateStats(filters);
    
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

// Get popular certificate templates
router.get('/templates/popular', requireAuth, requireRole(['instructor', 'admin', 'super_admin']), async (req, res) => {
  try {
    const { limit = 10 } = req.query;
    const templates = await CertificationEngine.getPopularTemplates(parseInt(limit));
    
    res.json({
      success: true,
      data: templates
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

module.exports = router;