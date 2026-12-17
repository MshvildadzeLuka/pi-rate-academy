// quizzes.js (Enhanced Version)
// Comprehensive solution for Pi-Rate Academy Quiz System
// =========================================================================

// Constants
const QUIZ_ACTIONS = {
    CLOSE_MODAL: 'close-modal',
    VIEW_DETAIL: 'view-detail',
    BACK_TO_LIST: 'back-to-list',
    CREATE_QUIZ: 'create-quiz',
    EDIT_QUIZ: 'edit-quiz',
    DELETE_QUIZ: 'delete-quiz',
    CHANGE_TAB: 'change-tab',
    START_QUIZ: 'start-quiz',
    NEXT_QUESTION: 'next-question',
    PREV_QUESTION: 'prev-question',
    FINISH_QUIZ: 'finish-quiz',
    SELECT_OPTION: 'select-option',
    ADD_QUESTION: 'add-question',
    DELETE_QUESTION: 'delete-question',
    MOVE_QUESTION_UP: 'move-question-up',
    MOVE_QUESTION_DOWN: 'move-question-down',
    ADD_OPTION: 'add-option',
    DELETE_OPTION: 'delete-option',
    VIEW_STUDENT_ATTEMPT: 'view-student-attempt',
    VIEW_INSTRUCTIONS: 'view-instructions',
    ADD_FROM_BANK: 'add-from-bank',
    REQUEST_RETAKE: 'request-retake',
    REVIEW_QUIZ: 'review-quiz',
    SELECT_QUIZ_FROM_BANK: 'select-quiz-from-bank',
    DUPLICATE_QUIZ: 'duplicate-quiz',
    RETAKE_QUIZ: 'retake-quiz'
};

const QUIZ_STATUS = {
    UPCOMING: 'upcoming',
    ACTIVE: 'active',
    COMPLETED: 'completed',
    PAST_DUE: 'past-due',
    GRADED: 'graded',
    'NOT ATTEMPTED': 'not attempted',
    'IN_PROGRESS': 'in-progress'
};

const ROLES = {
    TEACHER: 'Teacher',
    ADMIN: 'Admin',
    STUDENT: 'Student'
};

const API_BASE_URL = '/api';

// State management with validation
const state = {
    currentUser: null,
    groups: [],
    studentQuizzes: [],
    activeTab: 'active',
    isLoading: true,
    currentView: 'list',
    detailedQuiz: null,
    selectedGroupId: null,
    activeQuizAttempt: null,
    currentQuestionIndex: 0,
    activeSubView: 'quizzes',
    questionBanks: [],
    quizTimer: null,
    quizBank: [],
    modalStack: [] // For handling layered modals
};

// DOM Elements with null checks
const elements = {
    get container() { return document.querySelector('.quizzes-container'); },
    get teacherControls() { return document.getElementById('teacher-admin-controls'); },
    get groupSelect() { return document.getElementById('group-select'); },
    get createBtn() { return document.getElementById('create-quiz-btn'); },
    get tabsNav() { return document.getElementById('tabs-nav'); },
    get listView() { return document.getElementById('quiz-list-view'); },
    get detailView() { return document.getElementById('quiz-detail-view'); },
    get modalBackdrop() { return document.getElementById('modal-backdrop'); },
    get globalLoading() { return document.getElementById('global-loading'); }
};

