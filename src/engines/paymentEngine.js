/**
 * Payment Engine
 * Comprehensive fee management and payment processing
 */

const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY);
const { getPool } = require('../config/database');
const {
  ValidationError,
  NotFoundError,
  AuthorizationError,
  asyncHandler
} = require('../middleware/errorHandler');

class PaymentEngine {
  constructor() {
    this.pool = null;
    this.stripe = stripe;
  }

  async initialize() {
    try {
      this.pool = getPool();
      
      if (!process.env.STRIPE_SECRET_KEY) {
        console.warn('⚠️ Stripe secret key not provided. Payment processing will be disabled.');
      }
      
      console.log('✅ Payment Engine initialized');
      return true;
    } catch (error) {
      console.error('❌ Payment Engine initialization failed:', error);
      throw error;
    }
  }

  /**
   * Create Payment Intent
   */
  async createPaymentIntent(userId, courseId, paymentMethod = 'card') {
    try {
      // Get course details
      const courseResult = await this.pool.query(`
        SELECT id, title, price, currency, is_free 
        FROM courses 
        WHERE id = $1 AND is_active = true
      `, [courseId]);

      if (courseResult.rows.length === 0) {
        throw new NotFoundError('Course not found');
      }

      const course = courseResult.rows[0];

      if (course.is_free) {
        throw new ValidationError('This course is free, no payment required');
      }

      // Check if user already enrolled
      const enrollmentResult = await this.pool.query(
        'SELECT id FROM enrollments WHERE user_id = $1 AND course_id = $2',
        [userId, courseId]
      );

      if (enrollmentResult.rows.length > 0) {
        throw new ValidationError('Already enrolled in this course');
      }

      // Create Stripe payment intent if Stripe is configured
      let paymentIntent = null;
      if (this.stripe) {
        paymentIntent = await this.stripe.paymentIntents.create({
          amount: Math.round(course.price * 100), // Convert to cents
          currency: course.currency.toLowerCase(),
          metadata: {
            userId,
            courseId,
            courseTitle: course.title
          }
        });
      }

      // Create payment record in database
      const result = await this.pool.query(`
        INSERT INTO payments (
          user_id, course_id, amount, currency, payment_method, 
          transaction_id, payment_gateway, status, metadata
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
        RETURNING *
      `, [
        userId,
        courseId,
        course.price,
        course.currency,
        paymentMethod,
        paymentIntent ? paymentIntent.id : `manual_${Date.now()}`,
        this.stripe ? 'stripe' : 'manual',
        'pending',
        JSON.stringify({
          clientSecret: paymentIntent ? paymentIntent.client_secret : null,
          courseTitle: course.title
        })
      ]);

      const payment = result.rows[0];

      return {
        paymentId: payment.id,
        amount: payment.amount,
        currency: payment.currency,
        status: payment.status,
        clientSecret: paymentIntent ? paymentIntent.client_secret : null,
        message: this.stripe ? 'Payment intent created successfully' : 'Payment record created (manual processing)'
      };

    } catch (error) {
      if (error instanceof ValidationError || error instanceof NotFoundError) {
        throw error;
      }
      console.error('Create payment intent error:', error);
      throw new Error('Failed to create payment intent');
    }
  }

