/**
 * AI Tutor Engine
 * Intelligent tutoring system powered by AI
 */

const { Configuration, OpenAIApi } = require('openai');
const { getPool, getRedis } = require('../config/database');
const {
  ValidationError,
  NotFoundError,
  ExternalServiceError,
  asyncHandler
} = require('../middleware/errorHandler');

class AITutorEngine {
  constructor() {
    this.pool = null;
    this.redis = null;
    this.openai = null;
    this.conversationCache = new Map();
  }

  async initialize() {
    try {
      this.pool = getPool();
      this.redis = getRedis();

      // Initialize OpenAI
      const openaiKey = process.env.OPENAI_API_KEY;
      if (!openaiKey) {
        console.warn('⚠️ OpenAI API key not provided. AI Tutor will use fallback responses.');
      } else {
        const configuration = new Configuration({
          apiKey: openaiKey,
        });
        this.openai = new OpenAIApi(configuration);
      }

      console.log('✅ AI Tutor Engine initialized');
      return true;
    } catch (error) {
      console.error('❌ AI Tutor Engine initialization failed:', error);
      throw error;
    }
  }

  /**
   * Start AI Tutoring Session
   */
  async startSession(userId, sessionData = {}) {
    const { courseId, subject, topic, difficulty = 'medium', learningStyle = 'visual' } = sessionData;

    try {
      const sessionId = `session_${Date.now()}_${userId}`;
      
      // Create session in database
      const result = await this.pool.query(`
        INSERT INTO ai_tutor_sessions (
          id, user_id, course_id, subject, topic, difficulty_level, 
          learning_style, status, created_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW())
        RETURNING *
      `, [sessionId, userId, courseId || null, subject || null, topic || null, difficulty, learningStyle, 'active']);

      const session = result.rows[0];

      // Initialize conversation context
      const context = await this.buildInitialContext(sessionData);

      // Cache session data in Redis
      await this.redis.setex(
        `ai_tutor_session:${sessionId}`,
        3600, // 1 hour expiration
        JSON.stringify({
          sessionId,
          userId,
          context,
          messageCount: 0,
          lastActivity: Date.now()
        })
      );

      return {
        sessionId: session.id,
        status: session.status,
        context: context,
        message: 'AI Tutor session started. How can I help you learn today?'
      };

    } catch (error) {
      console.error('Start AI tutor session error:', error);
      throw new Error('Failed to start AI tutoring session');
    }
  }

  /**
   * Chat with AI Tutor
   */
  async chat(sessionId, userMessage, options = {}) {
    try {
      // Get session data
      const sessionData = await this.redis.get(`ai_tutor_session:${sessionId}`);
      if (!sessionData) {
        throw new NotFoundError('AI tutoring session not found or expired');
      }

      const session = JSON.parse(sessionData);

      // Update last activity
      session.lastActivity = Date.now();
      session.messageCount++;

      // Get conversation history
      const history = await this.getConversationHistory(sessionId);

      // Prepare context for AI
      const context = {
        sessionId,
        userId: session.userId,
        subject: session.subject,
        topic: session.topic,
        difficulty: session.difficulty,
        learningStyle: session.learningStyle,
        messageCount: session.messageCount,
        history: history,
        currentQuestion: userMessage,
        options
      };

      // Generate AI response
      const aiResponse = await this.generateResponse(context);

      // Save conversation to database
      await this.saveConversation(sessionId, session.userId, userMessage, aiResponse);

      // Update session in Redis
      await this.redis.setex(
        `ai_tutor_session:${sessionId}`,
        3600,
        JSON.stringify(session)
      );

      return {
        sessionId,
        response: aiResponse.response,
        suggestions: aiResponse.suggestions || [],
        relatedTopics: aiResponse.relatedTopics || [],
        nextSteps: aiResponse.nextSteps || [],
        confidence: aiResponse.confidence || 0.8,
        timestamp: new Date().toISOString()
      };

    } catch (error) {
      if (error instanceof NotFoundError) {
        throw error;
      }
      console.error('AI tutor chat error:', error);
      throw new Error('Failed to process AI tutor chat');
    }
  }

