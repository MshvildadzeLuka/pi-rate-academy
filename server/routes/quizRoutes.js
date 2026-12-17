const express = require('express');
const mongoose = require('mongoose');
const router = express.Router();
const QuizTemplate = require('../models/quizTemplateModel');
const StudentQuiz = require('../models/studentQuizModel');
const QuizAttempt = require('../models/quizAttemptModel');
const Question = require('../models/questionModel');
const PointsLedger = require('../models/pointsLedgerModel');
const Group = require('../models/groupModel');
const User = require('../models/userModel');
const RetakeRequest = require('../models/retakeRequestModel');
const { protect, restrictTo, checkOwnership } = require('../middleware/authMiddleware');
const asyncHandler = require('express-async-handler');
const ErrorResponse = require('../utils/errorResponse');

// ✅ FIX: This line has been corrected to import `createCloudinaryUploader`
// instead of the old `uploadToCloudinary` function.
const { upload, createCloudinaryUploader, handleUploadErrors } = require('../middleware/uploadMiddleware');

// Middleware to update quiz statuses
const updateQuizStatuses = asyncHandler(async (req, res, next) => {
  try {
    await StudentQuiz.updateAllStatuses();
  } catch (error) {
    console.error('Error updating quiz statuses:', error);
  }
  next(); // Always call next, even if the updater fails, so the app doesn't hang.
});

// NOTE: These static routes must be registered BEFORE '/:id', otherwise
// Express treats e.g. '/bank' as a quiz ID and the request fails.
// ==========================================
// Admin/Teacher All Quizzes View Capabilities
// ==========================================

// @route   GET /api/quizzes/bank
// @desc    Get all quiz templates for the bank / admin view
// @access  Private/Teacher,Admin
router.get('/bank', protect, restrictTo('Teacher', 'Admin'), asyncHandler(async (req, res) => {
  let query = {};
  // If role is Admin, fetch ALL templates. If Teacher, only fetch templates they created.
  if (req.user.role !== 'Admin') {
    query.creatorId = req.user._id;
  }
  
  const quizBank = await QuizTemplate.find(query)
    .populate('courseId', 'name')
    .sort({ createdAt: -1 });
  
  res.json({
    success: true,
    data: quizBank
  });
}));

// @route   GET /api/quizzes/templates/detail/:id
// @desc    Get a single QuizTemplate by its ID directly for editing/previewing
// @access  Private/Teacher,Admin
router.get('/templates/detail/:id', protect, restrictTo('Teacher', 'Admin'), asyncHandler(async (req, res, next) => {
    const template = await QuizTemplate.findById(req.params.id)
        .populate('questions')
        .populate('courseId', 'name');
        
    if (!template) {
        return next(new ErrorResponse('Quiz template not found', 404));
    }
    
    res.json({ success: true, data: template });
}));

// @route   POST /api/quizzes/templates/:id/preview
// @desc    Generate a mock StudentQuiz for Teacher to preview the quiz
// @access  Private/Teacher,Admin
router.post('/templates/:id/preview', protect, restrictTo('Teacher', 'Admin'), asyncHandler(async (req, res, next) => {
    const template = await QuizTemplate.findById(req.params.id);
    if (!template) return next(new ErrorResponse('Template not found', 404));
    
    // Create a mock StudentQuiz instance bound to the teacher so they can run through it
    let studentQuiz = await StudentQuiz.findOne({ templateId: template._id, studentId: req.user._id });
    
    if (!studentQuiz) {
        studentQuiz = await StudentQuiz.create({
            studentId: req.user._id,
            courseId: template.courseId[0] || null,
            templateId: template._id,
            status: 'active',
            dueDate: template.endTime,
            startTime: template.startTime,
            templatePoints: template.points,
            templateTitle: template.title
        });
    } else {
        // Reset status if they want to preview again
        studentQuiz.status = 'active';
        studentQuiz.submission = undefined;
        studentQuiz.grade = undefined;
        await studentQuiz.save();
    }
    
    res.status(200).json({ success: true, data: studentQuiz });
}));

// @route   GET /api/quizzes/templates/:templateId/analytics
// @desc    Get analytics for a specific quiz template
// @access  Private
router.get('/templates/:templateId/analytics', protect, asyncHandler(async (req, res, next) => {
    const { templateId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(templateId)) {
        return next(new ErrorResponse('Invalid template ID', 400));
    }

    const template = await QuizTemplate.findById(templateId).populate('courseId');
    if (!template) {
        return next(new ErrorResponse('Quiz template not found', 404));
    }

    // Robustness: Authorize user access
    // req.user.groups is populated by `protect`, so use each group's _id.
    const userGroupIds = (req.user.groups || []).map(g => (g && g._id ? g._id : g).toString());
    const templateGroupIds = (template.courseId || []).filter(Boolean).map(c => (c._id || c).toString());
    const hasAccess = userGroupIds.some(userGroupId => templateGroupIds.includes(userGroupId));
    
    if (req.user.role !== 'Admin' && !hasAccess) {
        return next(new ErrorResponse('Not authorized to view analytics for this quiz', 403));
    }

    const studentQuizzes = await StudentQuiz.find({ templateId });

    if (studentQuizzes.length === 0 || !studentQuizzes[0].templatePoints) {
        return res.json({ success: true, data: { classAveragePercentage: 0 } });
    }

    const totalPossiblePoints = studentQuizzes[0].templatePoints;
    let totalScores = 0;
    let submissionCount = 0;

    studentQuizzes.forEach(sq => {
        if (sq.grade && typeof sq.grade.score === 'number') {
            totalScores += sq.grade.score;
            submissionCount++;
        }
    });

    const maxTotalScore = totalPossiblePoints * submissionCount;
    // Clamp: grades given before the quiz's points were reduced can exceed the new total.
    const classAveragePercentage = maxTotalScore > 0 ? Math.min(100, (totalScores / maxTotalScore) * 100) : 0;

    res.json({ success: true, data: { classAveragePercentage: classAveragePercentage.toFixed(0) } });
}));