  /**
   * Confirm Payment
   */
  async confirmPayment(paymentId, paymentData = {}) {
    try {
      // Get payment details
      const paymentResult = await this.pool.query(
        'SELECT * FROM payments WHERE id = $1',
        [paymentId]
      );

      if (paymentResult.rows.length === 0) {
        throw new NotFoundError('Payment not found');
      }

      const payment = paymentResult.rows[0];

      if (payment.status === 'completed') {
        throw new ValidationError('Payment already completed');
      }

      let status = 'completed';
      let transactionId = payment.transaction_id;

      // Verify Stripe payment if using Stripe
      if (this.stripe && payment.payment_gateway === 'stripe') {
        try {
          const paymentIntent = await this.stripe.paymentIntents.retrieve(payment.transaction_id);
          if (paymentIntent.status === 'succeeded') {
            status = 'completed';
          } else {
            status = 'failed';
          }
        } catch (stripeError) {
          console.error('Stripe verification error:', stripeError);
          status = 'failed';
        }
      }

      // Update payment status
      await this.pool.query(`
        UPDATE payments 
        SET status = $1, payment_date = NOW(), metadata = $2
        WHERE id = $3
      `, [
        status,
        JSON.stringify({
          ...JSON.parse(payment.metadata || '{}'),
          confirmedAt: new Date().toISOString(),
          paymentData
        }),
        paymentId
      ]);

      // If payment successful, enroll user in course
      if (status === 'completed') {
        await this.enrollUserAfterPayment(payment.user_id, payment.course_id);
      }

      return {
        paymentId,
        status,
        transactionId,
        amount: payment.amount,
        currency: payment.currency,
        paymentDate: new Date(),
        message: status === 'completed' ? 'Payment completed successfully' : 'Payment failed'
      };

    } catch (error) {
      if (error instanceof ValidationError || error instanceof NotFoundError) {
        throw error;
      }
      console.error('Confirm payment error:', error);
      throw new Error('Failed to confirm payment');
    }
  }

  /**
   * Enroll User After Payment
   */
  async enrollUserAfterPayment(userId, courseId) {
    try {
      // Check if already enrolled
      const enrollmentResult = await this.pool.query(
        'SELECT id FROM enrollments WHERE user_id = $1 AND course_id = $2',
        [userId, courseId]
      );

      if (enrollmentResult.rows.length === 0) {
        // Create enrollment
        await this.pool.query(`
          INSERT INTO enrollments (user_id, course_id, enrolled_at, last_accessed)
          VALUES ($1, $2, NOW(), NOW())
        `, [userId, courseId]);
      }

      return true;

    } catch (error) {
      console.error('Enroll user after payment error:', error);
      // Don't throw error to avoid breaking payment flow
      return false;
    }
  }

  /**
   * Get Payment History
   */
  async getPaymentHistory(userId, filters = {}) {
    try {
      let query = `
        SELECT p.*, c.title as course_title, c.thumbnail_url as course_thumbnail
        FROM payments p
        LEFT JOIN courses c ON p.course_id = c.id
        WHERE p.user_id = $1
      `;

      const values = [userId];
      let paramCount = 2;

      // Apply filters
      if (filters.status) {
        query += ` AND p.status = $${paramCount}`;
        values.push(filters.status);
        paramCount++;
      }

      if (filters.courseId) {
        query += ` AND p.course_id = $${paramCount}`;
        values.push(filters.courseId);
        paramCount++;
      }

      query += ' ORDER BY p.payment_date DESC';

      const result = await this.pool.query(query, values);

      return result.rows.map(payment => ({
        paymentId: payment.id,
        courseId: payment.course_id,
        courseTitle: payment.course_title,
        courseThumbnail: payment.course_thumbnail,
        amount: payment.amount,
        currency: payment.currency,
        paymentMethod: payment.payment_method,
        status: payment.status,
        transactionId: payment.transaction_id,
        paymentGateway: payment.payment_gateway,
        paymentDate: payment.payment_date,
        metadata: payment.metadata ? JSON.parse(payment.metadata) : {}
      }));

    } catch (error) {
      console.error('Get payment history error:', error);
      throw new Error('Failed to get payment history');
    }
  }

