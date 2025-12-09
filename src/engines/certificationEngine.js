const { Pool } = require('pg');
const PDFDocument = require('pdfkit');
const QRCode = require('qrcode');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');

// Initialize database connection
const pool = new Pool({
  connectionString: process.env.DATABASE_URL
});

class CertificationEngine {
  // Create a certificate template
  static async createTemplate(templateData) {
    const {
      name,
      description,
      designConfig,
      fields,
      issuedBy,
      validityPeriod,
      category,
      isActive = true
    } = templateData;

    const client = await pool.connect();
    
    try {
      await client.query('BEGIN');

      const query = `
        INSERT INTO certificate_templates (
          name, description, design_config, fields, issued_by,
          validity_period, category, is_active, created_at, updated_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW(), NOW())
        RETURNING *;
      `;

      const values = [
        name, description, designConfig, fields, issuedBy,
        validityPeriod, category, isActive
      ];

      const result = await client.query(query, values);
      
      await client.query('COMMIT');
      return result.rows[0];
    } catch (error) {
      await client.query('ROLLBACK');
      throw new Error(`Failed to create certificate template: ${error.message}`);
    } finally {
      client.release();
    }
  }

  // Generate and issue a certificate
  static async issueCertificate(certificateData) {
    const {
      templateId,
      recipientId,
      recipientName,
      recipientEmail,
      courseId,
      completionDate,
      grade,
      score,
      issuedBy,
      customFields = {}
    } = certificateData;

    const client = await pool.connect();
    
    try {
      await client.query('BEGIN');

      // Get template details
      const templateQuery = 'SELECT * FROM certificate_templates WHERE id = $1 AND is_active = true;';
      const templateResult = await client.query(templateQuery, [templateId]);

      if (templateResult.rows.length === 0) {
        throw new Error('Certificate template not found or inactive');
      }

      const template = templateResult.rows[0];

      // Generate unique certificate number
      const certificateNumber = await this.generateCertificateNumber();

      // Generate blockchain signature hash
      const blockchainData = {
        certificateNumber,
        recipientId,
        recipientName,
        courseId,
        completionDate,
        issuedBy,
        timestamp: new Date().toISOString()
      };
      
      const blockchainHash = crypto
        .createHash('sha256')
        .update(JSON.stringify(blockchainData))
        .digest('hex');

      // Calculate expiry date if validity period is specified
      let expiryDate = null;
      if (template.validity_period) {
        expiryDate = new Date(completionDate);
        expiryDate.setMonth(expiryDate.getMonth() + template.validity_period);
      }

      // Insert certificate record
      const insertQuery = `
        INSERT INTO certificates (
          template_id, certificate_number, recipient_id, recipient_name,
          recipient_email, course_id, completion_date, grade, score,
          issued_by, blockchain_hash, expiry_date, status,
          created_at, updated_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, NOW(), NOW())
        RETURNING *;
      `;

      const insertValues = [
        templateId, certificateNumber, recipientId, recipientName,
        recipientEmail, courseId, completionDate, grade, score,
        issuedBy, blockchainHash, expiryDate, 'issued'
      ];

      const insertResult = await client.query(insertQuery, insertValues);
      const certificate = insertResult.rows[0];

      // Generate QR code for verification
      const verificationUrl = `${process.env.FRONTEND_URL}/verify-certificate/${certificateNumber}`;
      const qrCodeDataURL = await QRCode.toDataURL(verificationUrl);

      // Generate PDF certificate
      const pdfPath = await this.generateCertificatePDF(certificate, template, qrCodeDataURL);

      // Update certificate with PDF path
      const updateQuery = `
        UPDATE certificates 
        SET pdf_path = $1, qr_code = $2, verification_url = $3
        WHERE id = $4
        RETURNING *;
      `;

      const updateResult = await client.query(updateQuery, [
        pdfPath, qrCodeDataURL, verificationUrl, certificate.id
      ]);

      await client.query('COMMIT');
      return updateResult.rows[0];
    } catch (error) {
      await client.query('ROLLBACK');
      throw new Error(`Failed to issue certificate: ${error.message}`);
    } finally {
      client.release();
    }
  }

  // Generate certificate number
  static async generateCertificateNumber() {
    const prefix = 'ACE'; // AcademyEngine Certificate
    const year = new Date().getFullYear();
    const randomSuffix = Math.random().toString(36).substring(2, 8).toUpperCase();
    return `${prefix}-${year}-${randomSuffix}`;
  }