// @route   POST /api/quizzes
// @desc    Create a new quiz
// @access  Private/Teacher,Admin
router.post('/', protect, restrictTo('Teacher', 'Admin'), asyncHandler(async (req, res, next) => {
  const {
    title, description, groupId, startTime, endTime, questions, timeLimit
  } = req.body;

  if (!title || !groupId || !startTime || !endTime || !questions || !questions.length) {
    return next(new ErrorResponse('Required fields are missing.', 400));
  }
  
  const session = await mongoose.startSession();
  try {
    session.startTransaction();

    const questionPayload = questions.map(q => ({ ...q, createdBy: req.user._id }));
    const createdQuestions = await Question.insertMany(questionPayload, { session });
    
    // ✅ This calculation is now the single source of truth.
    const totalPoints = createdQuestions.reduce((sum, q) => sum + (q.points || 0), 0);

    const templateData = {
      title, description, courseId: [groupId], creatorId: req.user._id,
      startTime: new Date(startTime), endTime: new Date(endTime), questions: createdQuestions.map(q => q._id),
      points: totalPoints,
      timeLimit,
      // Pass the new security fields from the frontend request if they exist
      isProtected: req.body.isProtected || false,
      allowRetakes: req.body.allowRetakes || false,
      retakePolicy: req.body.retakePolicy || 'highest'
    };
    
    const [newTemplate] = await QuizTemplate.create([templateData], { session });
    
    const group = await Group.findById(groupId).populate('users').session(session);
    if (!group) throw new ErrorResponse('Group not found', 404);
    
    const studentIds = group.users.filter(u => u.role === 'Student').map(u => u._id);
    if (studentIds.length > 0) {
      await StudentQuiz.createStudentQuizzes(newTemplate, studentIds, groupId, session);
    }

    await session.commitTransaction();
    const populatedTemplate = await QuizTemplate.findById(newTemplate._id).populate('questions');
    res.status(201).json({ success: true, data: populatedTemplate });
  } catch (error) {
    await session.abortTransaction();
    return next(error);
  } finally {
    session.endSession();
  }
}));

// @route   GET /api/quizzes/teacher/:groupId
// @desc    Get all quizzes for a teacher/admin (Per-Student View)
// @access  Private/Teacher,Admin
router.get('/teacher/:groupId', protect, restrictTo('Teacher', 'Admin'), updateQuizStatuses, asyncHandler(async (req, res) => {
  const { groupId } = req.params;
  const { status } = req.query;
  
  if (!mongoose.Types.ObjectId.isValid(groupId)) {
    return res.status(400).json({ success: false, message: 'Invalid group ID' });
  }
  
  const templates = await QuizTemplate.find({ courseId: { $in: [groupId] } });
  const templateIds = templates.map(t => t._id);
  
  if (templateIds.length === 0) {
    return res.json({ success: true, data: [] });
  }
  
  let query = { templateId: { $in: templateIds } };
  
  // ✅ FIX: This now correctly handles the "completed,graded" string from the frontend.
  // It splits the string by the comma and uses the $in operator to find documents
  // that match ANY of the statuses in the resulting array.
  if (status && status !== 'all') {
    query.status = { $in: status.split(',') };
  }
  
  const allStudentQuizzes = await StudentQuiz.find(query)
    .populate('studentId', 'firstName lastName email role')
    .populate({
      path: 'templateId',
      select: 'title description points allowRetakes isProtected timeLimit startTime endTime'
    })
    .sort({ dueDate: -1 });

  // Hide teachers'/admins' own "Preview as Student" copies from the class list.
  const studentQuizzes = allStudentQuizzes.filter(sq => !(sq.studentId && ['Teacher', 'Admin'].includes(sq.studentId.role)));

  res.json({
    success: true,
    data: studentQuizzes
  });
}));

// @route   GET /api/quizzes/student
// @desc    Get all quizzes for a student
router.get('/student', protect, restrictTo('Student'), updateQuizStatuses, asyncHandler(async (req, res) => {
  const { status } = req.query;
  const query = { studentId: req.user._id };

  // ✅ FIX: This now handles comma-separated statuses (e.g., "completed,graded")
  if (status && status !== 'all') {
    query.status = { $in: status.split(',') };
  }

  const quizzes = await StudentQuiz.find(query)
    .populate({
      path: 'templateId',
      select: 'title description points questions startTime endTime timeLimit requiresPassword isProtected allowRetakes',
      populate: { path: 'questions' }
    })
    .sort({ dueDate: -1 });

  res.status(200).json({ success: true, data: quizzes });
}));

