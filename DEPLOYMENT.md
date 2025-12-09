# 🚀 AcademyEngine - Complete Setup Guide

## Overview

AcademyEngine is a comprehensive Education Infrastructure Platform with 20+ modular engines, providing everything needed to build world-class learning products.

## 🎯 Quick Start

### Prerequisites

- Node.js 16+ and npm 8+
- PostgreSQL 12+
- Redis 6+
- OpenAI API Key (optional, for AI features)
- Stripe Account (optional, for payments)

### 1. Clone and Install

```bash
# Clone the repository
git clone <repository-url>
cd academyengine

# Install backend dependencies
npm install

# Install frontend dependencies
cd frontend
npm install
cd ..
```

### 2. Database Setup

```bash
# Create PostgreSQL database
createdb academyengine

# Run migrations (auto-created with the platform)
npm run db:migrate

# Seed initial data (optional)
npm run db:seed
```

### 3. Environment Configuration

```bash
# Copy environment file
cp .env.example .env

# Edit .env with your configuration
# At minimum, configure:
# - Database connection
# - JWT_SECRET
# - OPENAI_API_KEY (for AI features)
```

### 4. Start the Platform

```bash
# Start the backend server
npm run dev

# In another terminal, start the frontend
cd frontend
npm start
```

## 🏗️ Architecture Overview

### Backend (Node.js + Express)

```
src/
├── server.js              # Main server entry point
├── config/
│   └── database.js        # Database configuration
├── middleware/
│   ├── auth.js           # Authentication middleware
│   └── errorHandler.js   # Error handling
├── engines/              # Core business logic engines
│   ├── authEngine.js
│   ├── courseEngine.js
│   ├── assessmentEngine.js
│   ├── aiTutorEngine.js
│   ├── paymentEngine.js
│   └── contentDeliveryEngine.js
└── routes/
    └── index.js          # API routes
```

### Frontend (React)

```
frontend/src/
├── App.js                # Main app component
├── context/
│   └── AuthContext.js    # Authentication context
├── components/           # Reusable components
├── pages/               # Page components
│   ├── Home.js
│   ├── Dashboard.js
│   ├── Courses.js
│   └── ...
└── services/            # API services
```

## 🔧 Core Engines

### 1. Authentication Engine
- JWT-based authentication
- Role-based access control
- Email verification
- Password reset functionality

### 2. Course Builder Engine
- Create courses with modules and chapters
- Support for videos, PDFs, text content
- Student progress tracking
- Publishing and version control

### 3. Assessment Engine
- Multiple question types
- Timed assessments
- Automatic grading
- Detailed analytics

### 4. AI Tutor Engine
- OpenAI-powered tutoring
- Personalized learning paths
- Step-by-step explanations
- Practice question generation

### 5. Payment Engine
- Stripe integration
- Secure payment processing
- Subscription management
- Revenue analytics

### 6. Content Delivery Engine
- Secure file storage
- Video streaming with DRM
- Download tracking
- Multi-cloud support

## 🌟 Key Features

### For Students
- **Interactive Dashboard** - Track progress and performance
- **AI-Powered Tutoring** - Get help anytime with intelligent responses
- **Live Classes** - Join real-time interactive sessions
- **Mobile Learning** - Access courses on any device
- **Gamification** - Earn badges and points for achievements

### For Instructors
- **Course Builder** - Create comprehensive courses easily
- **Student Analytics** - Track engagement and performance
- **Content Management** - Upload and organize learning materials
- **Assessment Tools** - Create tests and quizzes
- **Revenue Tracking** - Monitor earnings and payments

### For Institutions
- **Multi-tenant Architecture** - Support for multiple organizations
- **White-label Solutions** - Custom branding and domains
- **API Access** - Build custom integrations
- **Scalable Infrastructure** - Handle thousands of users
- **Comprehensive Analytics** - Institution-level insights

## 🚀 Deployment Options