  /**
   * Get Study Recommendations
   */
  async getStudyRecommendations(userId, userProfile = {}) {
    try {
      // Get user's learning analytics
      const analytics = await this.getUserLearningAnalytics(userId);

      // Get AI-powered recommendations
      const recommendations = await this.generateStudyRecommendations(analytics, userProfile);

      return {
        recommendations: recommendations.topics,
        studyPlan: recommendations.studyPlan,
        difficultyAdjustments: recommendations.difficultyAdjustments,
        suggestedResources: recommendations.suggestedResources,
        estimatedStudyTime: recommendations.estimatedStudyTime,
        generatedAt: new Date().toISOString()
      };

    } catch (error) {
      console.error('Get study recommendations error:', error);
      throw new Error('Failed to get study recommendations');
    }
  }

  /**
   * Generate Practice Questions
   */
  async generatePracticeQuestions(userId, topic, difficulty = 'medium', count = 5) {
    try {
      // Get user's performance history
      const performanceData = await this.getUserPerformanceData(userId, topic);

      // Generate AI-powered questions
      const questions = await this.generateQuestionsWithAI({
        topic,
        difficulty,
        count,
        userLevel: performanceData.level,
        weakAreas: performanceData.weakAreas,
        strongAreas: performanceData.strongAreas
      });

      return {
        questions: questions,
        topic: topic,
        difficulty: difficulty,
        generatedAt: new Date().toISOString(),
        estimatedTime: questions.length * 2 // 2 minutes per question
      };

    } catch (error) {
      console.error('Generate practice questions error:', error);
      throw new Error('Failed to generate practice questions');
    }
  }

  /**
   * Explain Concept
   */
  async explainConcept(concept, context = {}) {
    try {
      const { subject, level = 'beginner', learningStyle = 'visual', examples = true } = context;

      const explanation = await this.generateConceptExplanation({
        concept,
        subject,
        level,
        learningStyle,
        examples,
        includeAnalogies: true,
        includeRealWorldApplications: true
      });

      return {
        concept: concept,
        explanation: explanation.main,
        keyPoints: explanation.keyPoints,
        examples: explanation.examples,
        analogies: explanation.analogies,
        realWorldApplications: explanation.realWorldApplications,
        relatedConcepts: explanation.relatedConcepts,
        difficulty: level,
        estimatedComprehensionTime: explanation.estimatedTime || 5
      };

    } catch (error) {
      console.error('Explain concept error:', error);
      throw new Error('Failed to explain concept');
    }
  }

  /**
   * Solve Step-by-Step
   */
  async solveStepByStep(problem, subject, problemType = 'general') {
    try {
      const solution = await this.generateStepByStepSolution({
        problem,
        subject,
        problemType,
        includeExplanations: true,
        showMultipleMethods: true,
        highlightKeySteps: true
      });

      return {
        problem: problem,
        solution: solution.steps,
        methods: solution.methods,
        keyFormulas: solution.keyFormulas || [],
        commonMistakes: solution.commonMistakes || [],
        relatedProblems: solution.relatedProblems || [],
        estimatedTimeToSolve: solution.estimatedTime,
        difficulty: solution.difficulty
      };

    } catch (error) {
      console.error('Solve step by step error:', error);
      throw new Error('Failed to solve problem step by step');
    }
  }

  /**
   * Generate AI Response
   */
  async generateResponse(context) {
    if (!this.openai) {
      // Fallback responses when OpenAI is not available
      return this.getFallbackResponse(context);
    }

    try {
      const prompt = this.buildPrompt(context);
      
      const completion = await this.openai.createCompletion({
        model: "gpt-3.5-turbo",
        messages: [
          {
            role: "system",
            content: "You are an expert AI tutor. Provide clear, educational, and encouraging responses. Always break down complex concepts into simple steps."
          },
          {
            role: "user",
            content: prompt
          }
        ],
        max_tokens: 1000,
        temperature: 0.7,
        presence_penalty: 0.1,
        frequency_penalty: 0.1
      });

      const response = completion.data.choices[0].message.content;

      return {
        response: response,
        suggestions: this.extractSuggestions(response),
        relatedTopics: this.extractRelatedTopics(response),
        nextSteps: this.extractNextSteps(response),
        confidence: 0.9
      };

    } catch (error) {
      console.error('OpenAI API error:', error);
      throw new ExternalServiceError('AI service temporarily unavailable');
    }
  }