// @route   GET /api/quizzes/:id
// @desc    Get a single StudentQuiz by its ID (Unified View)
// @access  Private
router.get('/:id', protect, asyncHandler(async (req, res, next) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    return next(new ErrorResponse('Invalid quiz ID', 400));
  }
  
  // ✅ This query is now perfected to fetch everything the detail view needs.
  const studentQuiz = await StudentQuiz.findById(req.params.id)
    .populate({
      path: 'templateId',
      select: 'title description points timeLimit questions isProtected allowRetakes',
      populate: {
        path: 'questions',
        model: 'Question'
      }
    })
    .populate('studentId', 'firstName lastName email');
  
  if (!studentQuiz) {
    return next(new ErrorResponse('Quiz not found', 404));
  }
  
  // Authorization Check
  const isOwner = studentQuiz.studentId._id.toString() === req.user._id.toString();
  const userGroupIds = (req.user.groups || []).map(g => g._id.toString());
  const hasAccess = userGroupIds.includes(studentQuiz.courseId.toString());
  
  if (!isOwner && req.user.role !== 'Admin' && !hasAccess) {
      return next(new ErrorResponse('Not authorized to access this quiz', 403));
  }
  
  res.json({
    success: true,
    data: studentQuiz 
  });
}));

// @route   PUT /api/quizzes/:id
// @desc    Update a quiz template (settings + questions)
// @access  Private/Teacher,Admin
//
// Questions that already exist (sent with their `_id`) are updated in place so
// that students' past attempts and answer reviews keep pointing at them.
// New questions are created. Questions removed from the quiz are only
// unlinked from it, never deleted, so no historical data is lost.
router.put('/:id', protect, restrictTo('Teacher', 'Admin'), checkOwnership('quizTemplate', 'creatorId'), asyncHandler(async (req, res, next) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    return next(new ErrorResponse('Invalid quiz ID format', 400));
  }

  const { questions } = req.body;
  if (questions !== undefined && (!Array.isArray(questions) || questions.length === 0)) {
    return next(new ErrorResponse('A quiz must have at least one question.', 400));
  }

  const session = await mongoose.startSession();
  try {
    session.startTransaction();

    const template = await QuizTemplate.findById(req.params.id).session(session);
    if (!template) {
      throw new ErrorResponse('Quiz template not found', 404);
    }

    // Only copy fields that are part of the template (never _id, creatorId, etc.)
    const editableFields = ['title', 'description', 'timeLimit', 'isProtected', 'allowRetakes', 'retakePolicy', 'shuffleQuestions', 'shuffleOptions'];
    editableFields.forEach(field => {
      if (req.body[field] !== undefined) template[field] = req.body[field];
    });
    if (req.body.timeLimit === null || req.body.timeLimit === '') template.timeLimit = undefined;

    if (req.body.groupId && mongoose.Types.ObjectId.isValid(req.body.groupId)) {
      template.courseId = [req.body.groupId];
    }
    if (req.body.startTime) template.startTime = new Date(req.body.startTime);
    if (req.body.endTime) template.endTime = new Date(req.body.endTime);
    if (template.endTime <= template.startTime) {
      throw new ErrorResponse('End time must be after start time.', 400);
    }

    if (Array.isArray(questions)) {
      const currentIds = new Set(template.questions.map(id => id.toString()));
      const finalIds = [];

      for (const q of questions) {
        const questionData = {
          text: q.text,
          options: (q.options || []).map(o => ({ text: o.text, isCorrect: !!o.isCorrect, explanation: o.explanation })),
          points: Number(q.points) >= 0 ? Number(q.points) : 1,
          solution: q.solution || '',
          imageUrl: q.imageUrl || undefined,
          imagePublicId: q.imagePublicId || undefined,
          type: q.type || 'multiple-choice'
        };

        const existingId = q._id && mongoose.Types.ObjectId.isValid(q._id) && currentIds.has(q._id.toString()) ? q._id.toString() : null;

        if (existingId) {
          const existing = await Question.findById(existingId).session(session);
          if (existing) {
            existing.set(questionData);
            await existing.save({ session });
            finalIds.push(existing._id);
            continue;
          }
        }

        const [created] = await Question.create([{ ...questionData, createdBy: req.user._id }], { session });
        finalIds.push(created._id);
      }

      template.questions = finalIds;
    }

    // Recalculate total points based on the final set of questions
    const questionDocs = await Question.find({ _id: { $in: template.questions } }).session(session);
    template.points = questionDocs.reduce((sum, q) => sum + (q.points || 0), 0);

    const updatedTemplate = await template.save({ session });

    // Propagate changes to all assigned student quizzes
    await StudentQuiz.updateMany(
      { templateId: updatedTemplate._id },
      { $set: {
          templatePoints: updatedTemplate.points,
          dueDate: updatedTemplate.endTime,
          templateTitle: updatedTemplate.title,
          startTime: updatedTemplate.startTime
        }
      },
      { session }
    );

    await session.commitTransaction();

    // Make sure every student currently in the quiz's group(s) has the quiz
    // (e.g. students who joined the group after the quiz was created).
    for (const groupId of updatedTemplate.courseId) {
      const group = await Group.findById(groupId).populate('users', 'role');
      if (!group) continue;
      const studentIds = group.users.filter(u => u && u.role === 'Student').map(u => u._id);
      if (studentIds.length === 0) continue;
      const existing = await StudentQuiz.find({ templateId: updatedTemplate._id, studentId: { $in: studentIds } }).select('studentId');
      const have = new Set(existing.map(sq => sq.studentId.toString()));
      const missing = studentIds.filter(id => !have.has(id.toString()));
      if (missing.length > 0) {
        await StudentQuiz.createStudentQuizzes(updatedTemplate, missing, groupId);
      }
    }

    // Refresh statuses (e.g. a past-due quiz becomes active again if the deadline was extended)
    const affected = await StudentQuiz.find({ templateId: updatedTemplate._id, status: { $in: ['upcoming', 'active', 'past-due'] } });
    await Promise.all(affected.map(sq => sq.save().catch(err => console.error('Status refresh failed:', err.message))));

    await updatedTemplate.populate([
        { path: 'questions' },
        { path: 'courseId', select: 'name' }
    ]);

    res.json({ success: true, data: updatedTemplate });

  } catch (error) {
    if (session.inTransaction()) await session.abortTransaction();
    next(error);
  } finally {
    session.endSession();
  }
}));

