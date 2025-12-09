import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import axios from 'axios';
import {
  AcademicCapIcon,
  ChartBarIcon,
  ClockIcon,
  TrophyIcon,
  PlayIcon,
  UserGroupIcon
} from '@heroicons/react/24/outline';

function Dashboard() {
  const { user } = useAuth();
  const [stats, setStats] = useState({
    enrolledCourses: 0,
    completedCourses: 0,
    totalStudyTime: 0,
    achievements: 0
  });
  const [recentCourses, setRecentCourses] = useState([]);
  const [recentAssessments, setRecentAssessments] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchDashboardData();
  }, []);

  const fetchDashboardData = async () => {
    try {
      // In a real implementation, these would be actual API calls
      // For demo purposes, using mock data
      setStats({
        enrolledCourses: 5,
        completedCourses: 2,
        totalStudyTime: 45,
        achievements: 8
      });

      setRecentCourses([
        {
          id: 1,
          title: 'Introduction to React',
          progress: 75,
          thumbnail: 'https://via.placeholder.com/300x200?text=React',
          lastAccessed: '2025-01-15'
        },
        {
          id: 2,
          title: 'Advanced JavaScript',
          progress: 30,
          thumbnail: 'https://via.placeholder.com/300x200?text=JavaScript',
          lastAccessed: '2025-01-14'
        },
        {
          id: 3,
          title: 'Node.js Fundamentals',
          progress: 90,
          thumbnail: 'https://via.placeholder.com/300x200?text=Node.js',
          lastAccessed: '2025-01-13'
        }
      ]);

      setRecentAssessments([
        {
          id: 1,
          title: 'React Basics Quiz',
          score: 85,
          maxScore: 100,
          status: 'completed',
          date: '2025-01-15'
        },
        {
          id: 2,
          title: 'JavaScript Fundamentals',
          status: 'pending',
          date: '2025-01-16'
        }
      ]);

    } catch (error) {
      console.error('Failed to fetch dashboard data:', error);
    } finally {
      setLoading(false);
    }
  };

  const statCards = [
    {
      title: 'Enrolled Courses',
      value: stats.enrolledCourses,
      icon: AcademicCapIcon,
      color: 'blue'
    },
    {
      title: 'Completed Courses',
      value: stats.completedCourses,
      icon: TrophyIcon,
      color: 'green'
    },
    {
      title: 'Study Hours',
      value: `${stats.totalStudyTime}h`,
      icon: ClockIcon,
      color: 'purple'
    },
    {
      title: 'Achievements',
      value: stats.achievements,
      icon: UserGroupIcon,
      color: 'yellow'
    }
  ];

  if (loading) {
    return (
      <div className="flex justify-center items-center h-64">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600"></div>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {/* Welcome Header */}
      <div className="bg-white rounded-lg shadow-sm p-6">
        <h1 className="text-2xl font-bold text-gray-900 mb-2">
          Welcome back, {user?.firstName}!
        </h1>
        <p className="text-gray-600">
          Ready to continue your learning journey? Here's your progress overview.
        </p>
      </div>

      {/* Stats Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
        {statCards.map((stat, index) => (
          <div key={index} className="bg-white rounded-lg shadow-sm p-6">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-medium text-gray-600">{stat.title}</p>
                <p className="text-2xl font-bold text-gray-900">{stat.value}</p>
              </div>
              <div className={`p-3 rounded-full bg-${stat.color}-100`}>
                <stat.icon className={`h-6 w-6 text-${stat.color}-600`} />
              </div>
            </div>
          </div>
        ))}
      </div>

      <div className="grid lg:grid-cols-2 gap-8">
        {/* Recent Courses */}
        <div className="bg-white rounded-lg shadow-sm">
          <div className="p-6 border-b border-gray-200">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-gray-900">Continue Learning</h2>
              <Link to="/courses" className="text-blue-600 hover:text-blue-700 text-sm font-medium">
                View All
              </Link>
            </div>
          </div>
          <div className="p-6 space-y-4">
            {recentCourses.map((course) => (
              <div key={course.id} className="flex items-center space-x-4">
                <img
                  src={course.thumbnail}
                  alt={course.title}
                  className="w-16 h-12 rounded object-cover"
                />
                <div className="flex-1 min-w-0">
                  <h3 className="text-sm font-medium text-gray-900 truncate">
                    {course.title}
                  </h3>
                  <div className="mt-1">
                    <div className="bg-gray-200 rounded-full h-2">
                      <div
                        className="bg-blue-600 h-2 rounded-full"
                        style={{ width: `${course.progress}%` }}
                      ></div>
                    </div>
                    <p className="text-xs text-gray-500 mt-1">{course.progress}% complete</p>
                  </div>
                </div>
                <Link
                  to={`/courses/${course.id}`}
                  className="p-2 text-gray-400 hover:text-gray-600"
                >
                  <PlayIcon className="h-5 w-5" />
                </Link>
              </div>
            ))}
          </div>
        </div>

        {/* Recent Assessments */}
        <div className="bg-white rounded-lg shadow-sm">
          <div className="p-6 border-b border-gray-200">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-gray-900">Recent Assessments</h2>
              <Link to="/assessments" className="text-blue-600 hover:text-blue-700 text-sm font-medium">
                View All
              </Link>
            </div>
          </div>
          <div className="p-6 space-y-4">
            {recentAssessments.map((assessment) => (
              <div key={assessment.id} className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-medium text-gray-900">
                    {assessment.title}
                  </h3>
                  <p className="text-xs text-gray-500">
                    {assessment.date}
                  </p>
                </div>
                <div className="text-right">
                  {assessment.status === 'completed' ? (
                    <div className="text-sm">
                      <span className="font-medium text-gray-900">
                        {assessment.score}/{assessment.maxScore}
                      </span>
                      <div className="text-green-600 text-xs">
                        {Math.round((assessment.score / assessment.maxScore) * 100)}%
                      </div>
                    </div>
                  ) : (
                    <span className="px-2 py-1 text-xs bg-yellow-100 text-yellow-800 rounded-full">
                      Pending
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Quick Actions */}
      <div className="bg-white rounded-lg shadow-sm p-6">
        <h2 className="text-lg font-semibold text-gray-900 mb-4">Quick Actions</h2>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <Link
            to="/courses"
            className="flex items-center justify-center p-4 border border-gray-200 rounded-lg hover:bg-gray-50 transition-colors"
          >
            <AcademicCapIcon className="h-6 w-6 text-gray-600 mr-2" />
            <span className="text-sm font-medium text-gray-700">Browse Courses</span>
          </Link>
          <Link
            to="/ai-tutor"
            className="flex items-center justify-center p-4 border border-gray-200 rounded-lg hover:bg-gray-50 transition-colors"
          >
            <ChartBarIcon className="h-6 w-6 text-gray-600 mr-2" />
            <span className="text-sm font-medium text-gray-700">AI Tutor</span>
          </Link>
          <Link
            to="/assessments"
            className="flex items-center justify-center p-4 border border-gray-200 rounded-lg hover:bg-gray-50 transition-colors"
          >
            <TrophyIcon className="h-6 w-6 text-gray-600 mr-2" />
            <span className="text-sm font-medium text-gray-700">Take Test</span>
          </Link>
          <Link
            to="/profile"
            className="flex items-center justify-center p-4 border border-gray-200 rounded-lg hover:bg-gray-50 transition-colors"
          >
            <UserGroupIcon className="h-6 w-6 text-gray-600 mr-2" />
            <span className="text-sm font-medium text-gray-700">Profile</span>
          </Link>
        </div>
      </div>
    </div>
  );
}

export default Dashboard;