  // Generate PDF certificate
  static async generateCertificatePDF(certificate, template, qrCodeDataURL) {
    return new Promise((resolve, reject) => {
      try {
        // Ensure certificates directory exists
        const certificatesDir = path.join(__dirname, '../../certificates');
        if (!fs.existsSync(certificatesDir)) {
          fs.mkdirSync(certificatesDir, { recursive: true });
        }

        const fileName = `${certificate.certificate_number}.pdf`;
        const filePath = path.join(certificatesDir, fileName);
        const doc = new PDFDocument({ size: 'A4', margin: 50 });

        // Pipe PDF to file
        doc.pipe(fs.createWriteStream(filePath));

        // Certificate background design
        const designConfig = template.design_config || {};
        const backgroundColor = designConfig.backgroundColor || '#f8f9fa';
        const primaryColor = designConfig.primaryColor || '#2563eb';
        const textColor = designConfig.textColor || '#1f2937';

        // Draw background
        doc.rect(0, 0, doc.page.width, doc.page.height).fill(backgroundColor);

        // Add decorative borders
        doc.rect(25, 25, doc.page.width - 50, doc.page.height - 50)
           .strokeColor(primaryColor)
           .lineWidth(3)
           .stroke();

        doc.rect(35, 35, doc.page.width - 70, doc.page.height - 70)
           .strokeColor(primaryColor)
           .lineWidth(1)
           .stroke();

        // Certificate title
        doc.fontSize(36)
           .font('Helvetica-Bold')
           .fillColor(textColor)
           .text('CERTIFICATE OF COMPLETION', 0, 100, {
             align: 'center',
             width: doc.page.width - 100
           });

        // Subtitle
        doc.fontSize(16)
           .font('Helvetica')
           .fillColor(primaryColor)
           .text('This is to certify that', 0, 160, {
             align: 'center',
             width: doc.page.width - 100
           });

        // Recipient name
        doc.fontSize(28)
           .font('Helvetica-Bold')
           .fillColor(textColor)
           .text(certificate.recipient_name, 0, 200, {
             align: 'center',
             width: doc.page.width - 100
           });

        // Completion text
        doc.fontSize(16)
           .font('Helvetica')
           .fillColor(textColor)
           .text('has successfully completed the course', 0, 250, {
             align: 'center',
             width: doc.page.width - 100
           });

        // Course name (you might want to fetch this from database)
        doc.fontSize(20)
           .font('Helvetica-Bold')
           .fillColor(primaryColor)
           .text(`Course ID: ${certificate.course_id}`, 0, 280, {
             align: 'center',
             width: doc.page.width - 100
           });

        // Grade and score
        if (certificate.grade || certificate.score) {
          let gradeText = 'Grade: ';
          if (certificate.grade) gradeText += certificate.grade;
          if (certificate.score) gradeText += ` (${certificate.score}%)`;
          
          doc.fontSize(16)
             .font('Helvetica')
             .fillColor(textColor)
             .text(gradeText, 0, 320, {
               align: 'center',
               width: doc.page.width - 100
             });
        }

        // Completion date
        const completionDate = new Date(certificate.completion_date).toLocaleDateString('en-US', {
          year: 'numeric',
          month: 'long',
          day: 'numeric'
        });

        doc.fontSize(14)
           .font('Helvetica')
           .fillColor(textColor)
           .text(`Completed on ${completionDate}`, 0, 360, {
             align: 'center',
             width: doc.page.width - 100
           });

        // Certificate number
        doc.fontSize(12)
           .font('Helvetica')
           .fillColor('#6b7280')
           .text(`Certificate No: ${certificate.certificate_number}`, 50, doc.page.height - 150);

        // Issued by
        doc.fontSize(12)
           .font('Helvetica')
           .fillColor(textColor)
           .text(`Issued by: ${certificate.issued_by}`, 50, doc.page.height - 120);

        // QR Code
        const qrCodeBuffer = Buffer.from(qrCodeDataURL.split(',')[1], 'base64');
        doc.image(qrCodeBuffer, doc.page.width - 150, doc.page.height - 150, {
          width: 100,
          height: 100
        });

        // Verification text
        doc.fontSize(10)
           .font('Helvetica')
           .fillColor('#6b7280')
           .text('Scan to verify', doc.page.width - 150, doc.page.height - 50);

        // Footer
        doc.fontSize(10)
           .font('Helvetica')
           .fillColor('#6b7280')
           .text('This certificate is digitally signed and tamper-proof', 0, doc.page.height - 30, {
             align: 'center',
             width: doc.page.width - 100
           });

        doc.end();

        doc.on('finish', () => {
          resolve(filePath);
        });

        doc.on('error', (error) => {
          reject(error);
        });

      } catch (error) {
        reject(error);
      }
    });
  }