// @route   DELETE /api/quizzes/:id
// @desc    Delete a quiz template and associated student quizzes
// @access  Private/Teacher,Admin
router.delete('/:id', protect, restrictTo('Teacher', 'Admin'), checkOwnership('quizTemplate', 'creatorId'), asyncHandler(async (req, res, next) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    return next(new ErrorResponse('Invalid quiz ID', 400));
  }
  
  const template = await QuizTemplate.findById(req.params.id);
  
  if (!template) {
    return next(new ErrorResponse('Quiz template not found', 404));
  }
  
  const session = await mongoose.startSession();
  session.startTransaction();
  
  try {
    // Delete associated questions
    await Question.deleteMany({ _id: { $in: template.questions } });
    
    // Delete associated student quizzes
    await StudentQuiz.deleteMany({ templateId: template._id });
    
    // Delete the template
    await QuizTemplate.findByIdAndDelete(req.params.id);
    
    await session.commitTransaction();
    
    res.json({
      success: true,
      message: 'Quiz and all associated student quizzes deleted successfully'
    });
  } catch (error) {
    await session.abortTransaction();
    next(error);
  } finally {
    session.endSession();
  }
}));

// @route   POST /api/quizzes/:id/start
// @desc    Start a quiz attempt (Per-Student Model)
// @access  Private
router.post('/:id/start', protect, asyncHandler(async (req, res, next) => {
  const studentQuiz = await StudentQuiz.findById(req.params.id).populate('templateId');
  if (!studentQuiz) return next(new ErrorResponse('Quiz not found', 404));
  
  if (studentQuiz.studentId.toString() !== req.user._id.toString()) {
    return next(new ErrorResponse('Not authorized to take this quiz', 403));
  }
  
  // Teachers/Admins previewing their own copy may start it at any time.
  const isStaffPreview = ['Teacher', 'Admin'].includes(req.user.role);
  if (!isStaffPreview && !studentQuiz.canStart()) {
    return next(new ErrorResponse('Cannot start quiz at this time.', 400));
  }
  
  // If attempt already exists but is in-progress, return the existing one.
  const existingAttempt = await QuizAttempt.findOne({ 
      studentQuiz: studentQuiz._id, 
      status: 'in-progress' 
  });
  if (existingAttempt) {
      return res.status(200).json({ success: true, data: existingAttempt });
  }

  const existingAttemptsCount = await QuizAttempt.countDocuments({ studentQuiz: studentQuiz._id });

  const attempt = new QuizAttempt({
    studentQuiz: studentQuiz._id,
    student: req.user._id,
    template: studentQuiz.templateId._id,
    attemptNumber: existingAttemptsCount + 1,
  });
  await attempt.save();
  
  studentQuiz.status = 'in-progress';
  await studentQuiz.save();
  
  res.status(201).json({ success: true, data: attempt });
}));

// @route   POST /api/quizzes/attempt/:attemptId/answer
// @desc    Submit an answer for a question
// @access  Private
router.post('/attempt/:attemptId/answer', protect, asyncHandler(async (req, res, next) => {
  const { attemptId } = req.params;
  const { questionId, selectedOptionIndex } = req.body;
  
  if (!mongoose.Types.ObjectId.isValid(attemptId)) {
    return next(new ErrorResponse('Invalid attempt ID', 400));
  }
  
  const attempt = await QuizAttempt.findById(attemptId)
    .populate('template');
  
  if (!attempt) {
    return next(new ErrorResponse('Attempt not found', 404));
  }
  
  // Check if attempt belongs to user
  if (attempt.student.toString() !== req.user._id.toString()) {
    return next(new ErrorResponse('Not authorized to access this attempt', 403));
  }
  
  // Check if attempt is still in progress
  if (attempt.status !== 'in-progress') {
    return next(new ErrorResponse('Attempt is already submitted', 400));
  }
  
  // Find the question
  const question = await Question.findById(questionId);
  if (!question) {
    return next(new ErrorResponse('Question not found', 404));
  }
  
  // Check if answer already exists
  const existingAnswerIndex = attempt.answers.findIndex(
    a => a.question && a.question.toString() === questionId
  );
  
  // Calculate points
  const isCorrect = question.options[selectedOptionIndex] && question.options[selectedOptionIndex].isCorrect;
  const pointsAwarded = isCorrect ? question.points : 0;
  
  if (existingAnswerIndex !== -1) {
    // Update existing answer
    attempt.answers[existingAnswerIndex] = {
      question: questionId,
      selectedOptionIndex,
      pointsAwarded,
      answeredAt: new Date()
    };
  } else {
    // Add new answer
    attempt.answers.push({
      question: questionId,
      selectedOptionIndex,
      pointsAwarded,
      answeredAt: new Date()
    });
  }
  
  const updatedAttempt = await attempt.save();
  
  res.json({
    success: true,
    data: updatedAttempt
  });
}));

