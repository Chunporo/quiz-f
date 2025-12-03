// ========================================
// QuizMaster - Quiz Application Logic
// ========================================

// State Management
let state = {
    questions: [],
    currentQuiz: {
        questions: [],
        currentIndex: 0,
        answers: {},
        flagged: new Set(),
        startTime: null,
        timeLimit: 30,
        showFeedback: false,
        subject: 'PMG201c'
    },
    timer: null,
    timeRemaining: 0,
    stats: {
        quizzesTaken: 0,
        totalScore: 0,
        bestScore: 0,
        history: []
    }
};

const THEME_STORAGE_KEY = 'quizzy-theme';

function applyTheme(theme) {
    const normalizedTheme = theme === 'light' ? 'light' : 'dark';
    document.body.classList.toggle('light-theme', normalizedTheme === 'light');
    document.body.classList.toggle('dark-theme', normalizedTheme === 'dark');
}

function syncThemeToggles(theme) {
    const shouldCheck = theme === 'light';
    document.querySelectorAll('[data-theme-toggle]').forEach(toggle => {
        if (toggle) {
            toggle.checked = shouldCheck;
        }
    });
}

function initThemeToggle() {
    const savedTheme = localStorage.getItem(THEME_STORAGE_KEY) || 'dark';
    applyTheme(savedTheme);
    syncThemeToggles(savedTheme);

    document.querySelectorAll('[data-theme-toggle]').forEach(toggle => {
        toggle.addEventListener('change', (event) => {
            const newTheme = event.target.checked ? 'light' : 'dark';
            localStorage.setItem(THEME_STORAGE_KEY, newTheme);
            applyTheme(newTheme);
            syncThemeToggles(newTheme);
        });
    });
}

// Initialize App
document.addEventListener('DOMContentLoaded', async () => {
    initThemeToggle();
    await loadQuestions();
    loadStats();
    setupEventListeners();
    updateDashboard();
});

// Load Questions from CSV
async function loadQuestions() {
    try {
        const response = await fetch('quiz/PMG201c/question.csv');
        const csvText = await response.text();
        state.questions = parseCSV(csvText);
        document.getElementById('total-questions').textContent = state.questions.length;
        
        // Debug: Log sample questions to verify parsing
        console.log('=== Quiz Loaded ===');
        console.log('Total questions:', state.questions.length);
        
        // Show first 5 questions for verification
        for (let i = 0; i < Math.min(5, state.questions.length); i++) {
            const q = state.questions[i];
            console.log(`\n--- Q${q.number} ---`);
            console.log('Question:', q.question.substring(0, 80) + (q.question.length > 80 ? '...' : ''));
            console.log('Options:');
            q.options.forEach(o => {
                console.log(`  ${o.letter}. ${o.text.substring(0, 50)}${o.text.length > 50 ? '...' : ''}`);
            });
            console.log('Answer:', q.answer);
        }
        
        // Check for questions with missing options
        const badQuestions = state.questions.filter(q => q.options.length < 2);
        if (badQuestions.length > 0) {
            console.warn('\n⚠️ Questions with < 2 options:', badQuestions.length);
            badQuestions.slice(0, 5).forEach(q => {
                console.warn(`  Q${q.number}:`, q.question.substring(0, 60));
            });
        } else {
            console.log('\n✅ All questions have at least 2 options');
        }
    } catch (error) {
        console.error('Error loading questions:', error);
        state.questions = [];
    }
}

// Parse CSV to Question Objects
function parseCSV(csvText) {
    const lines = csvText.split('\n');
    const questions = [];
    let currentQuestion = null;
    let expectedNextNum = 1;
    
    for (let i = 1; i < lines.length; i++) {
        const line = lines[i].trim();
        if (!line) continue;
        
        // Check if this line starts with a number followed by comma (new question)
        const match = line.match(/^(\d+),(.+)/);
        
        if (match) {
            const questionNum = parseInt(match[1]);
            
            // Check if this is actually a new question
            // It's a new question if the number is close to what we expect
            const isNewQuestion = (questionNum >= expectedNextNum - 1 && questionNum <= expectedNextNum + 5) ||
                                   (currentQuestion === null);
            
            if (isNewQuestion && questionNum >= 1 && questionNum <= 500) {
                // Save previous question if exists
                if (currentQuestion) {
                    questions.push(currentQuestion);
                }
                
                const rest = match[2];
                
                // Parse the question line
                const parsed = parseQuestionLine(rest, questionNum);
                currentQuestion = parsed;
                expectedNextNum = questionNum + 1;
            } else if (currentQuestion) {
                // This is part of the previous question
                currentQuestion.fullText += ' ' + line;
            }
        } else if (currentQuestion) {
            // This is a continuation of the previous question
            currentQuestion.fullText += ' ' + line;
        }
    }
    
    // Add the last question
    if (currentQuestion) {
        questions.push(currentQuestion);
    }
    
    // Process all questions to extract options
    return questions.map(q => processQuestion(q)).filter(q => q.options.length >= 2);
}