  /**
   * Process Refund
   */
  async processRefund(paymentId, amount = null, reason = 'requested_by_customer') {
    try {
      // Get payment details
      const paymentResult = await this.pool.query(
        'SELECT * FROM payments WHERE id = $1 AND status = $2',
        [paymentId, 'completed']
      );

      if (paymentResult.rows.length === 0) {
        throw new NotFoundError('Completed payment not found');
      }

      const payment = paymentResult.rows[0];
      const refundAmount = amount || payment.amount;

      let refundResult = null;

      // Process refund through Stripe if using Stripe
      if (this.stripe && payment.payment_gateway === 'stripe') {
        try {
          refundResult = await this.stripe.refunds.create({
            payment_intent: payment.transaction_id,
            amount: Math.round(refundAmount * 100), // Convert to cents
            reason: reason
          });
        } catch (stripeError) {
          console.error('Stripe refund error:', stripeError);
          throw new Error('Refund processing failed');
        }
      }

      // Update payment status
      await this.pool.query(`
        UPDATE payments 
        SET status = $1, metadata = $2
        WHERE id = $3
      `, [
        'refunded',
        JSON.stringify({
          ...JSON.parse(payment.metadata || '{}'),
          refundedAt: new Date().toISOString(),
          refundAmount,
          refundReason: reason,
          stripeRefundId: refundResult ? refundResult.id : null
        }),
        paymentId
      ]);

      // Remove enrollment if full refund
      if (refundAmount >= payment.amount) {
        await this.pool.query(
          'DELETE FROM enrollments WHERE user_id = $1 AND course_id = $2',
          [payment.user_id, payment.course_id]
        );
      }

      return {
        paymentId,
        refundAmount,
        status: 'refunded',
        refundId: refundResult ? refundResult.id : `manual_refund_${Date.now()}`,
        message: 'Refund processed successfully'
      };

    } catch (error) {
      if (error instanceof NotFoundError) {
        throw error;
      }
      console.error('Process refund error:', error);
      throw new Error('Failed to process refund');
    }
  }

  /**
   * Get Revenue Analytics
   */
  async getRevenueAnalytics(filters = {}) {
    try {
      let query = `
        SELECT 
          COUNT(*) as total_payments,
          COUNT(CASE WHEN status = 'completed' THEN 1 END) as completed_payments,
          COUNT(CASE WHEN status = 'refunded' THEN 1 END) as refunded_payments,
          SUM(CASE WHEN status = 'completed' THEN amount ELSE 0 END) as total_revenue,
          AVG(CASE WHEN status = 'completed' THEN amount ELSE NULL END) as average_payment,
          payment_gateway,
          currency
        FROM payments
        WHERE status IN ('completed', 'refunded')
      `;

      const values = [];
      let paramCount = 1;

      // Apply filters
      if (filters.startDate) {
        query += ` AND payment_date >= $${paramCount}`;
        values.push(filters.startDate);
        paramCount++;
      }

      if (filters.endDate) {
        query += ` AND payment_date <= $${paramCount}`;
        values.push(filters.endDate);
        paramCount++;
      }

      if (filters.courseId) {
        query += ` AND course_id = $${paramCount}`;
        values.push(filters.courseId);
        paramCount++;
      }

      query += ` GROUP BY payment_gateway, currency`;

      const result = await this.pool.query(query, values);

      // Get additional analytics
      const summaryResult = await this.pool.query(`
        SELECT 
          COUNT(DISTINCT user_id) as unique_payers,
          COUNT(DISTINCT course_id) as courses_sold
        FROM payments 
        WHERE status = 'completed'
        ${filters.startDate ? 'AND payment_date >= $1' : ''}
        ${filters.endDate ? 'AND payment_date <= $2' : ''}
      `, values.slice(0, 2));

      const summary = summaryResult.rows[0];

      return {
        summary: {
          totalPayments: parseInt(result.rows.reduce((sum, row) => sum + parseInt(row.total_payments), 0)),
          completedPayments: parseInt(result.rows.reduce((sum, row) => sum + parseInt(row.completed_payments), 0)),
          refundedPayments: parseInt(result.rows.reduce((sum, row) => sum + parseInt(row.refunded_payments), 0)),
          totalRevenue: result.rows.reduce((sum, row) => sum + parseFloat(row.total_revenue || 0), 0),
          averagePayment: result.rows.length > 0 
            ? result.rows.reduce((sum, row) => sum + parseFloat(row.average_payment || 0), 0) / result.rows.length 
            : 0,
          uniquePayers: parseInt(summary.unique_payers) || 0,
          coursesSold: parseInt(summary.courses_sold) || 0
        },
        breakdown: result.rows.map(row => ({
          paymentGateway: row.payment_gateway,
          currency: row.currency,
          totalPayments: parseInt(row.total_payments),
          completedPayments: parseInt(row.completed_payments),
          totalRevenue: parseFloat(row.total_revenue) || 0,
          averagePayment: parseFloat(row.average_payment) || 0
        })),
        generatedAt: new Date().toISOString()
      };

    } catch (error) {
      console.error('Get revenue analytics error:', error);
      throw new Error('Failed to get revenue analytics');
    }
  }