// @route   POST /api/quizzes/attempt/:attemptId/submit
// @desc    Submit a quiz attempt (Per-Student Model)
// @access  Private
router.post('/attempt/:attemptId/submit', protect, asyncHandler(async (req, res, next) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.attemptId)) {
    return next(new ErrorResponse('Invalid attempt ID', 400));
  }

  // ✅ FIX: Added retry logic for handling write conflicts
  const MAX_RETRIES = 3;
  for (let i = 0; i < MAX_RETRIES; i++) {
    const session = await mongoose.startSession();
    try {
      session.startTransaction();

      const attempt = await QuizAttempt.findById(req.params.attemptId).session(session);

      if (!attempt) throw new ErrorResponse('Attempt not found', 404);
      if (attempt.student.toString() !== req.user._id.toString()) throw new ErrorResponse('Not authorized', 403);
      if (attempt.status !== 'in-progress') throw new ErrorResponse('Attempt is already submitted', 400);

      // ✅ FIX FOR 0 POINTS: Take final answers directly from the frontend request
      if (req.body.answers && Array.isArray(req.body.answers)) {
          attempt.answers = req.body.answers.map(ans => ({
              question: ans.question || ans.questionId,
              selectedOptionIndex: ans.selectedOptionIndex,
              answeredAt: ans.answeredAt || new Date()
          }));
      }

      attempt.status = 'submitted';
      attempt.endTime = new Date();
      attempt.timeTaken = (attempt.endTime - attempt.startTime) / 1000;
      
      await attempt.autoGrade(); // This calculates and sets attempt.score

      const studentQuiz = await StudentQuiz.findById(attempt.studentQuiz).session(session);
      if (!studentQuiz) throw new ErrorResponse('Associated student quiz not found', 404);

      await attempt.save({ session });

      // Work out the quiz grade according to the template's retake policy
      // (highest / latest / average of all finished attempts).
      const template = await QuizTemplate.findById(attempt.template._id || attempt.template).select('title retakePolicy').session(session);
      const finishedAttempts = await QuizAttempt.find({
        studentQuiz: studentQuiz._id,
        status: { $in: ['submitted', 'graded', 'completed'] }
      }).select('score').session(session);
      const scores = finishedAttempts.map(a => a.score || 0);
      const policy = (template && template.retakePolicy) || 'highest';
      let finalScore = attempt.score;
      if (scores.length > 1) {
        if (policy === 'highest') finalScore = Math.max(...scores);
        else if (policy === 'average') finalScore = Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 100) / 100;
      }

      studentQuiz.submission = {
        answers: attempt.answers,
        submittedAt: attempt.endTime,
        isLate: attempt.endTime > studentQuiz.dueDate
      };
      studentQuiz.grade = { score: finalScore };
      studentQuiz.lastAttemptId = attempt._id;
      // The pre-save hook will set the status to 'graded' or 'completed'

      await studentQuiz.save({ session });

      // Keep exactly one points entry per quiz: drop entries of earlier
      // attempts of this same quiz and record the current final score.
      const otherAttemptIds = finishedAttempts.map(a => a._id).filter(id => !id.equals(attempt._id));
      if (otherAttemptIds.length > 0) {
        await PointsLedger.deleteMany({ sourceId: { $in: otherAttemptIds }, sourceType: 'quiz' }).session(session);
      }
      const pointsPossible = studentQuiz.templatePoints || 0;
      await PointsLedger.findOneAndUpdate(
        { sourceId: attempt._id, sourceType: 'quiz' },
        {
          studentId: attempt.student,
          courseId: studentQuiz.courseId,
          sourceTitle: (template && template.title) || studentQuiz.templateTitle || 'Quiz',
          pointsEarned: finalScore,
          pointsPossible,
          percentage: pointsPossible > 0 ? Math.min(100, (finalScore / pointsPossible) * 100) : 0,
          awardedAt: new Date()
        },
        { upsert: true, new: true, session }
      );

      await session.commitTransaction();
      session.endSession();
      
      return res.json({ success: true, data: attempt }); // Success, exit the loop

    } catch (error) {
      await session.abortTransaction();
      session.endSession();
      
      // Check if the error is a write conflict and if we can still retry
      if (error.code === 112 && i < MAX_RETRIES - 1) {
        console.log(`Write conflict detected. Retrying submission (attempt ${i + 2})...`);
        await new Promise(resolve => setTimeout(resolve, Math.random() * 100)); // Wait a bit before retrying
        continue; // Go to the next loop iteration
      }
      
      // If it's not a write conflict or we've run out of retries, pass the error on
      return next(error);
    }
  }
}));