function parseQuestionLine(line, questionNum) {
    // The CSV format is: Question,Answer,Note
    // But questions can contain commas, so we need to be smart about parsing
    
    let answer = '';
    let note = '';
    let questionPart = line;
    
    // Find the answer by looking for a standalone letter (A-F) or letter combination
    // near the end of the line, separated by comma
    
    // Split by comma and look backwards for the answer
    const parts = line.split(',');
    
    // Strategy: The answer is typically a 1-4 letter string (like "A", "B", "AB", "CD")
    // located at one of the last few comma-separated positions
    
    for (let i = parts.length - 1; i >= Math.max(0, parts.length - 4); i--) {
        const part = parts[i].trim();
        
        // Check if this looks like an answer (1-4 uppercase letters only)
        // Must be short and contain only letters A-F
        const cleanPart = part.replace(/\s/g, '').toUpperCase();
        
        if (cleanPart.length >= 1 && cleanPart.length <= 4 && /^[A-F]+$/.test(cleanPart)) {
            // Verify it's not part of a sentence (should be isolated)
            if (part.length <= 6) { // Allow some whitespace
                answer = cleanPart;
                questionPart = parts.slice(0, i).join(',');
                note = parts.slice(i + 1).join(',');
                break;
            }
        }
    }
    
    // Clean up the question part - remove any stray answer letters at the beginning
    // Some questions have format like "B Your Schedule..." where B is garbage
    questionPart = questionPart.replace(/^[A-F]\s+(?=[A-Z])/i, '');
    
    // Also remove trailing answer indicators that might be part of the question
    // Like "... blah blah A" at the end
    questionPart = questionPart.replace(/\s+[A-F]$/i, '');
    
    return {
        number: questionNum,
        fullText: questionPart.trim(),
        answer: answer,
        note: note,
        options: []
    };
}

function processQuestion(q) {
    let text = q.fullText;
    
    // Clean up the text - normalize whitespace
    text = text.replace(/\s+/g, ' ').trim();
    
    // Simple approach:
    // 1. Everything before " A. " or " A) " is the question
    // 2. Between " A. " and " B. " is option A
    // 3. Between " B. " and " C. " is option B
    // ... and so on
    
    const extractedOptions = [];
    let questionText = text;
    
    // Find the position of "A. " (with space before and after)
    // Try multiple patterns
    const aPatterns = [
        / A\. /g,    // " A. "
        / A\) /g,    // " A) "
        / a\. /g,    // " a. "
        / a\) /g,    // " a) "
    ];
    
    let aIndex = -1;
    let aMatchLength = 4; // Length of " A. "
    
    for (const pattern of aPatterns) {
        const match = pattern.exec(text);
        if (match && (aIndex === -1 || match.index < aIndex)) {
            aIndex = match.index;
            aMatchLength = match[0].length;
        }
    }
    
    if (aIndex > 0) {
        // Question is everything before " A. "
        questionText = text.substring(0, aIndex).trim();
        
        // Options text is everything from "A. " onwards
        let optionsText = text.substring(aIndex + 1); // Skip the leading space
        
        // Now split by option markers: " B. ", " C. ", " D. ", " E. ", " F. "
        // We'll use a regex to find all option positions
        
        const optionPattern = / ([A-Fa-f])[.)] /g;
        const positions = [];
        
        // Add position 0 for option A (we already stripped the leading space)
        positions.push({ letter: 'A', start: 0 });
        
        let match;
        while ((match = optionPattern.exec(optionsText)) !== null) {
            positions.push({
                letter: match[1].toUpperCase(),
                start: match.index,
                markerLength: match[0].length
            });
        }
        
        // Sort by position
        positions.sort((a, b) => a.start - b.start);
        
        // Extract option texts
        for (let i = 0; i < positions.length; i++) {
            const current = positions[i];
            const next = positions[i + 1];
            
            // Start after "A. " (position + marker like "A. " which is 3 chars)
            let startPos;
            if (i === 0) {
                // First option (A), skip "A. " which is 3 characters
                startPos = 3;
            } else {
                // Other options, skip " B. " which is 4 characters
                startPos = current.start + current.markerLength;
            }
            
            const endPos = next ? next.start : optionsText.length;
            
            let optText = optionsText.substring(startPos, endPos).trim();
            
            if (optText.length > 0) {
                extractedOptions.push({
                    letter: current.letter,
                    text: optText
                });
            }
        }
    }
    
    // Fallback for True/False questions
    if (extractedOptions.length < 2) {
        const tfMatch = text.match(/(.+?)\s*A[.)]\s*(True|False)\s*B[.)]\s*(True|False)/i);
        if (tfMatch) {
            questionText = tfMatch[1].trim();
            extractedOptions.length = 0;
            extractedOptions.push({ letter: 'A', text: tfMatch[2] });
            extractedOptions.push({ letter: 'B', text: tfMatch[3] });
        }
    }
    
    // Another fallback: try splitting by pattern
    if (extractedOptions.length < 2) {
        // Split by " A. " " B. " etc
        const parts = text.split(/ ([A-Fa-f])[.)] /);
        if (parts.length >= 4) {
            questionText = parts[0].trim();
            extractedOptions.length = 0;
            for (let i = 1; i < parts.length - 1; i += 2) {
                const letter = parts[i].toUpperCase();
                const optText = parts[i + 1] ? parts[i + 1].trim() : '';
                if (optText) {
                    extractedOptions.push({ letter, text: optText });
                }
            }
        }
    }
    
    // Sort options by letter
    extractedOptions.sort((a, b) => a.letter.localeCompare(b.letter));
    
    // Final cleanup of question text - remove trailing stray letters
    questionText = questionText.replace(/\s+[A-F]$/i, '').trim();
    questionText = questionText.replace(/\s+/g, ' ').trim();
    
    return {
        number: q.number,
        question: questionText || text,
        options: extractedOptions,
        answer: q.answer,
        note: q.note
    };
}