### Development
```bash
npm run dev
```

### Production with Docker
```bash
# Build and run with Docker
docker build -t academyengine .
docker run -p 3000:3000 academyengine
```

### Production with PM2
```bash
# Install PM2
npm install -g pm2

# Start with PM2
pm2 start src/server.js --name academyengine
pm2 startup
pm2 save
```

### Cloud Deployment
The platform can be deployed on:
- **AWS** - EC2, ECS, or Lambda
- **Google Cloud** - App Engine or Compute Engine
- **Azure** - App Service or Container Instances
- **DigitalOcean** - Droplets or App Platform

## 📊 Monitoring and Analytics

### Built-in Analytics
- User engagement tracking
- Course completion rates
- Assessment performance
- Revenue metrics
- Content access patterns

### Integration Ready
- Google Analytics
- Mixpanel
- Custom dashboards
- Real-time monitoring

## 🔒 Security Features

### Data Protection
- JWT token authentication
- Role-based access control
- Input validation and sanitization
- SQL injection prevention
- XSS protection

### Content Security
- DRM for video content
- Secure file storage
- Access token validation
- Rate limiting
- Audit logging

## 🧪 Testing

```bash
# Run all tests
npm test

# Run tests in watch mode
npm run test:watch

# Run integration tests
npm run test:integration
```

## 📈 Scaling

### Horizontal Scaling
- Load balancer support
- Database read replicas
- Redis clustering
- CDN integration

### Performance Optimization
- Redis caching
- Database indexing
- CDN for static content
- Lazy loading
- Pagination

## 🔧 Configuration

### Environment Variables

| Variable | Description | Required |
|----------|-------------|----------|
| `NODE_ENV` | Environment mode | Yes |
| `PORT` | Server port | No (default: 3000) |
| `DB_HOST` | Database host | Yes |
| `JWT_SECRET` | JWT signing secret | Yes |
| `OPENAI_API_KEY` | OpenAI API key | No |
| `STRIPE_SECRET_KEY` | Stripe secret key | No |
| `AWS_ACCESS_KEY_ID` | AWS access key | No |

### Feature Flags

Enable/disable features via environment variables:
- `ENABLE_AI_TUTOR=true`
- `ENABLE_PAYMENTS=true`
- `ENABLE_LIVE_CLASSES=true`
- `ENABLE_ANALYTICS=true`

## 🆘 Troubleshooting

### Common Issues

1. **Database Connection Failed**
   - Check PostgreSQL is running
   - Verify connection credentials
   - Ensure database exists

2. **Redis Connection Failed**
   - Check Redis server is running
   - Verify connection settings

3. **AI Tutor Not Working**
   - Verify OpenAI API key
   - Check API quota limits

4. **Payments Failing**
   - Verify Stripe configuration
   - Check API keys and permissions

### Logs

Logs are stored in:
- `logs/error.log` - Error logs
- `logs/combined.log` - All logs

### Debug Mode

```bash
DEBUG=academyengine:* npm run dev
```

## 📚 API Documentation

### Authentication
```bash
POST /api/auth/login
POST /api/auth/register
POST /api/auth/refresh
GET  /api/auth/profile
```

### Courses
```bash
GET    /api/courses
POST   /api/courses
GET    /api/courses/:id
PUT    /api/courses/:id
DELETE /api/courses/:id
```

### Assessments
```bash
POST /api/assessments
GET  /api/assessments/:id
POST /api/assessments/:id/start
POST /api/assessments/:id/submit
```

## 🤝 Contributing

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Add tests
5. Submit a pull request

## 📄 License

This project is proprietary software. All rights reserved.

## 📞 Support

For support and questions:
- Documentation: [docs.academyengine.com](https://docs.academyengine.com)
- Support: support@academyengine.com
- Community: [community.academyengine.com](https://community.academyengine.com)

---

**AcademyEngine** - The AWS for Education 🚀