// @route   GET /api/quizzes/attempt/:attemptId/results
// @desc    Get quiz results (Per-Student Model)
// @access  Private
router.get('/attempt/:attemptId/results', protect, asyncHandler(async (req, res, next) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.attemptId)) {
    return next(new ErrorResponse('Invalid attempt ID', 400));
  }
  
  const attempt = await QuizAttempt.findById(req.params.attemptId)
    .populate({
        path: 'template',
        populate: { path: 'questions' }
    })
    .populate('student', 'firstName lastName');

  if (!attempt) return next(new ErrorResponse('Attempt not found', 404));

  const isOwner = attempt.student._id.toString() === req.user._id.toString();
  const isTeacherOrAdmin = ['Teacher', 'Admin'].includes(req.user.role);

  if (!isOwner && !isTeacherOrAdmin) {
    return next(new ErrorResponse('Not authorized', 403));
  }
  
  res.json({ success: true, data: attempt });
}));

// @route   GET /api/quizzes/:id/analytics
// @desc    Get quiz analytics (Per-Student Model)
// @access  Private/Teacher,Admin
router.get('/:id/analytics', protect, restrictTo('Teacher', 'Admin'), checkOwnership('quizTemplate', 'creatorId'), asyncHandler(async (req, res, next) => {
  if (!req.params.id || !mongoose.Types.ObjectId.isValid(req.params.id)) {
    return next(new ErrorResponse('Invalid quiz ID format', 400));
  }
  
  const templateId = new mongoose.Types.ObjectId(req.params.id);
  const template = await QuizTemplate.findById(templateId)
    .populate({
      path: 'courseId',
      populate: { path: 'users' }
    });
  
  if (!template) {
    return next(new ErrorResponse('Quiz template not found', 404));
  }
  
  // Get all student quizzes for this template
  const studentQuizzes = await StudentQuiz.find({ templateId: templateId })
    .populate('studentId', 'firstName lastName email')
    .sort({ 'grade.score': -1 });
  
  // Calculate analytics
  let totalStudents = 0;
  // Count students across all groups associated with this quiz
  template.courseId.forEach(group => {
    if (!group || !Array.isArray(group.users)) return; // group may have been deleted
    totalStudents += group.users.filter(u => u && u.role === 'Student').length;
  });
  
  const attemptedCount = studentQuizzes.filter(sq => sq.status !== 'not-started').length;
  const completedCount = studentQuizzes.filter(sq => sq.status === 'submitted' || sq.status === 'graded').length;
  
  const scores = studentQuizzes
    .filter(sq => sq.grade && sq.grade.score !== undefined)
    .map(sq => sq.grade.score);
  
  const averageScore = scores.length > 0 ? scores.reduce((sum, score) => sum + score, 0) / scores.length : 0;
  const highestScore = scores.length > 0 ? Math.max(...scores) : 0;
  const lowestScore = scores.length > 0 ? Math.min(...scores) : 0;
  
  const completionRate = totalStudents > 0 ? (attemptedCount / totalStudents) * 100 : 0;
  
  // Get question-level analytics
  const questionAnalytics = [];
  if (template.questions && template.questions.length > 0) {
    for (const questionId of template.questions) {
      const question = await Question.findById(questionId);
      if (!question) continue;
      
      const correctAnswers = await QuizAttempt.aggregate([
        { $match: { template: templateId } },
        { $unwind: "$answers" },
        { $match: { "answers.question": questionId } },
        { 
          $group: {
            _id: "$answers.isCorrect",
            count: { $sum: 1 }
          }
        }
      ]);
      
      let correctCount = 0;
      let totalAnswers = 0;
      
      correctAnswers.forEach(item => {
        totalAnswers += item.count;
        if (item._id === true) correctCount = item.count;
      });
      
      const correctPercentage = totalAnswers > 0 ? (correctCount / totalAnswers) * 100 : 0;
      
      questionAnalytics.push({
        questionId: questionId,
        questionText: question.text,
        correctAnswers: correctCount,
        totalAnswers: totalAnswers,
        correctPercentage: correctPercentage
      });
    }
  }
  
  res.json({
    success: true,
    data: {
      participation: {
        totalStudents,
        attemptedCount,
        completedCount,
        completionRate
      },
      performance: {
        averageScore,
        highestScore,
        lowestScore,
        scores
      },
      questionAnalytics,
      studentQuizzes
    }
  });
}));

// @route   POST /api/quizzes/questions/image-upload
// @desc    Upload an image for a question
// @access  Private/Teacher,Admin
router.post(
  '/questions/image-upload', 
  protect, 
  restrictTo('Teacher', 'Admin'), 
  upload.single('image'), 
  createCloudinaryUploader('quiz-questions'), 
  (req, res) => {
    if (!req.file || !req.file.url) {
      return res.status(400).json({ success: false, message: 'Image upload failed.' });
    }
    
    res.json({
      success: true,
      data: {
        imageUrl: req.file.url,
        publicId: req.file.public_id
      }
    });
  }
);

// @route   GET /api/quizzes/question-banks/:groupId
// @desc    Get question banks for a group
// @access  Private/Teacher,Admin
router.get('/question-banks/:groupId', protect, restrictTo('Teacher', 'Admin'), asyncHandler(async (req, res) => {
  const { groupId } = req.params;
  
  if (!mongoose.Types.ObjectId.isValid(groupId)) {
    return res.status(400).json({
      success: false,
      message: 'Invalid group ID'
    });
  }
  
  // Get question banks owned by the user or shared with the organization
  const QuestionBank = require('../models/questionBankModel');
  const questionBanks = await QuestionBank.find({
    $or: [
      { owner: req.user._id },
      { accessLevel: 'organization', organization: req.user.organization },
      { accessLevel: 'public' }
    ]
  }).populate('questions');
  
  res.json({
    success: true,
    data: questionBanks
  });
}));