  /**
   * Build Initial Context
   */
  async buildInitialContext(sessionData) {
    const context = {
      welcomeMessage: "Welcome to your AI tutoring session! I'm here to help you learn effectively.",
      learningObjectives: sessionData.objectives || [],
      currentKnowledge: sessionData.currentKnowledge || {},
      preferences: sessionData.preferences || {},
      adaptiveLevel: sessionData.difficulty || 'medium'
    };

    return context;
  }

  /**
   * Build AI Prompt
   */
  buildPrompt(context) {
    let prompt = `You are an expert AI tutor. `;

    if (context.subject) {
      prompt += `Subject: ${context.subject}. `;
    }

    if (context.topic) {
      prompt += `Topic: ${context.topic}. `;
    }

    prompt += `Student level: ${context.difficulty}. Learning style: ${context.learningStyle}. `;

    if (context.history && context.history.length > 0) {
      prompt += `Previous conversation context: ${context.history.slice(-3).map(h => h.message).join(' ')} `;
    }

    prompt += `Student's question: "${context.currentQuestion}"

Please provide a helpful, step-by-step explanation. Include:
1. Clear explanation
2. Examples if helpful
3. Next steps for learning
4. Related concepts to explore`;

    return prompt;
  }

  /**
   * Get Conversation History
   */
  async getConversationHistory(sessionId) {
    try {
      const result = await this.pool.query(`
        SELECT user_message, ai_response, created_at
        FROM ai_tutor_conversations
        WHERE session_id = $1
        ORDER BY created_at DESC
        LIMIT 10
      `, [sessionId]);

      return result.rows.map(row => ({
        message: row.user_message,
        response: row.ai_response,
        timestamp: row.created_at
      }));
    } catch (error) {
      console.error('Get conversation history error:', error);
      return [];
    }
  }

  /**
   * Save Conversation
   */
  async saveConversation(sessionId, userId, userMessage, aiResponse) {
    try {
      await this.pool.query(`
        INSERT INTO ai_tutor_conversations (
          session_id, user_id, user_message, ai_response, created_at
        ) VALUES ($1, $2, $3, $4, NOW())
      `, [sessionId, userId, userMessage, aiResponse.response]);
    } catch (error) {
      console.error('Save conversation error:', error);
      // Don't throw error to avoid breaking the chat flow
    }
  }

  /**
   * Get User Learning Analytics
   */
  async getUserLearningAnalytics(userId) {
    try {
      const result = await this.pool.query(`
        SELECT 
          COUNT(DISTINCT e.course_id) as courses_enrolled,
          COUNT(DISTINCT CASE WHEN e.status = 'completed' THEN e.course_id END) as courses_completed,
          AVG(e.progress) as average_progress,
          COUNT(DISTINCT sa.assessment_id) as assessments_taken,
          AVG(sa.percentage) as average_score
        FROM enrollments e
        LEFT JOIN student_assessments sa ON e.user_id = sa.student_id
        WHERE e.user_id = $1
      `, [userId]);

      return result.rows[0] || {};
    } catch (error) {
      console.error('Get user analytics error:', error);
      return {};
    }
  }

  /**
   * Generate Study Recommendations
   */
  async generateStudyRecommendations(analytics, userProfile) {
    if (!this.openai) {
      return this.getFallbackRecommendations(analytics, userProfile);
    }

    try {
      const prompt = `Based on this learning analytics data: ${JSON.stringify(analytics)}
And user profile: ${JSON.stringify(userProfile)}

Provide personalized study recommendations including:
1. Recommended topics to focus on
2. Study plan suggestions
3. Difficulty level adjustments
4. Resource recommendations

Return as JSON with topics, studyPlan, difficultyAdjustments, and suggestedResources arrays.`;

      const completion = await this.openai.createCompletion({
        model: "gpt-3.5-turbo",
        messages: [
          {
            role: "system",
            content: "You are an educational AI that creates personalized study recommendations."
          },
          {
            role: "user",
            content: prompt
          }
        ],
        max_tokens: 800,
        temperature: 0.7
      });

      const response = completion.data.choices[0].message.content;
      return JSON.parse(response);

    } catch (error) {
      console.error('Generate recommendations error:', error);
      return this.getFallbackRecommendations(analytics, userProfile);
    }
  }