// Event Listeners
function setupEventListeners() {
    // Navigation
    document.querySelectorAll('.nav-item').forEach(item => {
        item.addEventListener('click', (e) => {
            e.preventDefault();
            const page = item.dataset.page;
            showPage(page);
        });
    });
    
    // Range sliders
    const questionCount = document.getElementById('question-count');
    const timeLimit = document.getElementById('time-limit');
    
    questionCount.addEventListener('input', () => {
        document.getElementById('question-count-value').textContent = questionCount.value;
    });
    
    timeLimit.addEventListener('input', () => {
        document.getElementById('time-limit-value').textContent = timeLimit.value;
    });
    
    // Filter buttons
    document.querySelectorAll('.filter-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            filterReviewItems(btn.dataset.filter);
        });
    });
}

// Page Navigation
function showPage(pageId) {
    // Update active nav
    document.querySelectorAll('.nav-item').forEach(item => {
        item.classList.toggle('active', item.dataset.page === pageId);
    });
    
    // Show page
    document.querySelectorAll('.page').forEach(page => {
        page.classList.remove('active');
    });
    document.getElementById(`${pageId}-page`).classList.add('active');
}

// Dashboard
function updateDashboard() {
    document.getElementById('quizzes-taken').textContent = state.stats.quizzesTaken;
    document.getElementById('avg-score').textContent = 
        state.stats.quizzesTaken > 0 
            ? Math.round(state.stats.totalScore / state.stats.quizzesTaken) + '%' 
            : '0%';
    document.getElementById('best-score').textContent = state.stats.bestScore + '%';
}

// Quick Quiz Start
function startQuickQuiz(numQuestions) {
    document.getElementById('question-count').value = numQuestions;
    document.getElementById('question-count-value').textContent = numQuestions;
    document.getElementById('time-limit').value = numQuestions;
    document.getElementById('time-limit-value').textContent = numQuestions;
    startQuiz();
}