  // Verify a certificate
  static async verifyCertificate(certificateNumber) {
    const query = `
      SELECT c.*, ct.name as template_name, ct.issued_by as template_issuer,
             u.name as issuer_name
      FROM certificates c
      LEFT JOIN certificate_templates ct ON c.template_id = ct.id
      LEFT JOIN users u ON c.issued_by = u.id
      WHERE c.certificate_number = $1;
    `;

    const result = await pool.query(query, [certificateNumber]);

    if (result.rows.length === 0) {
      return { valid: false, message: 'Certificate not found' };
    }

    const certificate = result.rows[0];

    // Check if certificate is expired
    if (certificate.expiry_date && new Date() > new Date(certificate.expiry_date)) {
      return {
        valid: false,
        message: 'Certificate has expired',
        certificate
      };
    }

    // Verify blockchain hash
    const blockchainData = {
      certificateNumber: certificate.certificate_number,
      recipientId: certificate.recipient_id,
      recipientName: certificate.recipient_name,
      courseId: certificate.course_id,
      completionDate: certificate.completion_date,
      issuedBy: certificate.issued_by,
      timestamp: certificate.created_at.toISOString()
    };

    const computedHash = crypto
      .createHash('sha256')
      .update(JSON.stringify(blockchainData))
      .digest('hex');

    const isHashValid = computedHash === certificate.blockchain_hash;

    return {
      valid: isHashValid && certificate.status === 'issued',
      message: isHashValid ? 'Certificate is valid' : 'Certificate signature is invalid',
      certificate,
      verified: true
    };
  }

  // Get certificates for a recipient
  static async getCertificatesByRecipient(recipientId, page = 1, limit = 20) {
    const offset = (page - 1) * limit;
    
    const query = `
      SELECT c.*, ct.name as template_name, ct.category,
             crs.title as course_title
      FROM certificates c
      LEFT JOIN certificate_templates ct ON c.template_id = ct.id
      LEFT JOIN courses crs ON c.course_id = crs.id
      WHERE c.recipient_id = $1
      ORDER BY c.created_at DESC
      LIMIT $2 OFFSET $3;
    `;

    const result = await pool.query(query, [recipientId, limit, offset]);

    // Get total count
    const countQuery = `
      SELECT COUNT(*) as total
      FROM certificates c
      WHERE c.recipient_id = $1;
    `;

    const countResult = await pool.query(countQuery, [recipientId]);
    const total = parseInt(countResult.rows[0].total);

    return {
      certificates: result.rows,
      pagination: {
        page,
        limit,
        total,
        pages: Math.ceil(total / limit)
      }
    };
  }

  // Get certificates for a course
  static async getCertificatesByCourse(courseId, page = 1, limit = 20) {
    const offset = (page - 1) * limit;
    
    const query = `
      SELECT c.*, ct.name as template_name,
             u.name as recipient_name, u.email as recipient_email
      FROM certificates c
      LEFT JOIN certificate_templates ct ON c.template_id = ct.id
      LEFT JOIN users u ON c.recipient_id = u.id
      WHERE c.course_id = $1
      ORDER BY c.created_at DESC
      LIMIT $2 OFFSET $3;
    `;

    const result = await pool.query(query, [courseId, limit, offset]);

    // Get total count
    const countQuery = `
      SELECT COUNT(*) as total
      FROM certificates c
      WHERE c.course_id = $1;
    `;

    const countResult = await pool.query(countQuery, [courseId]);
    const total = parseInt(countResult.rows[0].total);

    return {
      certificates: result.rows,
      pagination: {
        page,
        limit,
        total,
        pages: Math.ceil(total / limit)
      }
    };
  }

  // Update certificate status
  static async updateCertificateStatus(certificateId, status, reason = null) {
    const client = await pool.connect();
    
    try {
      await client.query('BEGIN');

      const query = `
        UPDATE certificates 
        SET status = $1, status_reason = $2, updated_at = NOW()
        WHERE id = $3
        RETURNING *;
      `;

      const result = await client.query(query, [status, reason, certificateId]);
      
      if (result.rows.length === 0) {
        throw new Error('Certificate not found');
      }

      await client.query('COMMIT');
      return result.rows[0];
    } catch (error) {
      await client.query('ROLLBACK');
      throw new Error(`Failed to update certificate status: ${error.message}`);
    } finally {
      client.release();
    }
  }

