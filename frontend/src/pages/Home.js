import React from 'react';
import { Link } from 'react-router-dom';
import { 
  AcademicCapIcon, 
  ChatBubbleLeftRightIcon, 
  ChartBarIcon,
  PlayIcon,
  CheckCircleIcon,
  GlobeAltIcon
} from '@heroicons/react/24/outline';

function Home() {
  const features = [
    {
      icon: AcademicCapIcon,
      title: 'Course Builder',
      description: 'Create comprehensive courses with modules, chapters, and multimedia content'
    },
    {
      icon: ChatBubbleLeftRightIcon,
      title: 'AI Tutor',
      description: 'Get personalized help from our intelligent tutoring system'
    },
    {
      icon: ChartBarIcon,
      title: 'Analytics',
      description: 'Track progress and performance with detailed analytics'
    },
    {
      icon: PlayIcon,
      title: 'Live Classes',
      description: 'Conduct real-time interactive sessions with students'
    },
    {
      icon: CheckCircleIcon,
      title: 'Assessments',
      description: 'Create and manage tests with automatic grading'
    },
    {
      icon: GlobeAltIcon,
      title: 'Global Access',
      description: 'Access your learning platform from anywhere, anytime'
    }
  ];

  const stats = [
    { label: 'Active Students', value: '50,000+' },
    { label: 'Courses Created', value: '10,000+' },
    { label: 'AI Tutoring Sessions', value: '1M+' },
    { label: 'Countries', value: '150+' }
  ];

  return (
    <div className="space-y-16">
      {/* Hero Section */}
      <section className="text-center py-16">
        <h1 className="text-5xl font-bold text-gray-900 mb-6">
          AcademyEngine
        </h1>
        <p className="text-xl text-gray-600 mb-8 max-w-3xl mx-auto">
          The complete Education Infrastructure Platform with 20+ modular engines. 
          Build world-class learning products in days, not months.
        </p>
        <div className="flex justify-center space-x-4">
          <Link
            to="/register"
            className="bg-blue-600 text-white px-8 py-3 rounded-lg font-semibold hover:bg-blue-700 transition-colors"
          >
            Get Started Free
          </Link>
          <Link
            to="/login"
            className="border border-gray-300 text-gray-700 px-8 py-3 rounded-lg font-semibold hover:bg-gray-50 transition-colors"
          >
            Sign In
          </Link>
        </div>
      </section>

      {/* Stats Section */}
      <section className="bg-white rounded-lg shadow-sm p-8">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-8 text-center">
          {stats.map((stat, index) => (
            <div key={index}>
              <div className="text-3xl font-bold text-blue-600 mb-2">{stat.value}</div>
              <div className="text-gray-600">{stat.label}</div>
            </div>
          ))}
        </div>
      </section>

      {/* Features Section */}
      <section>
        <h2 className="text-3xl font-bold text-center text-gray-900 mb-12">
          Powerful Features for Modern Education
        </h2>
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-8">
          {features.map((feature, index) => (
            <div key={index} className="bg-white rounded-lg p-6 shadow-sm border border-gray-200">
              <feature.icon className="h-12 w-12 text-blue-600 mb-4" />
              <h3 className="text-xl font-semibold text-gray-900 mb-2">
                {feature.title}
              </h3>
              <p className="text-gray-600">
                {feature.description}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Engine Architecture Section */}
      <section className="bg-gray-50 rounded-lg p-8">
        <h2 className="text-3xl font-bold text-center text-gray-900 mb-8">
          20+ Modular Engines
        </h2>
        <div className="grid md:grid-cols-3 lg:grid-cols-4 gap-4 text-sm">
          {[
            'Authentication Engine',
            'Course Builder Engine',
            'Assessment Engine',
            'AI Tutor Engine',
            'Content Delivery Engine',
            'Live Classroom Engine',
            'Payment Engine',
            'Communication Engine',
            'Analytics Engine',
            'Gamification Engine',
            'Certification Engine',
            'Homework Engine',
            'Attendance Engine',
            'Notes Engine',
            'Test Series Engine',
            'Placement Engine',
            'LMS Reseller Engine',
            'Content Marketplace Engine',
            'Question Bank Engine',
            'Doubt Solving Engine',
            'School ERP Engine',
            'AI Content Generator Engine'
          ].map((engine, index) => (
            <div key={index} className="bg-white rounded px-3 py-2 text-gray-700 text-center">
              {engine}
            </div>
          ))}
        </div>
      </section>

      {/* CTA Section */}
      <section className="text-center bg-blue-600 text-white rounded-lg p-12">
        <h2 className="text-3xl font-bold mb-4">
          Ready to Transform Education?
        </h2>
        <p className="text-xl mb-8 opacity-90">
          Join thousands of educators building the future of learning
        </p>
        <Link
          to="/register"
          className="bg-white text-blue-600 px-8 py-3 rounded-lg font-semibold hover:bg-gray-100 transition-colors"
        >
          Start Building Today
        </Link>
      </section>
    </div>
  );
}

export default Home;