// Start Quiz
function startQuiz() {
    const numQuestions = parseInt(document.getElementById('question-count').value);
    const timeLimit = parseInt(document.getElementById('time-limit').value);
    const shuffle = document.getElementById('shuffle-questions').checked;
    const showFeedback = document.getElementById('show-feedback').checked;
    const subject = document.getElementById('subject-select').value;
    
    // Prepare questions
    let questions = [...state.questions];
    if (shuffle) {
        questions = shuffleArray(questions);
    }
    questions = questions.slice(0, Math.min(numQuestions, questions.length));
    
    // Initialize quiz state
    state.currentQuiz = {
        questions: questions,
        currentIndex: 0,
        answers: {},
        flagged: new Set(),
        startTime: Date.now(),
        timeLimit: timeLimit,
        showFeedback: showFeedback,
        subject: subject
    };
    
    state.timeRemaining = timeLimit * 60;
    
    // Setup UI
    setupQuizUI();
    startTimer();
    showPage('active-quiz');
    loadQuestion(0);
}

// Setup Quiz UI
function setupQuizUI() {
    const numQuestions = state.currentQuiz.questions.length;
    const grid = document.getElementById('question-grid');
    grid.innerHTML = '';
    
    for (let i = 0; i < numQuestions; i++) {
        const btn = document.createElement('button');
        btn.className = 'q-btn';
        btn.textContent = i + 1;
        btn.onclick = () => loadQuestion(i);
        grid.appendChild(btn);
    }
    
    document.getElementById('test-name').textContent = state.currentQuiz.subject;
    updateProgress();
}

// Load Question
function loadQuestion(index) {
    const quiz = state.currentQuiz;
    quiz.currentIndex = index;
    const question = quiz.questions[index];
    
    // Update question number
    document.getElementById('current-q-num').textContent = index + 1;
    
    // Update question text
    document.getElementById('question-text').textContent = question.question;
    
    // Generate options
    const container = document.getElementById('options-container');
    container.innerHTML = '';
    
    question.options.forEach(option => {
        const div = document.createElement('div');
        div.className = 'option';
        if (quiz.answers[index] === option.letter) {
            div.classList.add('selected');
        }
        div.onclick = () => selectOption(option.letter);
        
        div.innerHTML = `
            <div class="option-marker">${option.letter}</div>
            <div class="option-text">${option.text}</div>
        `;
        
        container.appendChild(div);
    });
    
    // Update navigation buttons
    document.getElementById('prev-btn').disabled = index === 0;
    document.getElementById('next-btn').textContent = 
        index === quiz.questions.length - 1 ? 'Finish' : 'Next';
    
    // Update flag button
    const flagBtn = document.getElementById('flag-btn');
    if (quiz.flagged.has(index)) {
        flagBtn.classList.add('flagged');
        flagBtn.innerHTML = '<i class="fas fa-flag"></i> Flagged';
    } else {
        flagBtn.classList.remove('flagged');
        flagBtn.innerHTML = '<i class="far fa-flag"></i> Flag for Review';
    }
    
    // Update question grid
    updateQuestionGrid();
}

// Select Option
function selectOption(letter) {
    const quiz = state.currentQuiz;
    quiz.answers[quiz.currentIndex] = letter;
    
    // Update UI
    document.querySelectorAll('.option').forEach(opt => {
        opt.classList.remove('selected');
        if (opt.querySelector('.option-marker').textContent === letter) {
            opt.classList.add('selected');
        }
    });
    
    // Show feedback if enabled
    if (quiz.showFeedback) {
        showFeedback();
    }
    
    updateQuestionGrid();
    updateProgress();
}

// Show Feedback
function showFeedback() {
    const quiz = state.currentQuiz;
    const question = quiz.questions[quiz.currentIndex];
    const userAnswer = quiz.answers[quiz.currentIndex];
    const correctAnswer = question.answer;
    
    document.querySelectorAll('.option').forEach(opt => {
        const letter = opt.querySelector('.option-marker').textContent;
        opt.style.pointerEvents = 'none';
        
        if (correctAnswer.includes(letter)) {
            opt.classList.add('correct');
        } else if (letter === userAnswer) {
            opt.classList.add('incorrect');
        }
    });
}

// Toggle Flag
function toggleFlag() {
    const quiz = state.currentQuiz;
    const index = quiz.currentIndex;
    
    if (quiz.flagged.has(index)) {
        quiz.flagged.delete(index);
    } else {
        quiz.flagged.add(index);
    }
    
    // Update flag button
    const flagBtn = document.getElementById('flag-btn');
    if (quiz.flagged.has(index)) {
        flagBtn.classList.add('flagged');
        flagBtn.innerHTML = '<i class="fas fa-flag"></i> Flagged';
    } else {
        flagBtn.classList.remove('flagged');
        flagBtn.innerHTML = '<i class="far fa-flag"></i> Flag for Review';
    }
    
    updateQuestionGrid();
    updateProgress();
}