  /**
   * Create Subscription (for recurring payments)
   */
  async createSubscription(userId, planId, paymentMethodId) {
    try {
      if (!this.stripe) {
        throw new Error('Stripe not configured for subscription payments');
      }

      // Get plan details (in a real implementation, this would come from a plans table)
      const plan = await this.getSubscriptionPlan(planId);
      
      // Create Stripe customer if doesn't exist
      let customer = await this.getOrCreateStripeCustomer(userId);

      // Attach payment method to customer
      await this.stripe.paymentMethods.attach(paymentMethodId, {
        customer: customer.id,
      });

      // Set as default payment method
      await this.stripe.customers.update(customer.id, {
        invoice_settings: {
          default_payment_method: paymentMethodId,
        },
      });

      // Create subscription
      const subscription = await this.stripe.subscriptions.create({
        customer: customer.id,
        items: [{
          price: plan.stripePriceId,
        }],
        payment_behavior: 'default_incomplete',
        expand: ['latest_invoice.payment_intent'],
      });

      // Save subscription to database
      await this.pool.query(`
        INSERT INTO subscriptions (
          user_id, plan_id, stripe_subscription_id, status, current_period_start, current_period_end
        ) VALUES ($1, $2, $3, $4, $5, $6)
      `, [
        userId,
        planId,
        subscription.id,
        subscription.status,
        new Date(subscription.current_period_start * 1000),
        new Date(subscription.current_period_end * 1000)
      ]);

      return {
        subscriptionId: subscription.id,
        status: subscription.status,
        clientSecret: subscription.latest_invoice.payment_intent.client_secret,
        currentPeriodStart: new Date(subscription.current_period_start * 1000),
        currentPeriodEnd: new Date(subscription.current_period_end * 1000)
      };

    } catch (error) {
      console.error('Create subscription error:', error);
      throw new Error('Failed to create subscription');
    }
  }

  /**
   * Get or Create Stripe Customer
   */
  async getOrCreateStripeCustomer(userId) {
    try {
      // Check if customer already exists
      const customerResult = await this.pool.query(
        'SELECT stripe_customer_id FROM users WHERE id = $1',
        [userId]
      );

      if (customerResult.rows.length === 0) {
        throw new NotFoundError('User not found');
      }

      const user = customerResult.rows[0];

      if (user.stripe_customer_id) {
        return await this.stripe.customers.retrieve(user.stripe_customer_id);
      }

      // Create new customer
      const userDetails = await this.pool.query(
        'SELECT email, first_name, last_name FROM users WHERE id = $1',
        [userId]
      );

      const userInfo = userDetails.rows[0];

      const customer = await this.stripe.customers.create({
        email: userInfo.email,
        name: `${userInfo.first_name} ${userInfo.last_name}`,
        metadata: {
          userId: userId.toString()
        }
      });

      // Update user with customer ID
      await this.pool.query(
        'UPDATE users SET stripe_customer_id = $1 WHERE id = $2',
        [customer.id, userId]
      );

      return customer;

    } catch (error) {
      console.error('Get or create Stripe customer error:', error);
      throw new Error('Failed to manage Stripe customer');
    }
  }

  /**
   * Get Subscription Plan
   */
  async getSubscriptionPlan(planId) {
    // This would typically come from a database
    const plans = {
      'basic': {
        id: 'basic',
        name: 'Basic Plan',
        price: 29.99,
        stripePriceId: 'price_basic_monthly',
        features: ['Access to basic courses', 'Email support']
      },
      'premium': {
        id: 'premium',
        name: 'Premium Plan',
        price: 59.99,
        stripePriceId: 'price_premium_monthly',
        features: ['Access to all courses', 'Priority support', 'Certificates']
      },
      'enterprise': {
        id: 'enterprise',
        name: 'Enterprise Plan',
        price: 199.99,
        stripePriceId: 'price_enterprise_monthly',
        features: ['Unlimited access', 'Dedicated support', 'Custom features']
      }
    };

    return plans[planId] || null;
  }
}

// Export singleton instance
const paymentEngine = new PaymentEngine();

module.exports = paymentEngine;