// Utility Functions with enhanced error handling
const utils = {

    renderMath(element) {
        if (window.MathJax && window.MathJax.typesetPromise) {
            window.MathJax.startup.promise = window.MathJax.startup.promise
                .then(() => window.MathJax.typesetPromise([element]))
                .catch((err) => console.error('MathJax typeset error:', err));
        }
    },

    // Calculate quiz status with improved logic
    calculateQuizStatus(quiz) {
        try {
            if (!quiz) return QUIZ_STATUS['NOT ATTEMPTED'];
            
            const now = new Date();
            let startTime, endTime;
            
            // Determine the source of dates based on quiz structure
            if (quiz.startTime && quiz.endTime) {
                startTime = new Date(quiz.startTime);
                endTime = new Date(quiz.endTime);
            } else if (quiz.templateId && quiz.templateId.startTime && quiz.templateId.endTime) {
                startTime = new Date(quiz.templateId.startTime);
                endTime = new Date(quiz.templateId.endTime);
            } else if (quiz.dueDate) {
                startTime = new Date(quiz.startTime || now);
                endTime = new Date(quiz.dueDate);
            } else {
                console.error('Quiz missing date information:', quiz);
                return QUIZ_STATUS['NOT ATTEMPTED'];
            }
            
            // Validate dates
            if (isNaN(startTime.getTime()) || isNaN(endTime.getTime())) {
                console.error('Invalid quiz dates:', quiz);
                return QUIZ_STATUS['NOT ATTEMPTED'];
            }
            
            // For students, check their specific status first
            if (state.currentUser.role === ROLES.STUDENT) {
                if (quiz.status && Object.values(QUIZ_STATUS).includes(quiz.status)) {
                    return quiz.status;
                }
                if (quiz.grade && quiz.grade.score !== undefined && quiz.grade.score !== null) {
                    return QUIZ_STATUS.GRADED;
                }
                if (quiz.submission && quiz.submission.submittedAt) {
                    return QUIZ_STATUS.COMPLETED;
                }
                if (quiz.currentAttempt && quiz.currentAttempt.status === 'in-progress') {
                    return QUIZ_STATUS.IN_PROGRESS;
                }
            }
            
            // Status based on time
            if (now < startTime) return QUIZ_STATUS.UPCOMING;
            if (now > endTime) {
                return state.currentUser.role === ROLES.STUDENT ? 
                    QUIZ_STATUS.PAST_DUE : QUIZ_STATUS.COMPLETED;
            }
            
            return QUIZ_STATUS.ACTIVE;
        } catch (error) {
            console.error('Error calculating quiz status:', error);
            return QUIZ_STATUS['NOT ATTEMPTED'];
        }
    },
    
    // Format datetime for input fields
    formatDateTimeLocal(date) {
        try {
            if (!(date instanceof Date)) date = new Date(date);
            if (isNaN(date.getTime())) return '';
            const pad = (num) => num.toString().padStart(2, '0');
            return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
        } catch (error) {
            console.error('Error formatting date:', error);
            return '';
        }
    },
    
    // Format date for display
    formatDate(dateStr) {
        try {
            if (!dateStr) return 'Invalid Date';
            const date = new Date(dateStr);
            if (isNaN(date.getTime())) return 'Invalid Date';
            return date.toLocaleString('en-US', {
                year: 'numeric',
                month: 'short',
                day: 'numeric',
                hour: '2-digit',
                minute: '2-digit'
            });
        } catch (error) {
            console.error('Error formatting date for display:', error);
            return 'Invalid Date';
        }
    },
    
    // Safe HTML escaping
    escapeHTML(str) {
        if (typeof str !== 'string') return '';
        const div = document.createElement('div');
        div.textContent = str;
        return div.innerHTML;
    },
    
    // Sanitize HTML with DOMPurify
    sanitizeHTML(str) {
        if (typeof str !== 'string') return '';
        try {
            return DOMPurify.sanitize(str);
        } catch (error) {
            console.error('Error sanitizing HTML:', error);
            return this.escapeHTML(str);
        }
    },
    
    // Validate quiz data with comprehensive checks
    validateQuizData(quizData) {
        const errors = [];

        // --- Top-Level Quiz Validation ---
        if (!quizData.title || quizData.title.trim() === '') {
            errors.push('Quiz title is required.');
        }
        if (!quizData.groupId) {
            errors.push('A group must be selected.');
        }
        if (!quizData.startTime || !quizData.endTime) {
            errors.push('Both a start and end time are required.');
        } else {
            const startDate = new Date(quizData.startTime);
            const endDate = new Date(quizData.endTime);
            if (isNaN(startDate.getTime()) || isNaN(endDate.getTime())) {
                errors.push('The start or end time is not a valid date.');
            } else if (endDate <= startDate) {
                errors.push('End time must be after start time.');
            }
        }

        // --- Detailed Question Validation ---
        if (!quizData.questions || quizData.questions.length === 0) {
            errors.push('A quiz must have at least one question.');
        } else {
            quizData.questions.forEach((question, index) => {
                if (!question.text || question.text.trim() === '') {
                    errors.push(`Question #${index + 1} text cannot be empty.`);
                }
                if (!question.options || question.options.length < 2) {
                    errors.push(`Question #${index + 1} must have at least two answer options.`);
                } else if (question.options.some(opt => !opt.text || !String(opt.text).trim())) {
                    errors.push(`Question #${index + 1} has an empty answer option. Fill it in or delete it.`);
                } else if (!question.options.some(opt => opt.isCorrect)) {
                    errors.push(`Question #${index + 1} must have one correct answer selected.`);
                }
                if (isNaN(parseInt(question.points)) || question.points < 0) {
                    errors.push(`Question #${index + 1} must have a valid, non-negative point value.`);
                }
            });
        }
        
        return errors;
    },
    
    // Format score display
    formatScore(score, total) {
        if (score === undefined || score === null || total === undefined || total === null) {
            return 'N/A';
        }
        const percentage = total > 0 ? Math.round((score / total) * 100) : 0;
        return `${score}/${total} (${percentage}%)`;
    },
    
    // Start timer with robust error handling
    startTimer(duration, onTick, onComplete) {
        try {
            let timeLeft = duration;
            onTick(timeLeft);
            
            return setInterval(() => {
                timeLeft--;
                onTick(timeLeft);
                if (timeLeft <= 0) {
                    clearInterval(state.quizTimer);
                    onComplete();
                }
            }, 1000);
        } catch (error) {
            console.error('Error starting timer:', error);
            return null;
        }
    },
    
    // Shuffle array (Fisher-Yates algorithm)
    shuffleArray(array) {
        try {
            const newArray = [...array];
            for (let i = newArray.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [newArray[i], newArray[j]] = [newArray[j], newArray[i]];
            }
            return newArray;
        } catch (error) {
            console.error('Error shuffling array:', error);
            return array;
        }
    },
    
    // Validate MongoDB ObjectId
    isValidObjectId(id) {
        return id && typeof id === 'string' && id.match(/^[0-9a-fA-F]{24}$/);
    },
    
    // Debounce function for performance
    debounce(func, wait) {
        let timeout;
        return function executedFunction(...args) {
            const later = () => {
                clearTimeout(timeout);
                func(...args);
            };
            clearTimeout(timeout);
            timeout = setTimeout(later, wait);
        };
    },
    
    // Generate a unique ID for temporary elements
    generateTempId() {
        return `temp_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    }
};

// API Service with enhanced error handling and retry logic
const apiService = {
    // Generic fetch with retry logic
    async fetch(endpoint, options = {}) {
        try {
            const token = localStorage.getItem('piRateToken');
            if (!token) {
                window.location.href = '/client/login/login.html';
                throw new Error('No authentication token found');
            }
            
            const headers = {
                ...options.headers,
                'Authorization': `Bearer ${token}`
            };

            if (options.body && !(options.body instanceof FormData)) {
                headers['Content-Type'] = 'application/json';
            }

            const response = await fetch(`${API_BASE_URL}${endpoint}`, {
                ...options,
                headers
            });

            if (response.status === 401) {
                localStorage.removeItem('piRateToken');
                window.location.href = '/client/login/login.html';
                throw new Error('Session expired. Please log in again.');
            }

            if (!response.ok) {
                const errorData = await response.json().catch(() => ({ message: `HTTP error ${response.status}` }));
                const error = new Error(errorData.message || 'An unknown error occurred');
                error.status = response.status;
                error.data = errorData;
                throw error;
            }

            return response.status === 204 ? null : response.json();
        } catch (error) {
            console.error(`API request to ${endpoint} failed:`, error);
            throw error; 
        }
    },
    
    // Fetch initial data with error handling
    async fetchInitialData() {
        try {
            const [userResult, groupsResult] = await Promise.allSettled([
                this.fetch('/users/profile'),
                this.fetch('/groups')
            ]);
            
            if (userResult.status === 'rejected') {
                throw new Error(`Failed to fetch user profile: ${userResult.reason.message}`);
            }
            
            const user = userResult.value; 

            const groupsResponse = groupsResult.status === 'fulfilled' ? groupsResult.value : { data: [] };
            const groups = groupsResponse.data || groupsResponse || [];

            return { user, groups };
        } catch (error) {
            console.error('Failed to fetch initial data:', error);
            if (error.message.includes('Session expired')) {
                return { user: null, groups: [] };
            }
            return { user: null, groups: [] };
        }
    },
    
    // Fetch student quizzes with status filtering
    async fetchStudentQuizzes(status) {
        try {
            let endpoint = '/quizzes/student';
            if (status && status !== 'all') {
                endpoint += `?status=${status}`;
            }
            const response = await this.fetch(endpoint);
            return response.data || response;
        } catch (error) {
            console.error('Failed to fetch student quizzes:', error);
            return [];
        }
    },
    
    // Fetch quizzes for a specific group (teacher view)
    async fetchQuizzesForGroup(groupId, status) {
        try {
            if (!utils.isValidObjectId(groupId)) {
                throw new Error('Invalid group ID');
            }
            
            let endpoint = `/quizzes/teacher/${groupId}`;
            if (status && status !== 'all') {
                endpoint += `?status=${status}`;
            }
            const response = await this.fetch(endpoint);
            return response.data || response;
        } catch (error) {
            console.error('Failed to fetch quizzes for group:', error);
            return [];
        }
    },
    
    // Fetch quiz by ID with validation
    async fetchQuizById(quizId, getRawResponse = false) {
        return this.fetch(`/quizzes/${quizId}`, {}, getRawResponse);
    },
    
    // Create a new quiz
    async createQuiz(quizData) {
        try {
            const validationErrors = utils.validateQuizData(quizData);
            if (validationErrors.length > 0) {
                throw new Error(validationErrors[0]);
            }
            
            // Calculate total points
            quizData.totalPoints = quizData.questions.reduce((sum, question) => {
                return sum + (parseInt(question.points) || 0);
            }, 0);
            
            const response = await this.fetch('/quizzes', {
                method: 'POST',
                body: JSON.stringify(quizData)
            });
            return response.data || response;
        } catch (error) {
            console.error('Failed to create quiz:', error);
            throw error;
        }
    },
    
    // Update an existing quiz
    async updateQuiz(quizId, quizData) {
        try {
            if (!utils.isValidObjectId(quizId)) {
                throw new Error('Invalid quiz ID format');
            }
            
            const validationErrors = utils.validateQuizData(quizData);
            if (validationErrors.length > 0) {
                throw new Error(validationErrors[0]);
            }
            
            // Calculate total points
            quizData.totalPoints = quizData.questions.reduce((sum, question) => {
                return sum + (parseInt(question.points) || 0);
            }, 0);
            
            const response = await this.fetch(`/quizzes/${quizId}`, {
                method: 'PUT',
                body: JSON.stringify(quizData)
            });
            return response.data || response;
        } catch (error) {
            console.error('Failed to update quiz:', error);
            throw error;
        }
    },
    
    // Delete a quiz
    async deleteQuiz(quizId) {
        try {
            if (!utils.isValidObjectId(quizId)) {
                throw new Error('Invalid quiz ID format');
            }
            
            const response = await this.fetch(`/quizzes/${quizId}`, { method: 'DELETE' });
            return response.data || response;
        } catch (error) {
            console.error('Failed to delete quiz:', error);
            throw error;
        }
    },

    // --- NEW LOGIC ---
    async duplicateQuiz(quizId, groupId) {
        try {
            const response = await this.fetch(`/quizzes/${quizId}/duplicate`, {
                method: 'POST',
                body: JSON.stringify({ groupId })
            });
            return response.data || response;
        } catch (error) {
            console.error('Failed to duplicate quiz:', error);
            throw error;
        }
    },

    async retakeQuiz(studentQuizId) {
        try {
            const response = await this.fetch(`/quizzes/${studentQuizId}/retake`, { method: 'POST' });
            return response.data || response;
        } catch (error) {
            console.error('Failed to request retake:', error);
            throw error;
        }
    },

    async autoSaveAnswers(attemptId, answers) {
        try {
            return await this.fetch(`/quizzes/attempt/${attemptId}/autosave`, {
                method: 'PUT',
                body: JSON.stringify({ answers })
            });
        } catch (error) {
            console.warn('Auto-save failed silently in background:', error);
        }
    },
    
    // Start a quiz attempt
    async startQuizAttempt(quizId, password = null) {
        try {
            if (!utils.isValidObjectId(quizId)) {
                throw new Error('Invalid quiz ID format');
            }
            
            const body = password ? { password } : {};
            const response = await this.fetch(`/quizzes/${quizId}/start`, {
                method: 'POST',
                body: JSON.stringify(body)
            });
            return response.data || response;
        } catch (error) {
            console.error('Failed to start quiz attempt:', error);
            throw error;
        }
    },
    
    // Submit an answer (Legacy)
    async submitAnswer(attemptId, questionId, selectedOptionIndex) {
        try {
            if (!utils.isValidObjectId(attemptId) || !utils.isValidObjectId(questionId)) {
                throw new Error('Invalid ID format');
            }
            
            const response = await this.fetch(`/quizzes/attempt/${attemptId}/answer`, {
                method: 'POST',
                body: JSON.stringify({
                    questionId,
                    selectedOptionIndex
                })
            });
            return response.data || response;
        } catch (error) {
            console.error('Failed to submit answer:', error);
            throw error;
        }
    },
    
    // Submit a quiz attempt
    async submitQuizAttempt(attemptId, answers) {
        try {
            if (!utils.isValidObjectId(attemptId)) {
                throw new Error('Invalid attempt ID format');
            }
            
            return this.fetch(`/quizzes/attempt/${attemptId}/submit`, {
                method: 'POST',
                body: JSON.stringify({ answers })
            });
        } catch (error) {
            console.error('Failed to submit quiz attempt:', error);
            throw error;
        }
    },
    
    // Fetch quiz results
    async fetchQuizResults(attemptId) {
        try {
            if (!utils.isValidObjectId(attemptId)) {
                throw new Error('Invalid attempt ID format');
            }
            
            const response = await this.fetch(`/quizzes/attempt/${attemptId}/results`);
            return response.data || response;
        } catch (error) {
            console.error('Failed to fetch quiz results:', error);
            throw error;
        }
    },
    
    // Fetch quiz analytics
    async fetchQuizAnalytics(quizId) {
        try {
            if (!utils.isValidObjectId(quizId)) {
                throw new Error('Invalid quiz ID format');
            }
            
            const response = await this.fetch(`/quizzes/${quizId}/analytics`);
            return response.data || response;
        } catch (error) {
            console.error('Failed to fetch quiz analytics:', error);
            throw error;
        }
    },
    
    // Upload question image
    async uploadQuestionImage(file) {
        try {
            if (!file || !(file instanceof File)) {
                throw new Error('Invalid file provided');
            }
            
            const formData = new FormData();
            formData.append('image', file);
            
            const response = await this.fetch('/quizzes/questions/image-upload', {
                method: 'POST',
                body: formData
            });
            return response.data || response;
        } catch (error) {
            console.error('Failed to upload question image:', error);
            throw error;
        }
    },
    
    // Fetch question banks
    async fetchQuestionBanks(groupId) {
        try {
            if (!utils.isValidObjectId(groupId)) {
                throw new Error('Invalid group ID format');
            }
            
            const response = await this.fetch(`/quizzes/question-banks/${groupId}`);
            return response.data || response;
        } catch (error) {
            console.error('Failed to fetch question banks:', error);
            throw error;
        }
    },
    
    // Request a retake
    async requestRetake(quizId, reason) {
        try {
            if (!utils.isValidObjectId(quizId)) {
                throw new Error('Invalid quiz ID format');
            }
            
            const response = await this.fetch('/assignments/requests', {
                method: 'POST',
                body: JSON.stringify({
                    requestableId: quizId,
                    requestableType: 'Quiz',
                    reason: reason
                })
            });
            return response.data || response;
        } catch (error) {
            console.error('Failed to request retake:', error);
            throw error;
        }
    },
    
    // Fetch quiz bank
    async fetchQuizBank() {
        try {
            const response = await this.fetch('/quizzes/bank');
            return response.data || response;
        } catch (error) {
            console.error('Failed to fetch quiz bank:', error);
            throw error;
        }
    },

    async fetchQuizTemplatesForGroup(groupId, status) {
        try {
            if (!utils.isValidObjectId(groupId)) throw new Error('Invalid group ID');
            const response = await this.fetch(`/quizzes/templates/${groupId}?status=${status}`);
            return response.data || [];
        } catch (error) {
            console.error('Failed to fetch quiz templates:', error);
            return [];
        }
    },

    async fetchRetakeRequests() {
        try {
            const response = await this.fetch('/assignments/requests?type=Quiz');
            return response.data || [];
        } catch (error) {
            console.error('Failed to fetch retake requests:', error);
            return [];
        }
    },
};

// UI Renderer with enhanced functionality
const uiRenderer = {
    // Initialize the UI based on user role
    init() {
        try {
            if (!state.currentUser) {
                console.error('Current user not set in state, cannot initialize UI.');
                return;
            }
            
            if (elements.container) {
                elements.container.classList.add(`role-${state.currentUser.role.toLowerCase()}`);
            }
            
            if ([ROLES.TEACHER, ROLES.ADMIN].includes(state.currentUser.role)) {
                this.renderTeacherAdminUI();
            }
            
            this.renderTabs();
            this.updateView();
        } catch (error) {
            console.error('Error initializing UI:', error);
        }
    },

    // Render teacher/admin specific UI
    renderTeacherAdminUI() {
        try {
            if (!elements.teacherControls) {
                return;
            }
            
            elements.teacherControls.style.display = 'flex';
            
            const relevantGroups = state.currentUser.role === ROLES.ADMIN 
                ? state.groups 
                : state.groups.filter(g => g.users?.some(u => u._id?.toString() === state.currentUser._id.toString()));

            if (elements.groupSelect) {
                elements.groupSelect.innerHTML = `<option value="">Choose a Group</option>` +
                    relevantGroups.map(g => `
                        <option value="${g._id}" ${g._id === state.selectedGroupId ? 'selected' : ''}>
                            ${utils.escapeHTML(g.name)}
                        </option>
                    `).join('');
            }
        } catch (error) {
            console.error('Error rendering teacher admin UI:', error);
        }
    },

    // Render student specific UI
    renderStudentUI() {
        try {
            this.renderTabs();
        } catch (error) {
            console.error('Error rendering student UI:', error);
        }
    },

    // Render navigation tabs
    renderTabs() {
        try {
            if (!state.currentUser || !elements.tabsNav) return;

            const isTeacher = [ROLES.TEACHER, ROLES.ADMIN].includes(state.currentUser.role);
            
            if (!elements.tabsNav.querySelector('[data-tab="in-progress"]')) {
                const inProgressBtn = document.createElement('button');
                inProgressBtn.className = 'tab-btn';
                inProgressBtn.dataset.action = 'change-tab';
                inProgressBtn.dataset.tab = 'in-progress';
                inProgressBtn.textContent = 'მიმდინარე (In Progress)';
                elements.tabsNav.appendChild(inProgressBtn);
            }

            // ADD THE ADMIN/TEACHER "ALL QUIZZES" TAB
            if (isTeacher && !elements.tabsNav.querySelector('[data-tab="all-quizzes"]')) {
                const allQuizzesBtn = document.createElement('button');
                allQuizzesBtn.className = 'tab-btn';
                allQuizzesBtn.dataset.action = 'change-tab';
                allQuizzesBtn.dataset.tab = 'all-quizzes';
                allQuizzesBtn.textContent = 'ყველა ქვიზი (Admin)';
                elements.tabsNav.appendChild(allQuizzesBtn);
            }

            const requestsTab = document.getElementById('requests-tab');
            if (requestsTab) {
                requestsTab.style.display = isTeacher ? 'inline-block' : 'none';
            }
            
            elements.tabsNav.querySelectorAll('.tab-btn').forEach(btn => {
                btn.classList.toggle('active', btn.dataset.tab === state.activeTab);
            });
        } catch (error) {
            console.error('Error rendering tabs:', error);
        }
    },

    renderQuizItem(quiz) {
        try {
            const isTeacher = [ROLES.TEACHER, ROLES.ADMIN].includes(state.currentUser.role);
            
            const title = quiz.templateTitle || (quiz.templateId && quiz.templateId.title) || 'Untitled Quiz';
            const id = quiz._id;
            const status = quiz.status || 'upcoming';
            const statusClass = status.toLowerCase().replace(/\s+/g, '-');
            
            // This logic correctly displays the score for completed/graded quizzes
            let statusDisplay = `<span class="quiz-item-status status-badge ${statusClass}">${status}</span>`;
            if ((status === 'completed' || status === 'graded') && quiz.grade && typeof quiz.grade.score === 'number') {
                const scoreText = `${quiz.grade.score}/${quiz.templatePoints}`;
                statusDisplay = `<span class="quiz-item-status score-badge completed">${scoreText}</span>`;
            }

            return `
                <div class="quiz-item" data-id="${id}" data-action="${QUIZ_ACTIONS.VIEW_DETAIL}" role="button" tabindex="0">
                    <i class="fas fa-file-alt quiz-item-icon"></i>
                    <div class="quiz-item-info">
                        <span class="quiz-item-title">${utils.escapeHTML(title)}</span>
                        <span class="quiz-item-meta">Due: ${utils.formatDate(quiz.dueDate)}</span>
                        ${isTeacher && quiz.studentId ? `<span class="quiz-item-meta">Student: ${utils.escapeHTML(quiz.studentId.firstName)} ${utils.escapeHTML(quiz.studentId.lastName)}</span>` : ''}
                        ${isTeacher && quiz.isTemplateView ? `<span class="quiz-item-meta">Group: ${utils.escapeHTML((quiz.templateId?.courseId || []).filter(Boolean).map(c => c.name || '').join(', ') || '—')}</span>` : ''}
                    </div>
                    ${statusDisplay}
                </div>
            `;
        } catch (error) {
            console.error('Error rendering quiz item:', error, quiz);
            return `<div class="quiz-item error"><p>Error loading quiz item.</p></div>`;
        }
    },

    renderRequestsList(requests) {
        const container = elements.listView;
        if (!container) return;

        if (requests.length === 0) {
            container.innerHTML = `<div class="empty-state"><p>No pending retake requests.</p></div>`;
            return;
        }

        container.innerHTML = requests.map(req => `
            <div class="request-item">
                <div class="request-info">
                    <strong>${utils.escapeHTML(req.studentId.firstName)} ${utils.escapeHTML(req.studentId.lastName)}</strong>
                    requested a retake for quiz:
                    <em>${utils.escapeHTML(req.requestableId.title)}</em>
                    <p class="request-reason">Reason: "${utils.escapeHTML(req.reason)}"</p>
                </div>
                <div class="request-actions">
                    <button class="btn btn-success" data-action="approve-request" data-request-id="${req._id}">Approve</button>
                    <button class="btn btn-danger" data-action="deny-request" data-request-id="${req._id}">Deny</button>
                </div>
            </div>
        `).join('');
    },

    // Update the current view based on state
    updateView() {
        try {
            if (!state.currentUser) return;
            
            this.renderTabs();
            
            // Show/hide list and detail views
            if (elements.listView) {
                elements.listView.style.display = state.currentView === 'list' ? 'block' : 'none';
            }
            
            if (elements.detailView) {
                elements.detailView.style.display = state.currentView === 'detail' ? 'block' : 'none';
            }
            
            // Render the appropriate view
            if (state.currentView === 'list') {
                this.renderListView();
            } else if (state.currentView === 'detail') {
                this.renderDetailView();
            }
        } catch (error) {
            console.error('Error updating view:', error);
        }
    },

    // Render the list view of quizzes
    renderListView() {
        const container = elements.listView;
        if (!container) return;

        if (state.isLoading) {
            container.innerHTML = `<div class="loading-spinner"></div>`;
            return;
        }

        if (!state.studentQuizzes || state.studentQuizzes.length === 0) {
            let message = 'No quizzes to display in this view.';
            if (state.currentUser.role !== ROLES.STUDENT && !state.selectedGroupId) {
                message = 'Please select a group to see its quizzes.';
            }
            container.innerHTML = `<div class="empty-state"><i class="fas fa-folder-open"></i><p>${message}</p></div>`;
            return;
        }

        container.innerHTML = state.studentQuizzes
            .map(item => this.renderQuizItem(item))
            .join('');
    },

    // Render the detailed view of a quiz
    // Render the detailed view of a quiz
    renderDetailView() {
        try {
            if (!state.detailedQuiz) {
                elements.detailView.innerHTML = `
                    <div class="error-message">
                        <p>Failed to load quiz details. Please go back and try again.</p>
                        <button class="btn btn-primary" data-action="back-to-list">
                            Back to List
                        </button>
                    </div>`;
                return;
            }
            
            const quiz = state.detailedQuiz;
            const status = quiz.status;
            
            // ✅ FIX: Check if they actually have a submission. 
            // If they just clicked "Retake", the submission is cleared, so we must show the Instructions View!
            const hasSubmission = quiz.submission && quiz.submission.submittedAt;
            const hasGrade = quiz.grade && typeof quiz.grade.score === 'number';
            
            if (status === 'completed' || status === 'graded' || (status === 'past-due' && (hasSubmission || hasGrade))) {
                this.renderUnifiedResultsView(quiz);
            } else {
                this.renderInstructionsView(quiz);
            }
        } catch (error) {
            console.error('Error rendering detail view:', error);
            elements.detailView.innerHTML = `<div class="error-message"><p>A critical error occurred while displaying quiz details.</p></div>`;
        }
    },

    // Render student-specific detail view
    async renderUnifiedResultsView(quiz) {
        const uniqueAnalyticsId = `analytics-${quiz.templateId._id}`;
        
        elements.detailView.innerHTML = `
            <div class="detail-panel results-dashboard">
                 <div class="detail-panel-header">
                    <button class="btn back-btn" data-action="${QUIZ_ACTIONS.BACK_TO_LIST}"><i class="fas fa-arrow-left"></i> Back</button>
                    <h2 class="quiz-title-detail">${utils.escapeHTML(quiz.templateTitle)}</h2>
                </div>
                <div class="results-grid">
                    <div class="stat-card">
                        <div class="stat-label">Student</div>
                        <div class="stat-value student-name">${utils.escapeHTML(quiz.studentId?.firstName)} ${utils.escapeHTML(quiz.studentId?.lastName)}</div>
                    </div>
                    <div class="stat-card">
                        <div class="stat-label">Student's Score</div>
                        <div class="stat-value score-value">${quiz.grade?.score ?? '0'} / ${quiz.templatePoints} (${(quiz.templatePoints > 0 && quiz.grade?.score != null) ? ((quiz.grade.score / quiz.templatePoints) * 100).toFixed(0) : 0}%)</div>
                    </div>
                    <div class="stat-card">
                        <div class="stat-label">Class Average</div>
                        <div class="stat-value class-average" id="${uniqueAnalyticsId}"><i class="fas fa-spinner fa-spin"></i></div>
                    </div>
                </div>
                <div class="results-actions">
                    ${(quiz.templateId?.allowRetakes && (quiz.studentId?._id || quiz.studentId) && String(quiz.studentId?._id || quiz.studentId) === String(state.currentUser._id)) ? `<button class="btn btn-warning" data-action="${QUIZ_ACTIONS.RETAKE_QUIZ}" data-quiz-id="${quiz._id}" style="margin-right:10px;"><i class="fas fa-redo"></i> Retake Quiz</button>` : ''}
                    ${quiz.lastAttemptId ? `<button class="btn btn-primary" data-action="${QUIZ_ACTIONS.REVIEW_QUIZ}" data-attempt-id="${quiz.lastAttemptId}">Review Answers</button>` : ''}
                </div>
            </div>
        `;
        
        // Class average comes from the endpoint that students are allowed to use.
        const analyticsElement = document.getElementById(uniqueAnalyticsId);
        try {
            const response = await apiService.fetch(`/quizzes/templates/${quiz.templateId._id}/analytics`);
            const analytics = response.data || response;
            if (analyticsElement) analyticsElement.textContent = `${analytics.classAveragePercentage ?? 0}%`;
        } catch (error) {
            if (analyticsElement) analyticsElement.textContent = '—';
        }
    },

    renderInstructionsView(quiz) {
        try {
            const quizTitle = utils.escapeHTML(quiz.templateTitle || quiz.title);
            const isStudent = state.currentUser.role === ROLES.STUDENT;
            const isTeacher = [ROLES.TEACHER, ROLES.ADMIN].includes(state.currentUser.role);
            
            const startTime = quiz.templateId?.startTime || quiz.startTime;
            const endTime = quiz.templateId?.endTime || quiz.dueDate || quiz.endTime;
            const timeLimit = quiz.templateId?.timeLimit || quiz.timeLimit || 'No time limit';
            const totalPoints = quiz.templatePoints || quiz.points || 0;
            const description = quiz.templateId?.description || quiz.description || 'No description provided';
            const isProtected = quiz.templateId?.isProtected || quiz.isProtected || false;
            
            const startBtnText = quiz.status === 'in-progress' ? 'ქვიზის გაგრძელება (Resume)' : 'ქვიზის დაწყება (Start)';
            const quizIdToUse = quiz.templateId?._id || quiz._id;

            const instructionsInGeorgian = `
                <h3 style="color: var(--warning-accent);">ყურადღება! მნიშვნელოვანი ინსტრუქციები</h3>
                <ul class="instructions-list">
                    ${isProtected ? `
                        <li><i class="fas fa-arrows-alt"></i> ქვიზის დაწყებისას, გვერდი გადავა სრულ ეკრანზე.</li>
                        <li><i class="fas fa-sign-out-alt"></i> სრული ეკრანიდან გასვლა ან სხვა ფანჯარაში გადასვლა გამოიწვევს ქვიზის ავტომატურ დასრულებას.</li>
                        <li><i class="fas fa-camera"></i> სქრინშოთის გადაღება და კოპირება აკრძალულია.</li>
                    ` : `
                        <li><i class="fas fa-info-circle"></i> ეს არის ღია ქვიზი. შეგიძლიათ გამოიყენოთ სხვა რესურსები, მაგრამ დაიცავით აკადემიური კეთილსინდისიერება.</li>
                    `}
                    <li><i class="fas fa-clock"></i> ქვიზი ავტომატურად დასრულდება დროის ამოწურვისას.</li>
                </ul>
            `;

            elements.detailView.innerHTML = `
                <div class="detail-panel">
                    <div class="detail-panel-header">
                        <button class="btn back-btn" data-action="${QUIZ_ACTIONS.BACK_TO_LIST}"><i class="fas fa-arrow-left"></i> Back</button>
                        <h2 class="quiz-title-detail">${quizTitle}</h2>
                        ${isTeacher ? `
                            <div class="teacher-actions" style="display: flex; gap: 10px; margin-left: auto; flex-wrap: wrap;">
                                <button class="btn btn-primary" data-action="preview-quiz" data-template-id="${quizIdToUse}">
                                    <i class="fas fa-eye"></i> Preview as Student
                                </button>
                                <button class="btn btn-secondary edit-quiz-btn" data-action="${QUIZ_ACTIONS.EDIT_QUIZ}" data-quiz-id="${quizIdToUse}">
                                    <i class="fas fa-edit"></i> Edit
                                </button>
                                <button class="btn btn-secondary duplicate-quiz-btn" data-action="${QUIZ_ACTIONS.DUPLICATE_QUIZ}" data-quiz-id="${quizIdToUse}">
                                    <i class="fas fa-copy"></i> Duplicate
                                </button>
                                <button class="btn btn-danger delete-quiz-btn" data-action="${QUIZ_ACTIONS.DELETE_QUIZ}" data-quiz-id="${quizIdToUse}">
                                    <i class="fas fa-trash"></i> Delete
                                </button>
                            </div>
                        ` : ''}
                    </div>
                    <div class="quiz-instructions-content" style="padding: 20px;">
                        ${isStudent ? `<p><strong>Student:</strong> ${utils.escapeHTML(quiz.studentId?.firstName)} ${utils.escapeHTML(quiz.studentId?.lastName)}</p>` : ''}
                        
                        <div class="quiz-info-card" style="background-color: var(--background-secondary); padding: 15px; border-radius: 8px; margin-bottom: 20px; border: 1px solid var(--border-color);">
                            <h3 style="margin-top: 0; border-bottom: 1px solid var(--border-color); padding-bottom: 10px;">Quiz Information</h3>
                            <p><strong>Status:</strong> <span class="status-badge ${quiz.status.toLowerCase()}">${quiz.status}</span></p>
                            <p><strong>Description:</strong> ${utils.sanitizeHTML(description)}</p>
                            <p><strong>Total Points:</strong> ${totalPoints}</p>
                            <p><strong>Time Limit:</strong> ${timeLimit} ${typeof timeLimit === 'number' ? 'minutes' : ''}</p>
                            <p><strong>Available From:</strong> ${utils.formatDate(startTime)}</p>
                            <p><strong>Due Date:</strong> ${utils.formatDate(endTime)}</p>
                            <p><strong>Security:</strong> ${isProtected ? '<span style="color:red">Protected (Anti-Cheat ON)</span>' : '<span style="color:green">Open (Anti-Cheat OFF)</span>'}</p>
                        </div>
                        
                        ${instructionsInGeorgian}
                        
                        ${isStudent && (quiz.status === 'active' || quiz.status === 'in-progress' || (quiz.status === 'past-due' && quiz.templateId?.allowRetakes)) ? `
                            <div class="agreement-section" style="margin-top: 20px;">
                                <label class="agreement-checkbox">
                                    <input type="checkbox" id="quiz-agreement">
                                    <span class="checkmark"></span>
                                    ვეთანხმები და მესმის ყველა პირობა
                                </label>
                            </div>
                            <div class="modal-footer" style="padding-top: 15px;">
                                <button class="btn btn-primary" id="start-quiz-btn-main" data-action="${QUIZ_ACTIONS.START_QUIZ}" disabled>${startBtnText}</button>
                            </div>
                        ` : ''}
                        
                        ${isTeacher && state.activeTab !== 'all-quizzes' ? `<div id="teacher-live-stats" style="margin-top: 20px;"></div>` : ''}
                    </div>
                </div>
            `;
            
            if (isStudent && (quiz.status === 'active' || quiz.status === 'in-progress' || (quiz.status === 'past-due' && quiz.templateId?.allowRetakes))) {
                const agreementCheckbox = elements.detailView.querySelector('#quiz-agreement');
                const startButton = elements.detailView.querySelector('#start-quiz-btn-main');
                if (agreementCheckbox && startButton) {
                    agreementCheckbox.addEventListener('change', (e) => {
                        startButton.disabled = !e.target.checked;
                    });
                }
            }

            if (isTeacher && state.activeTab !== 'all-quizzes') {
                this.loadTeacherLiveMonitoring(quizIdToUse);
            }
        } catch (error) {
            console.error('Error in renderInstructionsView:', error);
        }
    },

    async loadTeacherLiveMonitoring(templateId) {
        try {
            const teacherStatsContainer = document.getElementById('teacher-live-stats');
            if (!teacherStatsContainer) return;
            
            teacherStatsContainer.innerHTML = '<div class="loading-spinner"></div>';
            
            const analytics = await apiService.fetchQuizAnalytics(templateId);
            const studentQuizzes = analytics.studentQuizzes || []; 
            
            let html = `<h3 style="margin-bottom:15px; border-bottom:1px solid var(--border-color); padding-bottom:5px;">Student Live Statuses</h3>`;
            if(studentQuizzes.length === 0) {
                html += `<p>No students assigned to this quiz yet.</p>`;
            } else {
                html += `<div style="display:flex; flex-direction:column; gap:10px;">`;
                studentQuizzes.forEach(sq => {
                    const statusClass = sq.status === 'in-progress' ? 'active' : sq.status === 'completed' ? 'completed' : 'not-attempted';
                    const isLive = sq.status === 'in-progress';
                    html += `
                        <div style="display:flex; justify-content:space-between; align-items:center; background:var(--background-secondary); padding:10px; border-radius:5px; border:1px solid var(--border-color);">
                            <div>
                                <strong>${utils.escapeHTML(sq.studentId?.firstName)} ${utils.escapeHTML(sq.studentId?.lastName)}</strong>
                                <br><span style="font-size:0.85rem; color:var(--text-secondary);">Status: <span class="status-badge ${statusClass}">${sq.status}</span></span>
                            </div>
                            ${isLive ? `<span style="color:var(--primary-color); font-weight:bold;"><i class="fas fa-circle" style="animation: pulse 1.5s infinite;"></i> Live Now</span>` : ''}
                        </div>
                    `;
                });
                html += `</div>`;
            }
            teacherStatsContainer.innerHTML = html;
        } catch (err) {
            console.error('Failed to load live monitoring:', err);
        }
    },

    // Render quiz statistics section
    renderQuizStats(quiz) {
        return `
            <div class="quiz-stats-container">
                <div class="stat-card">
                    <div class="stat-value" id="total-students">0</div>
                    <div class="stat-label">Total Students</div>
                </div>
                <div class="stat-card">
                    <div class="stat-value" id="completed-attempts">0</div>
                    <div class="stat-label">Completed</div>
                </div>
                <div class="stat-card">
                    <div class="stat-value" id="average-score">0%</div>
                    <div class="stat-label">Average Score</div>
                </div>
            </div>
            <div class="student-attempts-container">
                <h3>Student Attempts</h3>
                <div class="student-list" id="student-attempts-list">
                    <div class="loading-spinner"></div>
                </div>
            </div>
        `;
    },

    // Load and display quiz analytics
    async loadQuizAnalytics(quizId) {
        try {
            if (!utils.isValidObjectId(quizId)) {
                console.error('Invalid quiz ID for analytics:', quizId);
                return;
            }
            
            const analytics = await apiService.fetchQuizAnalytics(quizId);
            if (!analytics) {
                console.error('No analytics data received');
                return;
            }
            
            // Update stats
            if (document.getElementById('total-students')) {
                document.getElementById('total-students').textContent = analytics.participation?.totalStudents || 0;
            }
            
            if (document.getElementById('completed-attempts')) {
                document.getElementById('completed-attempts').textContent = analytics.participation?.attemptedCount || 0;
            }
            
            if (document.getElementById('average-score')) {
                document.getElementById('average-score').textContent = `${(analytics.performance?.averageScore || 0).toFixed(1)}%`;
            }

            // Update student attempts list
            const studentList = document.getElementById('student-attempts-list');
            if (!studentList) return;
            
            if (analytics.attempts && analytics.attempts.length > 0) {
                studentList.innerHTML = analytics.attempts.map(attempt => `
                    <div class="student-attempt-item">
                        <div class="student-info">
                            <span class="student-name">
                                ${utils.escapeHTML(attempt.student?.firstName || '')} 
                                ${utils.escapeHTML(attempt.student?.lastName || '')}
                            </span>
                            <span class="student-email">${utils.escapeHTML(attempt.student?.email || '')}</span>
                        </div>
                        <div class="attempt-info">
                            <span class="attempt-status status-badge ${attempt.status}">${attempt.status}</span>
                            <span class="attempt-score">${attempt.score || 0}/${attempt.quiz?.totalPoints || 0}</span>
                        </div>
                        <div class="attempt-actions">
                            <button class="btn btn-secondary view-attempt-btn" 
                                    data-action="${QUIZ_ACTIONS.VIEW_STUDENT_ATTEMPT}" 
                                    data-attempt-id="${attempt._id}">
                                <i class="fas fa-eye"></i> View
                            </button>
                        </div>
                    </div>
                `).join('');
            } else {
                studentList.innerHTML = '<p>No attempts have been made on this quiz yet.</p>';
            }
        } catch (error) {
            console.error('Failed to load quiz analytics:', error);
            this.showNotification('Failed to load quiz analytics', 'error');
            
            const studentList = document.getElementById('student-attempts-list');
            if (studentList) {
                studentList.innerHTML = `
                    <div class="error-message">
                        <i class="fas fa-exclamation-triangle"></i>
                        <p>Failed to load analytics data.</p>
                    </div>
                `;
            }
        }
    },

   // ✨ PERFECT FULL-SCREEN, DARK & BLUE THEME QUIZ VIEW
    setupQuizTakingModal(modalElement) {
        try {
            const quiz = state.detailedQuiz;
            const attempt = state.activeQuizAttempt;
            const questions = quiz.templateId?.questions || [];
            
            if (questions.length === 0) {
                this.showNotification('Quiz data is incomplete.', 'error');
                this.closeModal();
                return;
            }

            // 1. Force the Modal to be absolutely FULL SCREEN with Deep Dark Blue/Black Background
            modalElement.style.cssText = `
                position: fixed !important;
                top: 0 !important;
                left: 0 !important;
                width: 100vw !important;
                height: 100vh !important;
                max-width: 100vw !important;
                max-height: 100vh !important;
                margin: 0 !important;
                border-radius: 0 !important;
                display: flex;
                flex-direction: column;
                background-color: #0b1121 !important; /* Deep Dark Space Blue/Black */
                color: #f8fafc !important; /* Crisp White Text globally */
                z-index: 99999 !important;
                overflow: hidden;
            `;

            // 2. Inject custom professional Dark & Blue styles
            const styleId = 'quiz-taking-styles';
            if (!document.getElementById(styleId)) {
                const styleEl = document.createElement('style');
                styleEl.id = styleId;
                styleEl.innerHTML = `
                    .quiz-content-wrapper {
                        max-width: 1000px;
                        width: 100%;
                        margin: 0 auto;
                        padding: 40px 15px 150px 15px;
                        display: flex;
                        flex-direction: column;
                        gap: 60px;
                    }
                    .option-taking {
                        padding: 18px 20px;
                        border: 2px solid #1e293b; /* Subtle dark slate border */
                        border-radius: 12px;
                        cursor: pointer;
                        display: flex;
                        align-items: center;
                        transition: all 0.2s ease;
                        background-color: #1e293b; /* Dark slate background for options */
                        color: #e2e8f0; /* Soft white text */
                        font-size: 1.1rem;
                    }
                    .option-taking:hover {
                        border-color: #3b82f6; /* Bright blue border on hover */
                        background-color: #25334a;
                        transform: translateY(-2px);
                    }
                    /* GLOWING BLUE FOR SELECTED ANSWER */
                    .option-taking.selected {
                        background-color: #1e3a8a !important; /* Deep Navy Blue */
                        color: #ffffff !important; /* Pure White Text */
                        border-color: #3b82f6 !important; /* Bright Blue Border */
                        box-shadow: 0 4px 15px rgba(59, 130, 246, 0.25); /* Blue Glow */
                        transform: translateY(-2px);
                    }
                    .option-taking.selected .option-letter {
                        background-color: #3b82f6 !important; /* Solid blue circle for letter */
                        color: #ffffff !important;
                    }
                    .option-letter {
                        font-weight: bold;
                        margin-right: 20px;
                        background: #334155; /* Dark grey-blue circle */
                        color: #cbd5e1;
                        min-width: 35px;
                        height: 35px;
                        display: flex;
                        align-items: center;
                        justify-content: center;
                        border-radius: 50%;
                        font-size: 1.1rem;
                        transition: all 0.2s ease;
                    }
                    /* PERFECT SOLID BLUE PROGRESS TRACKER */
                    #quiz-progress-tracker {
                        background-color: #2563eb !important; /* Professional Royal Blue */
                        color: #ffffff !important;
                        padding: 15px 25px;
                        display: flex;
                        justify-content: space-between;
                        align-items: center;
                        font-size: 1.2rem;
                        font-weight: bold;
                        box-shadow: 0 4px 12px rgba(0,0,0,0.3);
                        z-index: 100;
                    }
                    /* Mobile font sizing for tracker */
                    @media (max-width: 768px) {
                        #quiz-progress-tracker { font-size: 1rem; padding: 12px 15px; flex-direction: column; gap: 5px; text-align: center; }
                        .quiz-content-wrapper { gap: 40px; padding-top: 20px; }
                    }
                `;
                document.head.appendChild(styleEl);
            }

            // 3. Clear existing modal content and build the perfect layout
            modalElement.innerHTML = `
                <div id="quiz-progress-tracker">
                    <div style="flex:1;">
                        <span class="quiz-title-taking">${utils.escapeHTML(quiz.templateTitle)}</span>
                    </div>
                    <div id="quiz-timer-container" style="flex:1; text-align: center; font-size: 1.3rem;">
                        <i class="fas fa-clock"></i> <span id="quiz-countdown">00:00</span>
                    </div>
                    <div style="flex:1; text-align: right;">
                        შევსებული: <span id="answered-count">0</span> / <span id="total-questions-count">${questions.length}</span>
                    </div>
                </div>
                
                <div id="active-quiz-questions-container" style="flex: 1; overflow-y: auto; overflow-x: hidden; width: 100%;">
                    <div class="quiz-content-wrapper"></div>
                </div>
                
                <div class="quiz-submission-area" style="position: absolute; bottom: 0; left: 0; width: 100%; padding: 20px; background: #0b1121; border-top: 1px solid #1e293b; text-align: center; box-shadow: 0 -4px 20px rgba(0,0,0,0.5); z-index: 101;">
                    <button id="submit-entire-quiz-btn" class="btn btn-primary finish-quiz-btn" style="font-size: 1.25rem; padding: 15px 60px; border-radius: 30px; background-color: #2563eb; border: none; color: white; cursor: pointer; box-shadow: 0 4px 15px rgba(37, 99, 235, 0.4); font-weight: bold; transition: all 0.2s ease;">
                        <i class="fas fa-paper-plane"></i> ქვიზის დასრულება (Submit)
                    </button>
                </div>
            `;

            const wrapper = modalElement.querySelector('.quiz-content-wrapper');

            // 4. Render Questions
            questions.forEach((question, index) => {
                const questionBlock = document.createElement('div');
                questionBlock.className = 'quiz-question-block';
                // Dark mode border separator
                questionBlock.style.borderBottom = '1px solid #1e293b';
                questionBlock.style.paddingBottom = '30px';

                let imageHtml = '';
                if (question.imageUrl) {
                    imageHtml = `
                    <div class="question-image-container" style="display: flex; justify-content: center; margin: 25px 0;">
                        <img src="${question.imageUrl}" alt="Question" style="max-width: 100%; max-height: 400px; border-radius: 12px; box-shadow: 0 4px 10px rgba(0,0,0,0.4);">
                    </div>`;
                }

                let optionsHtml = '<div class="options-container-taking" style="display: flex; flex-direction: column; gap: 15px;">';
                (question.options || []).forEach((opt, optIndex) => {
                    const existingAnswer = attempt.answers?.find(a => a.question?.toString() === question._id.toString());
                    const isSelected = existingAnswer && existingAnswer.selectedOptionIndex === optIndex ? 'selected' : '';
                    
                    optionsHtml += `
                        <div class="option-taking ${isSelected}" data-question-id="${question._id}" data-option-index="${optIndex}">
                            <span class="option-letter">${String.fromCharCode(65 + optIndex)}</span>
                            <span class="option-text">${opt.text}</span>
                        </div>
                    `;
                });
                optionsHtml += '</div>';

                // Question Title and Points Badge
                questionBlock.innerHTML = `
                    <div class="question-header" style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 20px;">
                        <h3 style="margin: 0; font-size: 1.4rem; color: #60a5fa;">კითხვა ${index + 1}</h3>
                        <span class="question-points" style="font-weight: bold; background: #1e293b; color: #94a3b8; padding: 6px 15px; border-radius: 20px; font-size: 1rem; border: 1px solid #334155;">${question.points} ქულა</span>
                    </div>
                    <div class="question-text-taking" style="margin-bottom: 25px; font-size: 1.25rem; line-height: 1.6; color: #f8fafc;">${question.text}</div>
                    ${imageHtml}
                    ${optionsHtml}
                `;
                
                wrapper.appendChild(questionBlock);
            });

            // 5. Bind click events to options for styling and autosaving
            const allOptions = wrapper.querySelectorAll('.option-taking');
            allOptions.forEach(opt => {
                opt.addEventListener('click', (e) => {
                    const target = e.currentTarget;
                    const qId = target.dataset.questionId;
                    const optIdx = parseInt(target.dataset.optionIndex);
                    
                    const parentContainer = target.closest('.options-container-taking');
                    parentContainer.querySelectorAll('.option-taking').forEach(sibling => sibling.classList.remove('selected'));
                    target.classList.add('selected');
                    
                    // Live answered count update
                    let answeredCount = 0;
                    wrapper.querySelectorAll('.options-container-taking').forEach(cont => {
                        if (cont.querySelector('.selected')) answeredCount++;
                    });
                    const countEl = modalElement.querySelector('#answered-count');
                    if (countEl) countEl.textContent = answeredCount;

                    // Autosave silently
                    eventHandlers.handleSelectOptionFeed(qId, optIdx);
                });
            });

            // 6. Initial tracker update on open
            let initialCount = 0;
            wrapper.querySelectorAll('.options-container-taking').forEach(cont => {
                if (cont.querySelector('.selected')) initialCount++;
            });
            const startTrackerEl = modalElement.querySelector('#answered-count');
            if (startTrackerEl) startTrackerEl.textContent = initialCount;

            // Add slight hover effect to submit button via JS since it's inline
            const finishBtn = modalElement.querySelector('#submit-entire-quiz-btn');
            if (finishBtn) {
                finishBtn.addEventListener('mouseenter', () => finishBtn.style.backgroundColor = '#1d4ed8');
                finishBtn.addEventListener('mouseleave', () => finishBtn.style.backgroundColor = '#2563eb');
                
                finishBtn.addEventListener('click', () => {
                    if(confirm("დარწმუნებული ხართ რომ გსურთ ქვიზის დასრულება? (Are you sure you want to submit?)")) {
                        eventHandlers.handleFinishQuiz();
                    }
                });
            }

            utils.renderMath(wrapper);

        } catch (error) {
            console.error('Error setting up quiz taking modal:', error);
        }
    },
    // Open a modal dialog
    openModal(type, data = null, isLayered = false) {
        try {
            const templateId = `template-${type}-modal`;
            const template = document.getElementById(templateId);

            if (!template) {
                console.error(`Modal template with ID "${templateId}" not found.`);
                return;
            }

            if (!isLayered) {
                elements.modalBackdrop.innerHTML = '';
                state.modalStack = [];
            }

            const content = template.content.cloneNode(true);
            const modalElement = content.querySelector('.modal');
            
            if (!modalElement) {
                console.error('Modal element not found in template');
                return;
            }
            
            modalElement.id = `modal-${type}-${Date.now()}`;
            elements.modalBackdrop.appendChild(content);
            state.modalStack.push(modalElement.id);

            switch (type) {
                case 'create-edit-quiz':
                    this.setupQuizModal(modalElement, data);
                    break;
                case 'quiz-instructions':
                    this.setupInstructionsModal(modalElement);
                    break;
                case 'quiz-taking':
                    this.setupQuizTakingModal(modalElement);
                    break;
                case 'quiz-bank':
                    this.setupQuestionBankModal(modalElement);
                    break;
                case 'question-bank': 
                    this.setupQuestionBankModal(modalElement);
                    break;
                default:
                    console.warn(`Unknown modal type: ${type}`);
            }

            // "Close" buttons are handled by the global click handler (data-action="close-modal").
            // Adding a second listener here closed two modals at once.
            
            elements.modalBackdrop.style.display = 'flex';
        } catch (error) {
            console.error('Error opening modal:', error);
        }
    },

    // Close the current modal
    closeModal() {
        try {
            if (state.modalStack.length > 0) {
                const modalId = state.modalStack.pop();
                const modalElement = document.getElementById(modalId);
                
                if (modalElement) {
                    modalElement.remove();
                }
            }
            
            // Hide backdrop if no modals left
            if (state.modalStack.length === 0) {
                elements.modalBackdrop.style.display = 'none';
                elements.modalBackdrop.innerHTML = '';
            }
        } catch (error) {
            console.error('Error closing modal:', error);
        }
    },

    // Setup quiz creation/editing modal
    setupQuizModal(modalElement, data) {
        try {
            const groupSelect = modalElement.querySelector('#quiz-group');
            if (groupSelect) {
                const relevantGroups = state.currentUser.role === ROLES.ADMIN ?
                    state.groups :
                    state.groups.filter(g => 
                        g.users && g.users.some(u => 
                            u._id && u._id.toString() === state.currentUser._id.toString()
                        )
                    );
                
                groupSelect.innerHTML = relevantGroups.map(g => `
                        <option value="${g._id}"${g._id === state.selectedGroupId ? 'selected' : ''}>${utils.escapeHTML(g.name)}</option>
                    `).join('');
            }

            const now = new Date();
            const oneHourLater = new Date(now.getTime() + 60 * 60 * 1000);
            
            modalElement.querySelector('#quiz-start-time').value = utils.formatDateTimeLocal(now);
            modalElement.querySelector('#quiz-end-time').value = utils.formatDateTimeLocal(oneHourLater);
            
            // Determine if we are editing or creating/cloning
            const isEditing = data && data._id; 
            state.editingId = isEditing ? data._id : null;


            if (data) { 
                modalElement.querySelector('#modal-title').textContent = isEditing ? 'Edit Quiz' : 'Clone Quiz from Bank';
                modalElement.querySelector('#quiz-title').value = data.title || '';
                modalElement.querySelector('#quiz-description').value = data.description || '';
                modalElement.querySelector('#quiz-start-time').value = utils.formatDateTimeLocal(new Date(data.startTime || now));
                modalElement.querySelector('#quiz-end-time').value = utils.formatDateTimeLocal(new Date(data.endTime || oneHourLater));
                modalElement.querySelector('#quiz-time-limit').value = data.timeLimit || '';
                
                if (isEditing) { 
                    const firstCourse = Array.isArray(data.courseId) ? data.courseId[0] : data.courseId;
                    const groupId = data.group?._id || data.groupId || firstCourse?._id || firstCourse || '';
                    const groupSelectEl = modalElement.querySelector('#quiz-group');
                    // Make sure the quiz's current group is selectable even if it isn't in the list
                    if (groupId && groupSelectEl && !Array.from(groupSelectEl.options).some(o => o.value === String(groupId))) {
                        const opt = document.createElement('option');
                        opt.value = groupId;
                        opt.textContent = firstCourse?.name || 'Current group';
                        groupSelectEl.appendChild(opt);
                    }
                    groupSelectEl.value = groupId;
                } else if (state.selectedGroupId) {
                     modalElement.querySelector('#quiz-group').value = state.selectedGroupId;
                }
                
                // Safely prefill advanced settings if they exist
                if(modalElement.querySelector('#is-protected')) modalElement.querySelector('#is-protected').checked = data.isProtected || false;
                if(modalElement.querySelector('#allow-retakes')) modalElement.querySelector('#allow-retakes').checked = data.allowRetakes || false;
                if(modalElement.querySelector('#retake-policy')) modalElement.querySelector('#retake-policy').value = data.retakePolicy || 'highest';
                
                // Questions copied from another quiz become new questions
                if (isEditing) {
                    this.renderQuestions(data.questions, modalElement);
                } else {
                    modalElement.querySelector('#questions-container').innerHTML = '';
                    this.appendQuestions(data.questions || [], modalElement, false);
                    if (!modalElement.querySelector('.question-item')) this.addNewQuestion(modalElement);
                }
            } else {
                this.addNewQuestion(modalElement);
            }
            state.activeQuizForm = modalElement;

            modalElement.addEventListener('input', utils.debounce((e) => {
                if (e.target.matches('.question-text, .option-text, .question-solution')) {
                    this.updateLatexPreview(e.target);
                }
            }, 300));

            // "Add from bank" is handled by the global click handler (data-action).

            const form = modalElement.querySelector('form');
            if (form) {
                form.onsubmit = async (e) => {
                    e.preventDefault();
                    if (isEditing) {
                        await eventHandlers.handleUpdateQuiz(data._id, form);
                    } else {
                        await eventHandlers.handleCreateQuiz(form);
                    }
                };
            }
        } catch (error) {
            console.error('Error setting up quiz modal:', error);
        }
    },

    // Update LaTeX preview
    updateLatexPreview(inputElement) {
        try {
            const previewElement = inputElement.nextElementSibling;
            if (previewElement && previewElement.classList.contains('latex-preview')) {
                previewElement.innerHTML = inputElement.value;
                utils.renderMath(previewElement);
            }
        } catch (error) {
            console.error('Error updating LaTeX preview:', error);
        }
    },
    // Add a new question to the form
    addNewQuestion(modalElement) {
        try {
            const questionsContainer = modalElement.querySelector('#questions-container');
            const questionTemplate = document.getElementById('template-question-item');
            
            if (!questionTemplate || !questionsContainer) {
                console.error('Question item template or container not found');
                return;
            }

            // Clone question template
            const questionClone = questionTemplate.content.cloneNode(true);
            const questionItem = questionClone.querySelector('.question-item');

            // Set question number
            const questionNumber = questionsContainer.children.length + 1;
            questionItem.querySelector('.question-number').textContent = `Question #${questionNumber}`;
            
            // Setup image uploader
            const uploader = questionItem.querySelector('.question-image-uploader');
            const input = questionItem.querySelector('.question-image-input');
            const preview = questionItem.querySelector('.question-image-preview');
            const removeBtn = questionItem.querySelector('.remove-image-btn');
            
            if (uploader && input && preview && removeBtn) {
                uploader.addEventListener('click', () => input.click());
                uploader.addEventListener('dragover', (e) => {
                    e.preventDefault();
                    uploader.classList.add('drag-over');
                });
                uploader.addEventListener('dragleave', () => {
                    uploader.classList.remove('drag-over');
                });
                uploader.addEventListener('drop', (e) => {
                    e.preventDefault();
                    uploader.classList.remove('drag-over');
                    if (e.dataTransfer.files.length) {
                        input.files = e.dataTransfer.files;
                        this.handleImageUpload(input, preview);
                    }
                });
                
                input.addEventListener('change', () => this.handleImageUpload(input, preview));
                removeBtn.addEventListener('click', () => this.removeImage(input, preview));
            }
            
            // Add to container
            questionsContainer.appendChild(questionClone);
            
            // Add default options
            const optionsContainer = questionItem.querySelector('.options-container');
            if (optionsContainer) {
                for (let i = 0; i < 4; i++) {
                    this.addNewOption(optionsContainer);
                }
            }

            // Renumber questions
            this.renumberQuestions(questionsContainer);
        } catch (error) {
            console.error('Error adding new question:', error);
        }
    },
    
    // Handle image upload
    async handleImageUpload(input, preview) {
        try {
            const file = input.files[0];
            if (!file) return;
            
            // Validate file type
            if (!file.type.startsWith('image/')) {
                this.showNotification('Please select an image file', 'error');
                return;
            }
            
            // Validate file size (max 5MB)
            if (file.size > 5 * 1024 * 1024) {
                this.showNotification('Image must be less than 5MB', 'error');
                return;
            }
            
            const result = await apiService.uploadQuestionImage(file);
            if (preview && preview.querySelector('img')) {
                preview.querySelector('img').src = result.imageUrl;
                preview.style.display = 'block';
                this.showNotification('Image uploaded successfully');
            }
        } catch (error) {
            console.error('Failed to upload image:', error);
            this.showNotification('Failed to upload image', 'error');
        }
    },
    
    // Remove image
    removeImage(input, preview) {
        try {
            input.value = '';
            if (preview) {
                preview.style.display = 'none';
            }
        } catch (error) {
            console.error('Error removing image:', error);
        }
    },

    // Add a new option to a question
    addNewOption(optionsContainer) {
        try {
            const optionTemplate = document.getElementById('template-option-item');
            if (!optionTemplate || !optionsContainer) {
                console.error('Option item template or container not found');
                return;
            }
            
            const optionClone = optionTemplate.content.cloneNode(true);
            optionsContainer.appendChild(optionClone);
            this.reletterOptions(optionsContainer);
        } catch (error) {
            console.error('Error adding new option:', error);
        }
    },

    // Update option letters
    reletterOptions(container) {
        try {
            const questionItem = container.closest('.question-item');
            if (!questionItem) return;
            
            // Each question gets its own permanent radio-group name. Using the
            // question's position caused correct answers to be lost when
            // questions were reordered or deleted.
            if (!questionItem.dataset.radioGroup) {
                questionItem.dataset.radioGroup = utils.generateTempId();
            }
            const radioGroup = questionItem.dataset.radioGroup;
            const optionItems = container.querySelectorAll('.option-item');
            
            optionItems.forEach((item, index) => {
                const letter = item.querySelector('.option-letter');
                const radio = item.querySelector('.correct-option-radio');
                
                if (letter) letter.textContent = String.fromCharCode(65 + index);
                if (radio) radio.name = `correct-option-${radioGroup}`;
            });
        } catch (error) {
            console.error('Error relettering options:', error);
        }
    },

    // Render questions in the form (replaces whatever is there)
    renderQuestions(questions, modalElement) {
        try {
            const questionsContainer = modalElement.querySelector('#questions-container');
            if (!questionsContainer) return;

            questionsContainer.innerHTML = '';

            if (questions && questions.length > 0) {
                this.appendQuestions(questions, modalElement, true);
            } else {
                this.addNewQuestion(modalElement);
            }
        } catch (error) {
            console.error('Error rendering questions:', error);
        }
    },

    // Append questions to the form. keepIds=true when editing the quiz's own
    // questions; false when copying questions from another quiz (they become new).
    appendQuestions(questions, modalElement, keepIds = false) {
        const questionsContainer = modalElement.querySelector('#questions-container');
        if (!questionsContainer || !Array.isArray(questions)) return;

        questions.forEach(question => {
            if (!question || typeof question !== 'object') return;
            this.addNewQuestion(modalElement);
            const questionElement = questionsContainer.lastElementChild;
            if (!questionElement) return;

            if (keepIds && question._id) {
                questionElement.dataset.questionId = question._id;
            }
            questionElement.querySelector('.question-text').value = question.text || '';
            questionElement.querySelector('.question-points').value = (question.points ?? 1);
            questionElement.querySelector('.question-solution').value = question.solution || '';

            if (question.imageUrl) {
                const preview = questionElement.querySelector('.question-image-preview');
                const img = preview.querySelector('img');
                img.src = question.imageUrl;
                img.dataset.publicId = question.imagePublicId || '';
                preview.style.display = 'block';
            }

            const optionsContainer = questionElement.querySelector('.options-container');
            if (optionsContainer && Array.isArray(question.options) && question.options.length > 0) {
                optionsContainer.innerHTML = '';
                const optionTemplate = document.getElementById('template-option-item');
                question.options.forEach(option => {
                    const optionClone = optionTemplate.content.cloneNode(true);
                    optionClone.querySelector('.option-text').value = option.text || '';
                    if (option.isCorrect) {
                        optionClone.querySelector('.correct-option-radio').checked = true;
                    }
                    optionsContainer.appendChild(optionClone);
                });
                this.reletterOptions(optionsContainer);
            }
        });

        this.renumberQuestions(questionsContainer);
    },

    // Modal that lists saved quizzes so their questions can be reused
    async setupQuestionBankModal(modalElement) {
        const list = modalElement.querySelector('.quiz-bank-list');
        try {
            const bank = await apiService.fetchQuizBank();
            state.quizBank = Array.isArray(bank) ? bank : [];
            if (!list) return;

            if (state.quizBank.length === 0) {
                list.innerHTML = `<div class="empty-state"><p>No saved quizzes yet.</p></div>`;
                return;
            }

            list.innerHTML = state.quizBank.map(q => `
                <div class="quiz-item" style="display:flex; justify-content:space-between; align-items:center; gap:10px; padding:10px; border-bottom:1px solid var(--border-color);">
                    <div>
                        <strong>${utils.escapeHTML(q.title || 'Untitled')}</strong>
                        <div style="font-size:0.85em; opacity:0.8;">
                            ${(q.questions || []).length} questions · ${q.points || 0} points${Array.isArray(q.courseId) && q.courseId.length ? ' · ' + q.courseId.filter(Boolean).map(c => utils.escapeHTML(c.name || '')).join(', ') : ''}
                        </div>
                    </div>
                    <button type="button" class="btn btn-primary" data-action="${QUIZ_ACTIONS.SELECT_QUIZ_FROM_BANK}" data-quiz-id="${q._id}">
                        <i class="fas fa-plus"></i> Add questions
                    </button>
                </div>
            `).join('');
        } catch (error) {
            console.error('Failed to load quiz bank:', error);
            if (list) list.innerHTML = `<div class="error-message"><p>Failed to load saved quizzes.</p></div>`;
        }
    },

    // Renumber questions
    renumberQuestions(questionsContainer) {
        try {
            Array.from(questionsContainer.children).forEach((question, index) => {
                const numberElement = question.querySelector('.question-number');
                if (numberElement) numberElement.textContent = `Question #${index + 1}`;
                
                question.dataset.questionIndex = index;
                const optionsContainer = question.querySelector('.options-container');
                if (optionsContainer) this.reletterOptions(optionsContainer);
            });
        } catch (error) {
            console.error('Error renumbering questions:', error);
        }
    },

    // Render quiz results
    renderQuizResults(results) {
        try {
            const template = document.getElementById('template-quiz-results');
            if (!template) return;
            
            const clone = template.content.cloneNode(true);
            const quizTemplate = results.template;
            if (!quizTemplate) return;
            
            clone.querySelector('.quiz-title-results').textContent = quizTemplate.title;
            clone.querySelector('.score-value').textContent = results.score || 0;
            clone.querySelector('.score-total').textContent = `/ ${quizTemplate.points || 0}`;
            
            const percentage = quizTemplate.points > 0 ? ((results.score / quizTemplate.points) * 100).toFixed(0) : 0;
            clone.querySelector('.score-percentage').textContent = `${percentage}%`;
            clone.querySelector('.score-circle')?.style.setProperty('--percentage', `${percentage}%`);
            
            // Show "Retake" right after finishing, when the quiz allows it.
            // Teachers/Admins (preview mode) can always restart their preview.
            const retakeBtn = clone.querySelector('#retake-quiz-btn');
            if (retakeBtn) {
                const isStaff = [ROLES.TEACHER, ROLES.ADMIN].includes(state.currentUser?.role);
                const ownerId = String(results.student?._id || results.student || '');
                const isOwner = ownerId === String(state.currentUser?._id);
                if (isOwner && isStaff) {
                    retakeBtn.dataset.action = 'preview-quiz';
                    retakeBtn.dataset.templateId = quizTemplate._id;
                    retakeBtn.style.display = '';
                } else if (isOwner && quizTemplate.allowRetakes && results.studentQuiz) {
                    retakeBtn.dataset.quizId = results.studentQuiz._id || results.studentQuiz;
                    retakeBtn.style.display = '';
                }
            }

            const reviewContainer = clone.querySelector('.questions-review');
            if (reviewContainer && quizTemplate.questions) {
                quizTemplate.questions.forEach((question, index) => {
                    const reviewItemTemplate = document.getElementById('template-question-review');
                    if (!reviewItemTemplate) return;
                    
                    const reviewClone = reviewItemTemplate.content.cloneNode(true);
                    const studentAnswer = results.answers.find(ans => ans.question?.toString() === question._id.toString());

                    // Use innerHTML for all text that might contain LaTeX
                    reviewClone.querySelector('.question-number-review').textContent = `Question ${index + 1}`;
                    reviewClone.querySelector('.question-points-review').textContent = `${studentAnswer ? studentAnswer.pointsAwarded : 0} / ${question.points} Points`;
                    reviewClone.querySelector('.question-text-review').innerHTML = question.text;
                    reviewClone.querySelector('.solution-text').innerHTML = question.solution || 'No solution explanation was provided.';

                    if (question.imageUrl) {
                        const imageContainer = reviewClone.querySelector('.question-image-review');
                        imageContainer.style.display = 'block';
                        imageContainer.querySelector('img').src = question.imageUrl;
                    }

                    const optionsContainer = reviewClone.querySelector('.options-review');
                    if (optionsContainer && question.options) {
                        question.options.forEach((option, optIndex) => {
                            const optionElement = document.createElement('div');
                            let optionClass = 'option-review';
                            if (option.isCorrect) optionClass += ' correct';
                            if (studentAnswer && studentAnswer.selectedOptionIndex === optIndex) {
                                optionClass += ' selected';
                                if (!option.isCorrect) optionClass += ' incorrect';
                            }
                            optionElement.className = optionClass;
                            optionElement.innerHTML = `
                                <div class="option-letter">${String.fromCharCode(65 + optIndex)}</div>
                                <div class="option-text">${option.text}</div>
                            `;
                            optionsContainer.appendChild(optionElement);
                        });
                    }
                    reviewContainer.appendChild(reviewClone);
                });
            }

            elements.detailView.innerHTML = '';
            elements.detailView.appendChild(clone);
            
            utils.renderMath(elements.detailView);
            
        } catch (error) {
            console.error('Error rendering quiz results:', error);
        }
    },

    // Show notification
    showNotification(message, type = 'success') {
        try {
            const notification = document.createElement('div');
            notification.className = `notification ${type}`;
            notification.innerHTML = `
                <span class="notification-icon">
                    <i class="fas fa-${type === 'success' ? 'check-circle' : type === 'error' ? 'exclamation-circle' : 'info-circle'}"></i>
                </span>
                <span class="notification-message">${utils.escapeHTML(message)}</span>
                <button class="notification-close" onclick="this.parentElement.remove()">
                    <i class="fas fa-times"></i>
                </button>
            `;
            
            document.body.appendChild(notification);
            setTimeout(() => {
                if (notification.parentElement) {
                    notification.remove();
                }
            }, 5000);
        } catch (error) {
            console.error('Error showing notification:', error);
        }
    },

    // Prefill quiz form from template
    prefillQuizForm(quizData) {
        try {
            const modal = document.querySelector('#modal-create-edit-quiz');
            if (!modal) {
                this.showNotification('Could not find the quiz form to prefill.', 'error');
                return;
            }

            modal.querySelector('#quiz-title').value = (quizData.title || '') + ' (Copy)';
            modal.querySelector('#quiz-description').value = quizData.description || '';
            modal.querySelector('#quiz-time-limit').value = quizData.timeLimit || 60;
            
            if(modal.querySelector('#is-protected')) modal.querySelector('#is-protected').checked = quizData.isProtected || false;
            if(modal.querySelector('#allow-retakes')) modal.querySelector('#allow-retakes').checked = quizData.allowRetakes || false;
            if(modal.querySelector('#retake-policy')) modal.querySelector('#retake-policy').value = quizData.retakePolicy || 'highest';

            this.renderQuestions(quizData.questions, modal);
        } catch (error) {
            console.error('Error prefilling quiz form:', error);
        }
    }
};