// Update Question Grid
function updateQuestionGrid() {
    const quiz = state.currentQuiz;
    const buttons = document.querySelectorAll('.q-btn');
    
    buttons.forEach((btn, index) => {
        btn.classList.remove('current', 'answered', 'flagged');
        
        if (index === quiz.currentIndex) {
            btn.classList.add('current');
        }
        if (quiz.answers[index] !== undefined) {
            btn.classList.add('answered');
        }
        if (quiz.flagged.has(index)) {
            btn.classList.add('flagged');
        }
    });
}

// Update Progress
function updateProgress() {
    const quiz = state.currentQuiz;
    const answered = Object.keys(quiz.answers).length;
    const total = quiz.questions.length;
    
    document.getElementById('answered-count').textContent = `${answered}/${total}`;
    document.getElementById('flagged-count').textContent = quiz.flagged.size;
}

// Navigation
function previousQuestion() {
    const quiz = state.currentQuiz;
    if (quiz.currentIndex > 0) {
        loadQuestion(quiz.currentIndex - 1);
    }
}

function nextQuestion() {
    const quiz = state.currentQuiz;
    if (quiz.currentIndex < quiz.questions.length - 1) {
        loadQuestion(quiz.currentIndex + 1);
    }
}

// Timer
function startTimer() {
    const totalTime = state.currentQuiz.timeLimit * 60;
    state.timeRemaining = totalTime;
    
    updateTimerDisplay();
    
    state.timer = setInterval(() => {
        state.timeRemaining--;
        updateTimerDisplay();
        
        // Update timer progress bar
        const progress = (state.timeRemaining / totalTime) * 100;
        document.getElementById('timer-progress').style.width = progress + '%';
        
        // Timer warnings
        const timerEl = document.getElementById('timer');
        if (state.timeRemaining <= 60) {
            timerEl.classList.add('danger');
            timerEl.classList.remove('warning');
        } else if (state.timeRemaining <= 300) {
            timerEl.classList.add('warning');
            timerEl.classList.remove('danger');
        }
        
        if (state.timeRemaining <= 0) {
            submitQuiz();
        }
    }, 1000);
}

function updateTimerDisplay() {
    const minutes = Math.floor(state.timeRemaining / 60);
    const seconds = state.timeRemaining % 60;
    
    document.getElementById('timer-minutes').textContent = 
        String(minutes).padStart(2, '0');
    document.getElementById('timer-seconds').textContent = 
        String(seconds).padStart(2, '0');
}

function stopTimer() {
    if (state.timer) {
        clearInterval(state.timer);
        state.timer = null;
    }
}

// Submit Quiz
function submitQuiz() {
    stopTimer();
    calculateResults();
    showPage('results');
}

// Calculate Results
function calculateResults() {
    const quiz = state.currentQuiz;
    let correct = 0;
    let incorrect = 0;
    let skipped = 0;
    
    quiz.questions.forEach((question, index) => {
        const userAnswer = quiz.answers[index];
        if (userAnswer === undefined) {
            skipped++;
        } else if (isAnswerCorrect(userAnswer, question.answer)) {
            correct++;
        } else {
            incorrect++;
        }
    });
    
    const total = quiz.questions.length;
    const score = Math.round((correct / total) * 100);
    
    // Update UI
    document.getElementById('correct-count').textContent = correct;
    document.getElementById('incorrect-count').textContent = incorrect;
    document.getElementById('skipped-count').textContent = skipped;
    document.getElementById('score-value').textContent = score;
    
    // Animate score circle
    const circumference = 2 * Math.PI * 45;
    const offset = circumference - (score / 100) * circumference;
    
    // Add SVG gradient definition
    const svgEl = document.querySelector('.score-circle svg');
    if (!svgEl.querySelector('defs')) {
        const defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
        defs.innerHTML = `
            <linearGradient id="scoreGradient" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" style="stop-color:#00a896"/>
                <stop offset="100%" style="stop-color:#02c39a"/>
            </linearGradient>
        `;
        svgEl.insertBefore(defs, svgEl.firstChild);
    }
    
    setTimeout(() => {
        document.getElementById('score-progress').style.strokeDashoffset = offset;
    }, 100);
    
    // Score message
    let message = '';
    if (score >= 90) message = 'Excellent! Outstanding Performance!';
    else if (score >= 80) message = 'Great Job! Well Done!';
    else if (score >= 70) message = 'Good Work! Keep Improving!';
    else if (score >= 60) message = 'Not Bad! More Practice Needed';
    else message = 'Keep Studying! You Can Do Better!';
    
    document.getElementById('score-message').textContent = message;
    
    // Generate review list
    generateReviewList();
    
    // Update stats
    state.stats.quizzesTaken++;
    state.stats.totalScore += score;
    state.stats.bestScore = Math.max(state.stats.bestScore, score);
    state.stats.history.unshift({
        date: new Date().toISOString(),
        subject: quiz.subject,
        questions: total,
        score: score,
        correct: correct,
        time: quiz.timeLimit - Math.floor(state.timeRemaining / 60)
    });
    
    saveStats();
    updateDashboard();
    updateHistory();
}