// @route   PUT /api/quizzes/grade/:quizId
// @desc    Grade a student quiz
// @access  Private/Teacher,Admin
router.put('/grade/:quizId', protect, restrictTo('Teacher', 'Admin'), asyncHandler(async (req, res, next) => {
  const { quizId } = req.params;
  const { score, feedback } = req.body;

  const studentQuiz = await StudentQuiz.findById(quizId)
    .populate('templateId', 'points title');

  if (!studentQuiz) {
    return next(new ErrorResponse('Quiz not found', 404));
  }

  if (!['submitted', 'past-due'].includes(studentQuiz.status)) {
    return next(new ErrorResponse('Can only grade submitted or past-due quizzes', 400));
  }

  if (score < 0 || score > studentQuiz.templateId.points) {
    return next(new ErrorResponse(`Score must be between 0 and ${studentQuiz.templateId.points}`, 400));
  }

  studentQuiz.grade = {
    score,
    feedback,
    gradedBy: req.user._id,
    gradedAt: new Date()
  };

  studentQuiz.status = 'graded';
  await studentQuiz.save();

  await PointsLedger.findOneAndUpdate(
    { sourceId: studentQuiz._id, sourceType: 'quiz' },
    {
      studentId: studentQuiz.studentId,
      courseId: studentQuiz.courseId,
      pointsEarned: score,
      pointsPossible: studentQuiz.templateId.points,
      awardedAt: new Date(),
      sourceTitle: studentQuiz.templateId.title
    },
    { upsert: true, new: true }
  );

  res.status(200).json({ success: true, data: studentQuiz });
}));

// @route   POST /api/quizzes/:id/request-retake
// @desc    Request a retake for a quiz
// @access  Private/Student
router.post('/:id/request-retake', protect, restrictTo('Student'), asyncHandler(async (req, res, next) => {
  const { id } = req.params;
  const { reason } = req.body;
  
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return next(new ErrorResponse('Invalid quiz ID', 400));
  }
  
  const studentQuiz = await StudentQuiz.findById(id).populate('templateId', 'allowRetakes');
  
  if (!studentQuiz) {
    return next(new ErrorResponse('Quiz not found', 404));
  }
  
  // Check if user is the student
  if (studentQuiz.studentId.toString() !== req.user._id.toString()) {
    return next(new ErrorResponse('Not authorized to request retake for this quiz', 403));
  }
  
  // Check if retake is allowed
  if (!studentQuiz.templateId.allowRetakes) {
    return next(new ErrorResponse('Retakes are not allowed for this quiz', 400));
  }
  
  // Create retake request
  const retakeRequest = new RetakeRequest({
    student: req.user._id,
    quiz: studentQuiz._id,
    reason: reason || 'No reason provided',
    status: 'pending'
  });
  
  await retakeRequest.save();
  
  res.status(201).json({
    success: true,
    data: retakeRequest,
    message: 'Retake request submitted successfully'
  });
}));

// @route   GET /api/quizzes/templates/:groupId
// @desc    Get all quiz templates for a teacher/admin
// @access  Private/Teacher,Admin
router.get('/templates/:groupId', protect, restrictTo('Teacher', 'Admin'), asyncHandler(async (req, res) => {
  const { groupId } = req.params;
  const { status } = req.query;

  if (!mongoose.Types.ObjectId.isValid(groupId)) {
    return res.status(400).json({ success: false, message: 'Invalid group ID' });
  }

  const query = { courseId: { $in: [groupId] } };
  
  // Filter templates by time-based status
  const now = new Date();
  if (status && status !== 'all') {
    if (status === 'upcoming') {
      query.startTime = { $gt: now };
    } else if (status === 'active') {
      query.startTime = { $lte: now };
      query.endTime = { $gte: now };
    } else if (status === 'completed') {
      // For templates, 'completed' just means the end time has passed.
      query.endTime = { $lt: now };
    }
  }

  const templates = await QuizTemplate.find(query)
    .populate('courseId', 'name')
    .sort({ startTime: -1 });
    
  res.json({ success: true, data: templates });
}));

// @route   PUT /api/quizzes/attempt/:attemptId/autosave
// @desc    Auto-save draft answers without submitting
// @access  Private/Student
router.put('/attempt/:attemptId/autosave', protect, asyncHandler(async (req, res, next) => {
  const { attemptId } = req.params;
  const answers = req.body.answers || req.body;

  if (!mongoose.Types.ObjectId.isValid(attemptId)) return next(new ErrorResponse('Invalid attempt ID', 400));
  if (!Array.isArray(answers)) return next(new ErrorResponse('Answers data must be an array', 400));

  const attempt = await QuizAttempt.findById(attemptId);
  if (!attempt) return next(new ErrorResponse('Attempt not found', 404));
  if (attempt.student.toString() !== req.user._id.toString()) return next(new ErrorResponse('Not authorized', 403));
  if (attempt.status !== 'in-progress') return res.status(200).json({ success: true }); // Ignore quietly if already submitted

  for (const ans of answers) {
    const qId = ans.question || ans.questionId;
    if (!mongoose.Types.ObjectId.isValid(qId)) continue;
    
    const existingIndex = attempt.answers.findIndex(a => a.question && a.question.toString() === qId.toString());

    if (existingIndex !== -1) {
      attempt.answers[existingIndex].selectedOptionIndex = ans.selectedOptionIndex;
      attempt.answers[existingIndex].answeredAt = new Date();
    } else {
      attempt.answers.push({ question: qId, selectedOptionIndex: ans.selectedOptionIndex, answeredAt: new Date() });
    }
  }
  await attempt.save();
  res.status(200).json({ success: true });
}));