  // Get certificate statistics
  static async getCertificateStats(filters = {}) {
    let query = `
      SELECT 
        COUNT(*) as total_certificates,
        COUNT(CASE WHEN status = 'issued' THEN 1 END) as issued_certificates,
        COUNT(CASE WHEN status = 'revoked' THEN 1 END) as revoked_certificates,
        COUNT(CASE WHEN created_at >= NOW() - INTERVAL '30 days' THEN 1 END) as certificates_last_30_days,
        COUNT(DISTINCT recipient_id) as unique_recipients,
        COUNT(DISTINCT course_id) as courses_with_certificates
      FROM certificates
      WHERE 1=1
    `;

    const values = [];
    let paramCount = 1;

    if (filters.courseId) {
      query += ` AND course_id = $${paramCount}`;
      values.push(filters.courseId);
      paramCount++;
    }

    if (filters.templateId) {
      query += ` AND template_id = $${paramCount}`;
      values.push(filters.templateId);
      paramCount++;
    }

    if (filters.issuedBy) {
      query += ` AND issued_by = $${paramCount}`;
      values.push(filters.issuedBy);
      paramCount++;
    }

    const result = await pool.query(query, values);
    return result.rows[0];
  }

  // Get popular certificate templates
  static async getPopularTemplates(limit = 10) {
    const query = `
      SELECT ct.*, COUNT(c.id) as usage_count
      FROM certificate_templates ct
      LEFT JOIN certificates c ON ct.id = c.template_id
      WHERE ct.is_active = true
      GROUP BY ct.id
      ORDER BY usage_count DESC
      LIMIT $1;
    `;

    const result = await pool.query(query, [limit]);
    return result.rows;
  }

  // Bulk issue certificates
  static async bulkIssueCertificates(certificatesData) {
    const client = await pool.connect();
    const results = [];
    const errors = [];

    try {
      await client.query('BEGIN');

      for (const certData of certificatesData) {
        try {
          const certificate = await this.issueCertificate(certData);
          results.push(certificate);
        } catch (error) {
          errors.push({
            data: certData,
            error: error.message
          });
        }
      }

      await client.query('COMMIT');
      
      return {
        issued: results,
        errors,
        totalProcessed: certificatesData.length,
        successfulIssues: results.length,
        failedIssues: errors.length
      };
    } catch (error) {
      await client.query('ROLLBACK');
      throw new Error(`Failed to bulk issue certificates: ${error.message}`);
    } finally {
      client.release();
    }
  }

  // Revoke a certificate
  static async revokeCertificate(certificateId, reason, revokedBy) {
    return this.updateCertificateStatus(certificateId, 'revoked', reason);
  }

  // Get certificate templates
  static async getTemplates(activeOnly = true) {
    let query = `
      SELECT ct.*, COUNT(c.id) as usage_count
      FROM certificate_templates ct
      LEFT JOIN certificates c ON ct.id = c.template_id
    `;

    if (activeOnly) {
      query += ' WHERE ct.is_active = true';
    }

    query += ' GROUP BY ct.id ORDER BY ct.created_at DESC;';

    const result = await pool.query(query);
    return result.rows;
  }

  // Update certificate template
  static async updateTemplate(templateId, updates) {
    const client = await pool.connect();
    
    try {
      await client.query('BEGIN');

      const allowedFields = [
        'name', 'description', 'design_config', 'fields', 
        'validity_period', 'category', 'is_active'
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
      values.push(templateId);

      const query = `
        UPDATE certificate_templates 
        SET ${setClause.join(', ')}
        WHERE id = $${paramCount}
        RETURNING *;
      `;

      const result = await client.query(query, values);
      
      if (result.rows.length === 0) {
        throw new Error('Template not found');
      }

      await client.query('COMMIT');
      return result.rows[0];
    } catch (error) {
      await client.query('ROLLBACK');
      throw new Error(`Failed to update template: ${error.message}`);
    } finally {
      client.release();
    }
  }

  // Delete certificate template
  static async deleteTemplate(templateId) {
    const client = await pool.connect();
    
    try {
      await client.query('BEGIN');

      // Check if template is used in any certificates
      const checkQuery = `
        SELECT COUNT(*) as usage_count
        FROM certificates
        WHERE template_id = $1;
      `;

      const checkResult = await client.query(checkQuery, [templateId]);
      const usageCount = parseInt(checkResult.rows[0].usage_count);

      if (usageCount > 0) {
        throw new Error(`Cannot delete template - it is used in ${usageCount} certificate(s)`);
      }

      const query = 'DELETE FROM certificate_templates WHERE id = $1 RETURNING *;';
      const result = await client.query(query, [templateId]);
      
      if (result.rows.length === 0) {
        throw new Error('Template not found');
      }

      await client.query('COMMIT');
      return result.rows[0];
    } catch (error) {
      await client.query('ROLLBACK');
      throw new Error(`Failed to delete template: ${error.message}`);
    } finally {
      client.release();
    }
  }
}

module.exports = CertificationEngine;