function isAnswerCorrect(userAnswer, correctAnswer) {
    if (!correctAnswer) return false;
    // Handle multiple correct answers (like "AB" or "CD")
    if (correctAnswer.length > 1) {
        return correctAnswer.includes(userAnswer);
    }
    return userAnswer.toUpperCase() === correctAnswer.toUpperCase();
}

// Generate Review List
function generateReviewList() {
    const quiz = state.currentQuiz;
    const container = document.getElementById('review-list');
    container.innerHTML = '';
    
    quiz.questions.forEach((question, index) => {
        const userAnswer = quiz.answers[index];
        let status = 'skipped';
        
        if (userAnswer !== undefined) {
            status = isAnswerCorrect(userAnswer, question.answer) ? 'correct' : 'incorrect';
        }
        
        const div = document.createElement('div');
        div.className = `review-item ${status}`;
        div.dataset.status = status;
        
        div.innerHTML = `
            <div class="review-item-header">
                <span class="review-q-num">Question ${index + 1}</span>
                <span class="review-status ${status}">
                    ${status.charAt(0).toUpperCase() + status.slice(1)}
                </span>
            </div>
            <p class="review-question">${question.question.substring(0, 150)}${question.question.length > 150 ? '...' : ''}</p>
            <div class="review-answer">
                <span><strong>Your Answer:</strong> ${userAnswer || 'Not answered'}</span>
                <span><strong>Correct Answer:</strong> ${question.answer}</span>
            </div>
        `;
        
        container.appendChild(div);
    });
}

// Filter Review Items
function filterReviewItems(filter) {
    document.querySelectorAll('.review-item').forEach(item => {
        if (filter === 'all' || item.dataset.status === filter) {
            item.style.display = 'block';
        } else {
            item.style.display = 'none';
        }
    });
}

// Exit Quiz Confirmation
function confirmExit() {
    document.getElementById('confirm-modal').classList.add('show');
}

function closeModal() {
    document.getElementById('confirm-modal').classList.remove('show');
}

function exitQuiz() {
    stopTimer();
    closeModal();
    showPage('dashboard');
}

// Retry Quiz
function retryQuiz() {
    showPage('quiz');
}

// Stats Management
function loadStats() {
    const saved = localStorage.getItem('quizmaster_stats');
    if (saved) {
        state.stats = JSON.parse(saved);
    }
    updateHistory();
}

function saveStats() {
    localStorage.setItem('quizmaster_stats', JSON.stringify(state.stats));
}

// History
function updateHistory() {
    const container = document.getElementById('history-list');
    
    if (state.stats.history.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <i class="fas fa-inbox"></i>
                <p>No quiz history yet. Take a quiz to see your results here!</p>
            </div>
        `;
        return;
    }
    
    container.innerHTML = state.stats.history.slice(0, 20).map(item => `
        <div class="history-item">
            <div class="history-info">
                <h3>${item.subject}</h3>
                <div class="history-meta">
                    <span><i class="far fa-calendar"></i> ${new Date(item.date).toLocaleDateString()}</span>
                    <span><i class="far fa-clock"></i> ${item.time} mins</span>
                    <span><i class="far fa-question-circle"></i> ${item.questions} questions</span>
                    <span><i class="far fa-check-circle"></i> ${item.correct} correct</span>
                </div>
            </div>
            <div class="history-score">${item.score}%</div>
        </div>
    `).join('');
}

function clearHistory() {
    if (confirm('Are you sure you want to clear all quiz history?')) {
        state.stats = {
            quizzesTaken: 0,
            totalScore: 0,
            bestScore: 0,
            history: []
        };
        saveStats();
        updateDashboard();
        updateHistory();
    }
}

// Dark Mode
// Utility Functions
function shuffleArray(array) {
    const shuffled = [...array];
    for (let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    return shuffled;
}