  /**
   * Generate Questions with AI
   */
  async generateQuestionsWithAI(params) {
    const { topic, difficulty, count, userLevel, weakAreas, strongAreas } = params;

    if (!this.openai) {
      return this.getFallbackQuestions(params);
    }

    try {
      const prompt = `Generate ${count} practice questions about "${topic}" at ${difficulty} difficulty level.
User level: ${userLevel}
Weak areas: ${weakAreas.join(', ')}
Strong areas: ${strongAreas.join(', ')}

Format as JSON array with objects containing:
- question: the question text
- type: question type (multiple_choice, short_answer, etc.)
- options: array of options (for multiple choice)
- correct_answer: the correct answer
- explanation: explanation of the answer
- difficulty: difficulty level
- estimated_time: time to answer in minutes`;

      const completion = await this.openai.createCompletion({
        model: "gpt-3.5-turbo",
        messages: [
          {
            role: "system",
            content: "You are an expert question generator for educational assessments."
          },
          {
            role: "user",
            content: prompt
          }
        ],
        max_tokens: 1200,
        temperature: 0.8
      });

      const response = completion.data.choices[0].message.content;
      return JSON.parse(response);

    } catch (error) {
      console.error('Generate questions error:', error);
      return this.getFallbackQuestions(params);
    }
  }

  /**
   * Generate Concept Explanation
   */
  async generateConceptExplanation(params) {
    const { concept, subject, level, learningStyle, examples, includeAnalogies } = params;

    if (!this.openai) {
      return this.getFallbackExplanation(params);
    }

    try {
      const prompt = `Explain the concept "${concept}" in ${subject} for a ${level} level student with ${learningStyle} learning style.

Include:
1. Clear main explanation
2. Key points (5-7 bullet points)
3. ${examples ? '3 practical examples' : 'Relevant examples'}
4. ${includeAnalogies ? 'Helpful analogies' : 'Simple comparisons'}
5. Real-world applications
6. Related concepts to explore
7. Estimated time to understand (in minutes)

Format as JSON with explanation, keyPoints, examples, analogies, realWorldApplications, relatedConcepts, and estimatedTime fields.`;

      const completion = await this.openai.createCompletion({
        model: "gpt-3.5-turbo",
        messages: [
          {
            role: "system",
            content: "You are an expert educator who explains concepts clearly and engagingly."
          },
          {
            role: "user",
            content: prompt
          }
        ],
        max_tokens: 1000,
        temperature: 0.7
      });

      const response = completion.data.choices[0].message.content;
      return JSON.parse(response);

    } catch (error) {
      console.error('Generate explanation error:', error);
      return this.getFallbackExplanation(params);
    }
  }

  /**
   * Generate Step-by-Step Solution
   */
  async generateStepByStepSolution(params) {
    const { problem, subject, problemType, includeExplanations } = params;

    if (!this.openai) {
      return this.getFallbackSolution(params);
    }

    try {
      const prompt = `Solve this ${subject} problem step by step: "${problem}"

${includeExplanations ? 'Include detailed explanations for each step.' : 'Focus on the solution steps.'}

Provide:
1. Step-by-step solution
2. Alternative methods (if applicable)
3. Key formulas used
4. Common mistakes to avoid
5. Estimated time to solve
6. Difficulty level

Format as JSON with steps, methods, keyFormulas, commonMistakes, estimatedTime, and difficulty fields.`;

      const completion = await this.openai.createCompletion({
        model: "gpt-3.5-turbo",
        messages: [
          {
            role: "system",
            content: "You are a mathematical and scientific problem-solving expert."
          },
          {
            role: "user",
            content: prompt
          }
        ],
        max_tokens: 1200,
        temperature: 0.6
      });

      const response = completion.data.choices[0].message.content;
      return JSON.parse(response);

    } catch (error) {
      console.error('Generate solution error:', error);
      return this.getFallbackSolution(params);
    }
  }