// @route   POST /api/quizzes/:id/duplicate
// @desc    Duplicate a quiz template and assign it to a new group
// @access  Private/Teacher,Admin
router.post('/:id/duplicate', protect, restrictTo('Teacher', 'Admin'), asyncHandler(async (req, res, next) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) return next(new ErrorResponse('Invalid quiz ID', 400));

  const { groupId } = req.body;
  if (!groupId || !mongoose.Types.ObjectId.isValid(groupId)) return next(new ErrorResponse('Valid group ID required', 400));

  const session = await mongoose.startSession();
  try {
    session.startTransaction();

    const originalTemplate = await QuizTemplate.findById(req.params.id).populate('questions').session(session);
    if (!originalTemplate) throw new ErrorResponse('Quiz not found', 404);

    const newQuestionsData = originalTemplate.questions.map(q => {
      // Plain copy without virtuals: the `id` virtual would otherwise copy the
      // original _id and the insert fails with a duplicate key error.
      const qObj = q.toObject({ virtuals: false });
      delete qObj._id;
      delete qObj.id;
      delete qObj.__v;
      (qObj.options || []).forEach(o => { delete o._id; });
      delete qObj.createdAt;
      delete qObj.updatedAt;
      qObj.createdBy = req.user._id;
      return qObj;
    });
    
    const newQuestions = await Question.insertMany(newQuestionsData, { session });
    const newQuestionIds = newQuestions.map(q => q._id);
    const totalPoints = newQuestions.reduce((sum, q) => sum + (q.points || 0), 0);

    const templateData = {
      title: `${originalTemplate.title} (Copy)`,
      description: originalTemplate.description,
      courseId: [groupId],
      creatorId: req.user._id,
      startTime: originalTemplate.startTime,
      endTime: originalTemplate.endTime,
      questions: newQuestionIds,
      points: totalPoints,
      timeLimit: originalTemplate.timeLimit,
      isProtected: originalTemplate.isProtected || false,
      allowRetakes: originalTemplate.allowRetakes || false,
      retakePolicy: originalTemplate.retakePolicy || 'highest'
    };

    const [newTemplate] = await QuizTemplate.create([templateData], { session });

    const group = await Group.findById(groupId).populate('users').session(session);
    const studentIds = group.users.filter(u => u.role === 'Student').map(u => u._id);
    
    if (studentIds.length > 0) {
      await StudentQuiz.createStudentQuizzes(newTemplate, studentIds, groupId, session);
    }

    await session.commitTransaction();
    const populatedTemplate = await QuizTemplate.findById(newTemplate._id).populate('questions');
    res.status(201).json({ success: true, data: populatedTemplate });

  } catch (error) {
    await session.abortTransaction();
    next(error);
  } finally {
    session.endSession();
  }
}));

// @route   POST /api/quizzes/:id/retake
// @desc    Reset a finished quiz so it can be taken again.
//          Previous attempts are kept (for history and the retake policy);
//          the grade shown is updated when the new attempt is submitted.
// @access  Private (the student who owns it; Teacher/Admin for their own preview copy)
router.post('/:id/retake', protect, asyncHandler(async (req, res, next) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) return next(new ErrorResponse('Invalid student quiz ID', 400));

  const studentQuiz = await StudentQuiz.findById(req.params.id).populate('templateId');
  if (!studentQuiz) return next(new ErrorResponse('Quiz assignment not found', 404));

  if (studentQuiz.studentId.toString() !== req.user._id.toString()) {
    return next(new ErrorResponse('Not authorized', 403));
  }

  const isStaff = ['Teacher', 'Admin'].includes(req.user.role);
  if (!studentQuiz.templateId) {
    return next(new ErrorResponse('This quiz no longer exists', 404));
  }
  if (!isStaff && !studentQuiz.templateId.allowRetakes) {
    return next(new ErrorResponse('Retakes are not allowed for this quiz', 400));
  }

  // Close any attempt that was left open so a fresh one can start.
  await QuizAttempt.updateMany(
    { studentQuiz: studentQuiz._id, status: 'in-progress' },
    { $set: { status: 'abandoned', endTime: new Date() } }
  );

  // Reset the StudentQuiz back to an open state. The pre-validate hook
  // recalculates the status (active, or past-due if the deadline passed).
  studentQuiz.status = 'active';
  studentQuiz.set('grade', undefined);
  studentQuiz.set('submission', undefined);
  studentQuiz.lastAttemptId = undefined;
  await studentQuiz.save();

  res.status(200).json({ success: true, message: 'Quiz reset successfully.', data: studentQuiz });
}));

module.exports = router;