// Event Handlers with robust error handling
const eventHandlers = {
    // Initialize event handlers
    init() {
        try {
            if (!state.currentUser) return;
            
            if ([ROLES.TEACHER, ROLES.ADMIN].includes(state.currentUser.role)) {
                if (elements.groupSelect) {
                    elements.groupSelect.addEventListener('change', this.handleGroupChange.bind(this));
                }
                if (elements.createBtn) {
                    elements.createBtn.addEventListener('click', () => {
                        uiRenderer.openModal('create-edit-quiz');
                    });
                }
            }
            
            if (elements.tabsNav) {
                elements.tabsNav.addEventListener('click', this.handleTabClick.bind(this));
            }
            
            document.body.addEventListener('click', this.handleGlobalClick.bind(this));
            document.addEventListener('keydown', this.handleKeyboardShortcuts.bind(this));
        } catch (error) {
            console.error('Error initializing event handlers:', error);
        }
    },

    async handleGroupChange(e) {
        try {
            const groupId = e.target.value;
            state.selectedGroupId = groupId;
            await this.loadQuizzes();
        } catch (error) {
            console.error('Error handling group change:', error);
        }
    },

    async handleTabClick(e) {
        try {
            const tabBtn = e.target.closest('.tab-btn');
            if (!tabBtn) return;
            
            const tab = tabBtn.dataset.tab;
            state.activeSubView = 'quizzes';
            state.activeTab = tab;
            state.currentView = 'list';
            await this.loadQuizzes();
        } catch (error) {
            console.error('Error handling tab click:', error);
        }
    },

    async handleViewDetail(quizId) {
        try {
            if (!quizId) {
                uiRenderer.showNotification('Cannot load quiz: The ID is missing.', 'error');
                return;
            }

            state.isLoading = true;
            uiRenderer.updateView();
            
            if (state.activeTab === 'all-quizzes') {
                // Fetch template details directly for Admin view
                const responseData = await apiService.fetch(`/quizzes/templates/detail/${quizId}`);
                const template = responseData.data;
                state.detailedQuiz = {
                    _id: template._id,
                    templateId: template,
                    templateTitle: template.title,
                    status: 'active',
                    templatePoints: template.points,
                    dueDate: template.endTime,
                    startTime: template.startTime,
                    isTemplateView: true
                };
            } else {
                const responseData = await apiService.fetchQuizById(quizId);
                state.detailedQuiz = responseData.data;
            }
            
            state.currentView = 'detail';
            state.isLoading = false;
            uiRenderer.updateView();
        } catch (error) {
            console.error('Failed to fetch quiz details:', error);
            uiRenderer.showNotification('Failed to load quiz details', 'error');
            state.isLoading = false;
            uiRenderer.updateView();
        }
    },

    async handleReviewQuiz(attemptId) {
        try {
            const results = await apiService.fetchQuizResults(attemptId);
            uiRenderer.renderQuizResults(results);
        } catch (error) {
            console.error('Failed to fetch quiz results:', error);
            uiRenderer.showNotification('Failed to load quiz results', 'error');
        }
    },

    handleBackToList() {
        try {
            state.currentView = 'list';
            state.detailedQuiz = null;
            state.activeQuizAttempt = null;
            state.currentQuestionIndex = 0;
            
            if (state.quizTimer) {
                clearInterval(state.quizTimer);
                state.quizTimer = null;
            }
            if (state.quizDeadlineTimer) {
                clearTimeout(state.quizDeadlineTimer);
                state.quizDeadlineTimer = null;
            }
            
            uiRenderer.updateView();
        } catch (error) {
            console.error('Error handling back to list:', error);
        }
    },

    async handleEditQuiz(quizId) {
        try {
            // Always load the quiz *template* (with its questions), never a single
            // student's copy. The Edit button passes the template ID.
            const templateId = state.detailedQuiz?.templateId?._id && state.detailedQuiz._id === quizId
                ? state.detailedQuiz.templateId._id
                : quizId;
            const response = await apiService.fetch(`/quizzes/templates/detail/${templateId}`);
            uiRenderer.openModal('create-edit-quiz', response.data);
        } catch (error) {
            console.error('Failed to fetch quiz for editing:', error);
            uiRenderer.showNotification('Failed to load quiz for editing', 'error');
        }
    },

    async handleDeleteQuiz(quizId) {
        try {
            const confirmed = confirm('Are you sure you want to delete this quiz? This action cannot be undone.');
            if (!confirmed) return;
            
            await apiService.deleteQuiz(quizId);
            uiRenderer.showNotification('Quiz deleted successfully');
            await this.loadQuizzes();
            this.handleBackToList();
        } catch (error) {
            console.error('Failed to delete quiz:', error);
            uiRenderer.showNotification('Failed to delete quiz', 'error');
        }
    },

    async handleDuplicateQuiz(templateId) {
        try {
            const templateCourse = state.detailedQuiz?.templateId?.courseId?.[0];
            const targetGroupId = state.selectedGroupId
                || state.detailedQuiz?.courseId?._id || (typeof state.detailedQuiz?.courseId === 'string' ? state.detailedQuiz.courseId : null)
                || templateCourse?._id || templateCourse
                || state.detailedQuiz?.groupId;
            
            if (!targetGroupId) {
                return uiRenderer.showNotification('Please select a target group from the dropdown first.', 'error');
            }
            const confirmed = confirm('Are you sure you want to duplicate this quiz for the selected group?');
            if (!confirmed) return;

            await apiService.duplicateQuiz(templateId, targetGroupId);
            uiRenderer.showNotification('Quiz duplicated successfully!');
            await this.loadQuizzes();
            this.handleBackToList();
        } catch (error) {
            uiRenderer.showNotification('Failed to duplicate quiz', 'error');
        }
    },

    async handleRetakeQuiz(studentQuizId) {
        try {
            const confirmed = confirm('Are you sure you want to clear your previous answers and restart this quiz?');
            if (!confirmed) return;

            await apiService.retakeQuiz(studentQuizId);
            uiRenderer.showNotification('Quiz reset. Ready to start again!');
            
            this.handleBackToList();
            setTimeout(() => {
                this.handleViewDetail(studentQuizId);
            }, 200);
        } catch (error) {
            uiRenderer.showNotification('Failed to restart quiz', 'error');
        }
    },

    async handleStartQuiz(quizId) {
        try {
            const isProtected = state.detailedQuiz?.templateId?.isProtected || state.detailedQuiz?.isProtected || false;
            if (isProtected) {
                const quizWrapper = document.getElementById('quiz-wrapper');
                if (quizWrapper.requestFullscreen) {
                    await quizWrapper.requestFullscreen();
                } else if (quizWrapper.webkitRequestFullscreen) {
                    await quizWrapper.webkitRequestFullscreen();
                }
            }
            await this.handleRealStartQuiz(quizId, null);
        } catch (error) {
            console.error('Failed to enter fullscreen or start quiz:', error);
            uiRenderer.showNotification('Could not start quiz. Please allow fullscreen mode.', 'error');
        }
    },

    async handleRealStartQuiz(quizId, password = null) {
        try {
            const attempt = await apiService.startQuizAttempt(quizId, password);
            state.activeQuizAttempt = attempt;
            state.currentQuestionIndex = 0;
            
            setTimeout(() => {
                uiRenderer.openModal('quiz-taking');
                
                const timeLimit = state.detailedQuiz?.templateId?.timeLimit;
                const deadline = state.detailedQuiz?.dueDate;
                
                if (timeLimit && Number(timeLimit) > 0) {
                    this.startQuizTimers(Number(timeLimit), deadline);
                } else {
                    const countdownElement = document.querySelector('#quiz-countdown');
                    if (countdownElement) {
                       countdownElement.parentElement.style.display = 'none';
                    }
                }
            }, 100);
        } catch (error) {
            uiRenderer.showNotification(error.data?.message || 'Failed to start quiz', 'error');
        }
    },

    startQuizTimers(durationInMinutes, deadlineDate) {
        if (state.quizTimer) clearInterval(state.quizTimer);
        if (state.quizDeadlineTimer) clearTimeout(state.quizDeadlineTimer);

        const countdownElement = document.querySelector('#quiz-countdown');

        if (!countdownElement) {
            console.error('CRITICAL: Could not find the #quiz-countdown element to display the timer.');
            return;
        }
        
        countdownElement.parentElement.style.display = 'flex';

        let timeLeftInSeconds = durationInMinutes * 60;

        // Deduct time if resuming
        const attemptStart = state.activeQuizAttempt?.startTime || state.activeQuizAttempt?.createdAt;
        if (attemptStart) {
            const elapsedSeconds = Math.floor((new Date() - new Date(attemptStart)) / 1000);
            if (elapsedSeconds > 0) {
                timeLeftInSeconds -= elapsedSeconds;
            }
            if (timeLeftInSeconds < 0) timeLeftInSeconds = 0;
        }

        const updateTimerDisplay = () => {
            if (timeLeftInSeconds < 0) timeLeftInSeconds = 0;
            const minutes = Math.floor(timeLeftInSeconds / 60);
            const seconds = timeLeftInSeconds % 60;
            countdownElement.textContent = `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
            
            if (timeLeftInSeconds <= 60) {
                countdownElement.parentElement.classList.add('critical');
            }
        };

        updateTimerDisplay();

        state.quizTimer = setInterval(() => {
            timeLeftInSeconds--;
            updateTimerDisplay();
            if (timeLeftInSeconds <= 0) {
                this.handleFinishQuiz();
            }
        }, 1000);

        const timeUntilDeadline = new Date(deadlineDate) - new Date();
        
        // FIX: Prevent 32-bit signed integer overflow in setTimeout (~24.8 days max)
        if (timeUntilDeadline > 0 && timeUntilDeadline <= 2147483647) {
            state.quizDeadlineTimer = setTimeout(() => {
                uiRenderer.showNotification("The quiz deadline has passed. Submitting automatically.", 'warning');
                this.handleFinishQuiz();
            }, timeUntilDeadline);
        } else if (timeUntilDeadline > 2147483647) {
            console.log("Deadline is far in the future, skipping deadline auto-submit timer.");
        }
        
        // Toggleable Security Check
        const isProtected = state.detailedQuiz?.templateId?.isProtected || state.detailedQuiz?.isProtected || false;
        
        if (isProtected) {
            this.beforeUnloadListener = (e) => { e.preventDefault(); e.returnValue = ''; };
            this.visibilityChangeListener = () => {
                if (document.hidden) {
                    uiRenderer.showNotification("You have left the page. The quiz will be submitted.", 'error');
                    this.handleFinishQuiz();
                }
            };
            this.fullscreenChangeListener = () => {
                if (!document.fullscreenElement) {
                    uiRenderer.showNotification("You have exited fullscreen. The quiz will be submitted.", 'error');
                    this.handleFinishQuiz();
                }
            };

            window.addEventListener('beforeunload', this.beforeUnloadListener);
            document.addEventListener('visibilitychange', this.visibilityChangeListener);
            document.addEventListener('fullscreenchange', this.fullscreenChangeListener);
        }
    },

    async handleSelectOptionFeed(questionId, optionIndex) {
        try {
            const attempt = state.activeQuizAttempt;
            const existingAnswerIndex = attempt.answers.findIndex(a => 
                a.question && a.question.toString() === questionId.toString()
            );
            
            if (existingAnswerIndex !== -1) {
                attempt.answers[existingAnswerIndex] = {
                    question: questionId,
                    selectedOptionIndex: optionIndex,
                    answeredAt: new Date()
                };
            } else {
                attempt.answers.push({
                    question: questionId,
                    selectedOptionIndex: optionIndex,
                    answeredAt: new Date()
                });
            }
            apiService.autoSaveAnswers(attempt._id, attempt.answers);
        } catch (error) {
            console.error('Auto-save failed:', error);
        }
    },

    // Handle select option (Legacy single-question logic removed, keeping method signature just in case)
    async handleSelectOption(optionIndex) {
        console.warn('handleSelectOption is deprecated. Use handleSelectOptionFeed.');
    },

    async handleNextQuestion() {
        console.warn('handleNextQuestion is deprecated in scrollable feed.');
    },

    async handlePrevQuestion() {
        console.warn('handlePrevQuestion is deprecated in scrollable feed.');
    },

    // PERFECT 0 POINTS FIX
    async handleFinishQuiz() {
        try {
            console.log('Finishing quiz...');
            
            window.removeEventListener('beforeunload', this.beforeUnloadListener);
            document.removeEventListener('visibilitychange', this.visibilityChangeListener);
            document.removeEventListener('fullscreenchange', this.fullscreenChangeListener);

            if (state.quizTimer) clearInterval(state.quizTimer);
            if (state.quizDeadlineTimer) clearTimeout(state.quizDeadlineTimer);
            state.quizTimer = null;
            state.quizDeadlineTimer = null;

            if (document.fullscreenElement) {
                document.exitFullscreen();
            }

            const finishBtn = document.querySelector('.finish-quiz-btn') || document.querySelector('#submit-entire-quiz-btn');
            if (finishBtn) {
                finishBtn.disabled = true;
                finishBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Submitting...';
            }
            
            const attempt = state.activeQuizAttempt;
            const finalAnswers = [];
            
            // Scan the entire DOM for all selected options
            document.querySelectorAll('.options-container-taking').forEach(cont => {
                const sel = cont.querySelector('.option-taking.selected');
                if (sel) {
                    finalAnswers.push({
                        questionId: sel.dataset.questionId,
                        selectedOptionIndex: parseInt(sel.dataset.optionIndex),
                        answeredAt: new Date()
                    });
                }
            });

            // Pass the explicitly scanned answers directly to the API
            const answersToSubmit = finalAnswers.length > 0 ? finalAnswers : attempt.answers;
            
            const submissionResult = await apiService.submitQuizAttempt(attempt._id, answersToSubmit);
            
            const attemptId = submissionResult.data?._id || attempt._id;
            const results = await apiService.fetchQuizResults(attemptId);
            
            uiRenderer.closeModal();
            state.currentView = 'detail';

            // Refresh the quiz we just finished, then the list, and only then draw the
            // results. (Previously the list refresh re-drew the old "Start" screen on
            // top of the results.)
            try {
                const studentQuizId = attempt.studentQuiz?._id || attempt.studentQuiz;
                if (studentQuizId) {
                    const fresh = await apiService.fetchQuizById(studentQuizId);
                    if (fresh && fresh.data) state.detailedQuiz = fresh.data;
                }
            } catch (refreshError) {
                console.warn('Could not refresh quiz after submit:', refreshError);
            }
            await this.loadQuizzes();
            uiRenderer.renderQuizResults(results);
        } catch (error) {
            console.error('Failed to finish quiz:', error);
            uiRenderer.showNotification(error.data?.message || 'Failed to submit quiz', 'error');
        }
    },

    handleAddQuestion(buttonElement) {
        try {
            const modal = buttonElement.closest('.modal');
            if (!modal) {
                console.error('Could not find the create quiz modal to add a question to.');
                uiRenderer.showNotification('Error: Could not find the quiz form.', 'error');
                return;
            }
            uiRenderer.addNewQuestion(modal);
        } catch (error) {
            console.error('Error handling add question:', error);
        }
    },

    handleDeleteQuestion(questionElement) {
        try {
            if (!questionElement) return;
            const questionsContainer = questionElement.parentElement;
            if (questionsContainer.children.length <= 1) {
                uiRenderer.showNotification('A quiz must have at least one question', 'error');
                return;
            }
            questionElement.remove();
            uiRenderer.renumberQuestions(questionsContainer);
        } catch (error) {
            console.error('Error handling delete question:', error);
        }
    },

    handleMoveQuestionUp(questionElement) {
        try {
            const questionsContainer = questionElement.parentElement;
            const prevElement = questionElement.previousElementSibling;
            if (prevElement) {
                questionsContainer.insertBefore(questionElement, prevElement);
                uiRenderer.renumberQuestions(questionsContainer);
            }
        } catch (error) {
            console.error('Error handling move question up:', error);
        }
    },

    handleMoveQuestionDown(questionElement) {
        try {
            const questionsContainer = questionElement.parentElement;
            const nextElement = questionElement.nextElementSibling;
            if (nextElement) {
                questionsContainer.insertBefore(nextElement, questionElement);
                uiRenderer.renumberQuestions(questionsContainer);
            }
        } catch (error) {
            console.error('Error handling move question down:', error);
        }
    },

    handleAddOption(optionsContainer) {
        try {
            uiRenderer.addNewOption(optionsContainer);
        } catch (error) {
            console.error('Error handling add option:', error);
        }
    },

    handleDeleteOption(optionElement) {
        try {
            const optionsContainer = optionElement.parentElement;
            if (optionsContainer.children.length <= 2) {
                uiRenderer.showNotification('A question must have at least two options', 'error');
                return;
            }
            optionElement.remove();
            uiRenderer.reletterOptions(optionsContainer);
        } catch (error) {
            console.error('Error handling delete option:', error);
        }
    },

    async handleViewStudentAttempt(attemptId) {
        try {
            const results = await apiService.fetchQuizResults(attemptId);
            
            const modal = document.createElement('div');
            modal.className = 'modal student-attempt-modal';
            modal.innerHTML = `
                <div class="modal-content">
                    <div class="modal-header">
                        <h3>Student Attempt Details</h3>
                        <button class="close-btn" data-action="${QUIZ_ACTIONS.CLOSE_MODAL}">
                            <i class="fas fa-times"></i>
                        </button>
                    </div>
                    <div class="modal-body">
                        <div class="student-info">
                            <h4>${utils.escapeHTML(results.student?.firstName || '')} ${utils.escapeHTML(results.student?.lastName || '')}</h4>
                            <p>${utils.escapeHTML(results.student?.email || '')}</p>
                        </div>
                        <div class="attempt-results">
                            <div class="score-display">
                                <span class="score">${results.score}</span>
                                <span class="total">/ ${results.quiz?.totalPoints || 0}</span>
                            </div>
                        </div>
                        <div class="question-review">
                            ${results.answers.map((answer, index) => {
                                const question = results.quiz.questions[index];
                                const isCorrect = answer.selectedOptionIndex === question.correctOptionIndex;
                                return `
                                    <div class="review-question ${isCorrect ? 'correct' : 'incorrect'}">
                                        <h5>Question ${index + 1}: ${utils.escapeHTML(question.text)}</h5>
                                        <div class="student-answer">
                                            Your answer: ${utils.escapeHTML(question.options[answer.selectedOptionIndex]?.text || 'No answer')}
                                            ${isCorrect ? 
                                                '<span class="result-icon correct"><i class="fas fa-check"></i></span>' : 
                                                '<span class="result-icon incorrect"><i class="fas fa-times"></i></span>'}
                                        </div>
                                        ${!isCorrect ? `
                                            <div class="correct-answer">
                                                Correct answer: ${utils.escapeHTML(question.options[question.correctOptionIndex]?.text)}
                                            </div>
                                        ` : ''}
                                    </div>
                                `;
                            }).join('')}
                        </div>
                    </div>
                </div>
            `;
            
            elements.modalBackdrop.innerHTML = '';
            elements.modalBackdrop.appendChild(modal);
            elements.modalBackdrop.style.display = 'flex';
            
        } catch (error) {
            console.error('Failed to fetch student attempt:', error);
            uiRenderer.showNotification('Failed to load student attempt details', 'error');
        }
    },

    async handleAddFromBank() {
        try {
            uiRenderer.openModal('question-bank', null, true);
        } catch (error) {
            console.error('Error handling add from bank:', error);
        }
    },

    async handleRequestRetake(quizId, reason) {
        try {
            if (!reason) {
                reason = prompt('Please provide a reason for requesting a retake:');
                if (!reason) return;
            }
            await apiService.requestRetake(quizId, reason);
            uiRenderer.showNotification('Retake request submitted successfully');
        } catch (error) {
            console.error('Failed to request retake:', error);
            uiRenderer.showNotification('Failed to submit retake request', 'error');
        }
    },

    extractQuestionsData(form) {
        try {
            const questions = [];
            const questionElements = form.querySelectorAll('.question-item');

            if (questionElements.length === 0) {
                console.error("Error: No '.question-item' elements were found inside the form.");
            }

            questionElements.forEach(questionElement => {
                const options = [];
                const optionElements = questionElement.querySelectorAll('.option-item');
                
                optionElements.forEach(optionElement => {
                    options.push({
                        text: optionElement.querySelector('.option-text').value,
                        isCorrect: optionElement.querySelector('.correct-option-radio').checked
                    });
                });
                
                const imagePreview = questionElement.querySelector('.question-image-preview');
                const img = imagePreview.querySelector('img');
                const imageUrl = imagePreview.style.display !== 'none' ? img.src : null;
                const imagePublicId = imagePreview.style.display !== 'none' ? img.dataset.publicId : null;
                
                questions.push({
                    // Existing questions keep their ID so edits update them in place
                    ...(questionElement.dataset.questionId ? { _id: questionElement.dataset.questionId } : {}),
                    text: questionElement.querySelector('.question-text').value,
                    options: options,
                    points: parseInt(questionElement.querySelector('.question-points').value) || 1,
                    solution: questionElement.querySelector('.question-solution').value || '',
                    imageUrl: imageUrl,
                    imagePublicId: imagePublicId
                });
            });
            
            return questions;
        } catch (error) {
            console.error('A critical error occurred in extractQuestionsData:', error);
            return [];
        }
    },

    async handleCreateQuiz(form) {
        try {
            const startTimeValue = form.querySelector('#quiz-start-time').value;
            const endTimeValue = form.querySelector('#quiz-end-time').value;
            
            const quizData = {
                title: form.querySelector('#quiz-title').value,
                description: form.querySelector('#quiz-description').value,
                groupId: form.querySelector('#quiz-group').value,
                startTime: new Date(startTimeValue).toISOString(),
                endTime: new Date(endTimeValue).toISOString(),
                timeLimit: parseInt(form.querySelector('#quiz-time-limit').value) || null,
                isProtected: form.querySelector('#is-protected') ? form.querySelector('#is-protected').checked : false,
                allowRetakes: form.querySelector('#allow-retakes') ? form.querySelector('#allow-retakes').checked : false,
                retakePolicy: form.querySelector('#retake-policy') ? form.querySelector('#retake-policy').value : 'highest',
                questions: this.extractQuestionsData(form)
            };

            const validationErrors = utils.validateQuizData(quizData);
            if (validationErrors.length > 0) {
                return uiRenderer.showNotification(validationErrors[0], 'error');
            }

            await apiService.createQuiz(quizData);
            uiRenderer.showNotification('Quiz created successfully');
            uiRenderer.closeModal();
            await this.loadQuizzes();
        } catch (error) {
            console.error('Failed to create quiz:', error);
            uiRenderer.showNotification(error.data?.message || 'Failed to create quiz', 'error');
        }
    },

    async handleUpdateQuiz(quizId, form) {
        try {
            const startTimeValue = form.querySelector('#quiz-start-time').value;
            const endTimeValue = form.querySelector('#quiz-end-time').value;
            
            const quizData = {
                title: form.querySelector('#quiz-title').value,
                description: form.querySelector('#quiz-description').value,
                groupId: form.querySelector('#quiz-group').value,
                startTime: new Date(startTimeValue).toISOString(),
                endTime: new Date(endTimeValue).toISOString(),
                timeLimit: parseInt(form.querySelector('#quiz-time-limit').value) || null,
                isProtected: form.querySelector('#is-protected') ? form.querySelector('#is-protected').checked : false,
                allowRetakes: form.querySelector('#allow-retakes') ? form.querySelector('#allow-retakes').checked : false,
                retakePolicy: form.querySelector('#retake-policy') ? form.querySelector('#retake-policy').value : 'highest',
                questions: this.extractQuestionsData(form)
            };

            const validationErrors = utils.validateQuizData(quizData);
            if (validationErrors.length > 0) {
                return uiRenderer.showNotification(validationErrors[0], 'error');
            }

            await apiService.updateQuiz(quizId, quizData);
            uiRenderer.showNotification('Quiz updated successfully');
            uiRenderer.closeModal();
            if (state.currentView === 'detail') this.handleBackToList();
            await this.loadQuizzes();
        } catch (error) {
            console.error('Failed to update quiz:', error);
            uiRenderer.showNotification(error.data?.message || 'Failed to update quiz', 'error');
        }
    },

    async loadQuizzes() {
        try {
            state.isLoading = true;
            uiRenderer.updateView();
            
            let quizzes = [];
            let statusToFetch = state.activeTab;

            if (state.activeTab === 'completed') {
                statusToFetch = 'completed,graded';
            }
            if (state.activeTab === 'in-progress') {
                statusToFetch = 'in-progress';
            }
            
            if ([ROLES.TEACHER, ROLES.ADMIN].includes(state.currentUser.role)) {
                if (state.activeTab === 'all-quizzes') {
                    // Admin/Teacher special tab to view all templates directly
                    const response = await apiService.fetch('/quizzes/bank');
                    quizzes = (response.data || response).map(q => ({
                         _id: q._id,
                         templateId: q,
                         templateTitle: q.title, 
                         status: 'active', // Show as active for template view
                         dueDate: q.endTime,
                         startTime: q.startTime,
                         isTemplateView: true
                    }));
                } else {
                    if (!state.selectedGroupId) {
                        state.studentQuizzes = [];
                        state.isLoading = false;
                        uiRenderer.updateView();
                        return;
                    }
                    quizzes = await apiService.fetchQuizzesForGroup(state.selectedGroupId, statusToFetch);
                }
            } else {
                quizzes = await apiService.fetchStudentQuizzes(statusToFetch);
            }
            
            state.studentQuizzes = Array.isArray(quizzes) ? quizzes : [];
            state.isLoading = false;
            uiRenderer.updateView();
            
        } catch (error) {
            console.error('Failed to fetch quizzes:', error);
            uiRenderer.showNotification('Failed to load quizzes', 'error');
            state.isLoading = false;
            uiRenderer.updateView();
        }
    },

    async handlePreviewQuiz(templateId) {
        try {
            // Generates a mock StudentQuiz session so the Teacher can take it
            const response = await apiService.fetch(`/quizzes/templates/${templateId}/preview`, { method: 'POST' });
            const mockStudentQuiz = response.data;
            // Load the preview copy with its questions so the quiz screen has everything it needs
            const full = await apiService.fetchQuizById(mockStudentQuiz._id);
            if (full && full.data) state.detailedQuiz = full.data;
            await this.handleRealStartQuiz(mockStudentQuiz._id, null);
        } catch (error) {
            console.error('Preview error:', error);
            uiRenderer.showNotification('Failed to start preview mode', 'error');
        }
    },
    handleGlobalClick(e) {
        try {
            const actionElement = e.target.closest('[data-action]');
            if (!actionElement) return;

            const { action, id, quizId, attemptId, requestId } = actionElement.dataset;

            switch (action) {
                case QUIZ_ACTIONS.VIEW_DETAIL:
                    this.handleViewDetail(id);
                    break;
                case QUIZ_ACTIONS.BACK_TO_LIST:
                    this.handleBackToList();
                    break;
                case QUIZ_ACTIONS.CLOSE_MODAL:
                    uiRenderer.closeModal();
                    break;
                case QUIZ_ACTIONS.EDIT_QUIZ:
                    this.handleEditQuiz(quizId || state.detailedQuiz._id);
                    break;
                case QUIZ_ACTIONS.DELETE_QUIZ:
                    this.handleDeleteQuiz(quizId);
                    break;
                case QUIZ_ACTIONS.DUPLICATE_QUIZ:
                    this.handleDuplicateQuiz(quizId || state.detailedQuiz.templateId?._id || state.detailedQuiz._id);
                    break;
                case QUIZ_ACTIONS.RETAKE_QUIZ:
                    this.handleRetakeQuiz(quizId || state.detailedQuiz._id);
                    break;
                case QUIZ_ACTIONS.START_QUIZ:
                    this.handleStartQuiz(state.detailedQuiz._id);
                    break;
                case QUIZ_ACTIONS.NEXT_QUESTION:
                    this.handleNextQuestion();
                    break;
                case QUIZ_ACTIONS.PREV_QUESTION:
                    this.handlePrevQuestion();
                    break;
                case QUIZ_ACTIONS.FINISH_QUIZ:
                    this.handleFinishQuiz();
                    break;
                case QUIZ_ACTIONS.ADD_QUESTION:
                    this.handleAddQuestion(actionElement);
                    break;
                case QUIZ_ACTIONS.DELETE_QUESTION:
                    this.handleDeleteQuestion(actionElement.closest('.question-item'));
                    break;
                case QUIZ_ACTIONS.MOVE_QUESTION_UP:
                    this.handleMoveQuestionUp(actionElement.closest('.question-item'));
                    break;
                case QUIZ_ACTIONS.MOVE_QUESTION_DOWN:
                    this.handleMoveQuestionDown(actionElement.closest('.question-item'));
                    break;
                case QUIZ_ACTIONS.ADD_OPTION:
                    this.handleAddOption(actionElement.closest('.options-container-wrapper').querySelector('.options-container'));
                    break;
                case QUIZ_ACTIONS.DELETE_OPTION:
                    this.handleDeleteOption(actionElement.closest('.option-item'));
                    break;
                case QUIZ_ACTIONS.REVIEW_QUIZ:
                    this.handleReviewQuiz(attemptId);
                    break;
                case QUIZ_ACTIONS.ADD_FROM_BANK:
                    this.handleAddFromQuizBank();
                    break;
                case QUIZ_ACTIONS.SELECT_QUIZ_FROM_BANK:
                    this.handleSelectQuizFromBank(quizId);
                    break;
                case QUIZ_ACTIONS.REQUEST_RETAKE:
                    this.handleRequestRetake(quizId);
                    break;
                    
                case QUIZ_ACTIONS.APPROVE_REQUEST:
                    if(typeof this.handleApproveRequest === 'function') this.handleApproveRequest(requestId);
                    break;
                case QUIZ_ACTIONS.DENY_REQUEST:
                    if(typeof this.handleDenyRequest === 'function') this.handleDenyRequest(requestId);
                    break;
                case 'preview-quiz':
                    this.handlePreviewQuiz(actionElement.dataset.templateId);
                    break;            }
        } catch (error) {
            console.error('Error handling global click:', error);
        }
    },
    
    handleKeyboardShortcuts(e) {
        try {
            if (e.key === 'Escape' && elements.modalBackdrop.style.display === 'flex') {
                uiRenderer.closeModal();
            }
            
            if (e.ctrlKey && e.key === 'Enter') {
                const activeModal = document.querySelector('.modal:last-child');
                if (activeModal) {
                    const submitButton = activeModal.querySelector('button[type="submit"]');
                    if (submitButton) {
                        submitButton.click();
                    }
                }
            }
        } catch (error) {
            console.error('Error handling keyboard shortcuts:', error);
        }
    },

    handleAddFromQuizBank() {
        try {
            uiRenderer.openModal('quiz-bank', null, true);
        } catch (error) {
            console.error('Error handling add from quiz bank:', error);
        }
    },

    // Copy all questions of a saved quiz into the quiz form that is open
    async handleSelectQuizFromBank(quizId) {
        try {
            const form = state.activeQuizForm && document.body.contains(state.activeQuizForm) ? state.activeQuizForm : null;
            if (!form) {
                uiRenderer.showNotification('Open the quiz form first.', 'error');
                return;
            }
            const response = await apiService.fetch(`/quizzes/templates/detail/${quizId}`);
            const source = response.data || response;
            const questions = (source.questions || []).filter(q => q && typeof q === 'object');
            if (questions.length === 0) {
                uiRenderer.showNotification('That quiz has no questions to copy.', 'error');
                return;
            }

            // If the form only has a single blank question, replace it.
            const items = form.querySelectorAll('.question-item');
            if (items.length === 1 && !items[0].querySelector('.question-text').value.trim() && !items[0].dataset.questionId) {
                items[0].remove();
            }

            uiRenderer.appendQuestions(questions, form, false);
            uiRenderer.closeModal(); // close the bank, keep the quiz form open
            utils.renderMath(form);
            uiRenderer.showNotification(`Added ${questions.length} question(s) from "${source.title}"`);
        } catch (error) {
            console.error('Error handling select quiz from bank:', error);
            uiRenderer.showNotification('Failed to add questions from the bank', 'error');
        }
    }
};

// Initialize the application
async function initQuizzes() {
    try {
        state.isLoading = true;
        
        const token = localStorage.getItem('piRateToken');
        if (!token) {
            window.location.href = '/client/login/login.html';
            return;
        }
        
        const { user, groups } = await apiService.fetchInitialData();
        
        if (user && user.role) {
            state.currentUser = user;
            state.groups = groups;
            
            uiRenderer.init();
            eventHandlers.init();
            
            if (state.currentUser.role === ROLES.STUDENT) {
                await eventHandlers.loadQuizzes();
            } else {
                state.isLoading = false;
                uiRenderer.updateView();
            }
        } else {
            console.error('CRITICAL: User object is null or missing a role after fetch.');
            uiRenderer.showNotification('Could not verify user role. Logging out.', 'error');
            setTimeout(() => {
                localStorage.removeItem('piRateToken');
                window.location.href = '/client/login/login.html';
            }, 2000);
            return;
        }
        
    } catch (error) {
        console.error('Failed to initialize quizzes:', error);
        uiRenderer.showNotification('A critical error occurred. Please try logging in again.', 'error');
        state.isLoading = false;
        uiRenderer.updateView();
    }
}

// Start the application when DOM is loaded
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initQuizzes);
} else {
    initQuizzes();
}