  /**
   * Fallback Response Methods
   */
  getFallbackResponse(context) {
    const responses = [
      "I'd be happy to help you with that! Let me break this down into simple steps...",
      "That's a great question! Here's how we can approach this topic...",
      "Let me explain this concept in a way that's easier to understand...",
      "I understand what you're asking. Here's a step-by-step explanation..."
    ];

    const randomResponse = responses[Math.floor(Math.random() * responses.length)];

    return {
      response: `${randomResponse} I'm currently operating in basic mode. For more detailed AI-powered explanations, please ensure the AI service is configured.`,
      suggestions: ["Try asking about specific concepts", "Request step-by-step solutions", "Ask for examples"],
      relatedTopics: [],
      nextSteps: ["Practice with similar problems", "Review related concepts"],
      confidence: 0.5
    };
  }

  getFallbackRecommendations(analytics, userProfile) {
    return {
      topics: ["Review course fundamentals", "Practice with sample questions", "Focus on weak areas"],
      studyPlan: [
        "Start with 30-minute study sessions",
        "Review previous lessons daily",
        "Take practice tests weekly"
      ],
      difficultyAdjustments: ["Adjust pace based on comprehension", "Focus more time on difficult topics"],
      suggestedResources: ["Video tutorials", "Practice worksheets", "Interactive quizzes"],
      estimatedStudyTime: "2-3 hours per week"
    };
  }

  getFallbackQuestions(params) {
    return [
      {
        question: `Practice question about ${params.topic}`,
        type: "multiple_choice",
        options: ["Option A", "Option B", "Option C", "Option D"],
        correct_answer: "Option A",
        explanation: "This is a practice question generated in basic mode.",
        difficulty: params.difficulty,
        estimated_time: 2
      }
    ];
  }

  getFallbackExplanation(params) {
    return {
      explanation: `${params.concept} is an important topic in ${params.subject}. This explanation is provided in basic mode. For detailed AI-powered explanations, please configure the AI service.`,
      keyPoints: [
        "Key concept definition",
        "Important principles",
        "Practical applications",
        "Related topics"
      ],
      examples: ["Example 1", "Example 2", "Example 3"],
      analogies: ["Simple comparison 1", "Simple comparison 2"],
      realWorldApplications: ["Real-world use 1", "Real-world use 2"],
      relatedConcepts: ["Related topic 1", "Related topic 2"],
      estimatedTime: 5
    };
  }

  getFallbackSolution(params) {
    return {
      steps: [
        "Step 1: Understand the problem",
        "Step 2: Identify known and unknown variables",
        "Step 3: Apply appropriate formulas",
        "Step 4: Calculate the solution",
        "Step 5: Verify the answer"
      ],
      methods: ["Method 1: Direct approach", "Method 2: Alternative approach"],
      keyFormulas: ["Formula 1", "Formula 2"],
      commonMistakes: ["Common mistake 1", "Common mistake 2"],
      estimatedTime: 10,
      difficulty: "medium"
    };
  }

  /**
   * Utility Methods
   */
  extractSuggestions(response) {
    // Simple keyword extraction for suggestions
    const suggestions = [];
    if (response.includes('practice')) suggestions.push('Practice more questions');
    if (response.includes('review')) suggestions.push('Review the material');
    if (response.includes('example')) suggestions.push('Look at more examples');
    return suggestions;
  }

  extractRelatedTopics(response) {
    // Simple topic extraction
    const topics = [];
    const sentences = response.split('.');
    sentences.forEach(sentence => {
      if (sentence.toLowerCase().includes('related to')) {
        topics.push(sentence.trim());
      }
    });
    return topics;
  }

  extractNextSteps(response) {
    const steps = [];
    if (response.includes('next')) steps.push('Continue with the next topic');
    if (response.includes('practice')) steps.push('Practice the learned concepts');
    if (response.includes('review')) steps.push('Review and consolidate learning');
    return steps;
  }
}

// Export singleton instance
const aiTutorEngine = new AITutorEngine();

module.exports = aiTutorEngine;