let allVocab = [];
let currentBand = "500-600";
let studyQueue = [];
let currentIndex = 0;

// Biến cho chế độ Test
let quizList = [];
let quizIndex = 0;
let quizScore = 0;
let isAnswering = false;

// Lưu tiến độ & theme vào localStorage
const STORAGE_KEY = "toeic_progress_v1";
const THEME_KEY = "toeic_theme_v1";
let progress = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");

// DOM Elements
const bandBtns = document.querySelectorAll(".band-btn");
const tabStudy = document.getElementById("tabStudy");
const tabTest = document.getElementById("tabTest");
const studyView = document.getElementById("studyView");
const testView = document.getElementById("testView");

const cardContainer = document.getElementById("cardContainer");
const flashcard = document.getElementById("flashcard");
const cardPos = document.getElementById("cardPos");
const wordStatus = document.getElementById("wordStatus");
const cardWord = document.getElementById("cardWord");
const cardBackWord = document.getElementById("cardBackWord");
const cardIpa = document.getElementById("cardIpa");
const cardMeaning = document.getElementById("cardMeaning");
const cardExample = document.getElementById("cardExample");
const studyCounter = document.getElementById("studyCounter");
const masteredCount = document.getElementById("masteredCount");
const studyProgressBar = document.getElementById("studyProgressBar");
const totalMasteredText = document.getElementById("totalMasteredText");

const quizProgressBar = document.getElementById("quizProgressBar");
const themeToggle = document.getElementById("themeToggle");
const metaThemeColor = document.getElementById("metaThemeColor");

// Khởi chạy theme sớm
initTheme();

function initTheme() {
    const saved = localStorage.getItem(THEME_KEY);
    const prefersDark = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
    const theme = saved || (prefersDark ? "dark" : "light");
    applyTheme(theme);
}

function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem(THEME_KEY, theme);
    if (metaThemeColor) {
        metaThemeColor.setAttribute("content", theme === "dark" ? "#0b1120" : "#4f46e5");
    }
}

themeToggle.addEventListener("click", () => {
    const current = document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
    applyTheme(current === "dark" ? "light" : "dark");
});

// Khởi chạy app
async function init() {
    try {
        const res = await fetch("vocab.json");
        allVocab = await res.json();
        updateAllBandStats();
        loadBand(currentBand);
        registerSW();
    } catch (err) {
        cardWord.textContent = "Không tải được dữ liệu";
        cardIpa.textContent = "Vui lòng tải lại trang";
        console.error(err);
    }
}

function updateAllBandStats() {
    const bands = ["500-600", "600-700", "700-800", "800-900"];
    let totalMastered = 0;

    bands.forEach(band => {
        const words = allVocab.filter(item => item.level === band);
        const mastered = words.filter(w => progress[w.id] === "easy").length;
        totalMastered += mastered;

        const metaEl = document.querySelector(`[data-band-meta="${band}"]`);
        if (metaEl) {
            metaEl.textContent = `${mastered}/${words.length}`;
        }
    });

    totalMasteredText.textContent = `${totalMastered}/${allVocab.length}`;
}

function loadBand(band) {
    currentBand = band;
    studyQueue = allVocab.filter(item => item.level === band);
    currentIndex = 0;
    renderCard(false);
    if (!testView.classList.contains("hidden")) {
        startQuiz();
    }
}

// --- PHẦN FLASHCARD ---
function renderCard(animate = true) {
    if (studyQueue.length === 0) return;
    const wordObj = studyQueue[currentIndex];
    flashcard.classList.remove("flipped");

    if (animate) {
        flashcard.classList.remove("card-swap");
        void flashcard.offsetWidth;
        flashcard.classList.add("card-swap");
    }

    cardPos.textContent = wordObj.pos;
    cardWord.textContent = wordObj.word;
    cardBackWord.textContent = wordObj.word;
    cardIpa.textContent = wordObj.ipa;
    cardMeaning.textContent = wordObj.meaning;
    cardExample.textContent = wordObj.example;

    // Hiển thị trạng thái nhớ của từ hiện tại
    const rate = progress[wordObj.id];
    wordStatus.className = "word-status";
    if (rate === "easy") {
        wordStatus.textContent = "Đã thuộc";
        wordStatus.classList.add("status-easy");
    } else if (rate === "hard") {
        wordStatus.textContent = "Hơi nhớ";
        wordStatus.classList.add("status-hard");
    } else if (rate === "forget") {
        wordStatus.textContent = "Cần ôn lại";
        wordStatus.classList.add("status-forget");
    } else {
        wordStatus.textContent = "Từ mới";
    }

    // Tiến độ thẻ & tiến độ thuộc theo từng band (không bị đếm trùng)
    studyCounter.textContent = `Thẻ ${currentIndex + 1} / ${studyQueue.length}`;
    const bandWords = allVocab.filter(w => w.level === currentBand);
    const mastered = bandWords.filter(w => progress[w.id] === "easy").length;
    masteredCount.textContent = `Đã thuộc: ${mastered} / ${bandWords.length}`;

    const percent = Math.round(((currentIndex + 1) / studyQueue.length) * 100);
    studyProgressBar.style.width = `${percent}%`;

    updateAllBandStats();
}

function toggleFlip() {
    flashcard.classList.toggle("flipped");
}

cardContainer.addEventListener("click", (e) => {
    if (e.target.closest(".audio-btn") || e.target.closest(".mini-audio-btn")) return;
    toggleFlip();
});

document.getElementById("audioBtn").addEventListener("click", (e) => {
    e.stopPropagation();
    if (studyQueue[currentIndex]) {
        speakWord(studyQueue[currentIndex].word, e.currentTarget);
    }
});

document.getElementById("backAudioBtn").addEventListener("click", (e) => {
    e.stopPropagation();
    if (studyQueue[currentIndex]) {
        speakWord(studyQueue[currentIndex].word, e.currentTarget);
    }
});

document.getElementById("exampleAudioBtn").addEventListener("click", (e) => {
    e.stopPropagation();
    if (studyQueue[currentIndex]) {
        speakWord(studyQueue[currentIndex].example, e.currentTarget);
    }
});

function rateCurrentCard(rate) {
    if (studyQueue.length === 0) return;
    const currentWord = studyQueue[currentIndex];
    progress[currentWord.id] = rate;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));

    // Nếu bấm "Quên", đẩy từ đó xuống cuối hàng đợi để ôn lại ngay trong phiên
    if (rate === "forget") {
        studyQueue.push(currentWord);
    }

    currentIndex = (currentIndex + 1) % studyQueue.length;
    renderCard(true);
}

document.querySelectorAll(".btn-srs").forEach(btn => {
    btn.addEventListener("click", () => {
        rateCurrentCard(btn.dataset.rate);
    });
});

// Phím tắt tiện lợi trên desktop
document.addEventListener("keydown", (e) => {
    if (studyView.classList.contains("hidden")) return;
    if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA") return;

    if (e.code === "Space") {
        e.preventDefault();
        toggleFlip();
    } else if (e.key === "1") {
        rateCurrentCard("forget");
    } else if (e.key === "2") {
        rateCurrentCard("hard");
    } else if (e.key === "3") {
        rateCurrentCard("easy");
    } else if (e.key.toLowerCase() === "s") {
        if (studyQueue[currentIndex]) {
            speakWord(studyQueue[currentIndex].word, document.getElementById("audioBtn"));
        }
    }
});

// --- PHẦN BÀI TEST TRẮC NGHIỆM ---
function startQuiz() {
    const bandWords = allVocab.filter(item => item.level === currentBand);
    quizList = [...bandWords].sort(() => Math.random() - 0.5);
    quizIndex = 0;
    quizScore = 0;
    document.getElementById("quizBox").classList.remove("hidden");
    document.getElementById("quizResult").classList.add("hidden");
    renderQuestion();
}

function renderQuestion() {
    if (quizList.length === 0) return;
    isAnswering = true;
    const current = quizList[quizIndex];
    document.getElementById("testProgress").textContent = `Câu ${quizIndex + 1} / ${quizList.length}`;
    document.getElementById("testScore").textContent = `Điểm: ${quizScore}`;
    document.getElementById("quizWord").textContent = current.word;
    document.getElementById("quizIpa").textContent = current.ipa;

    const percent = Math.round(((quizIndex + 1) / quizList.length) * 100);
    quizProgressBar.style.width = `${percent}%`;

    // Lấy 3 đáp án nhiễu ngẫu nhiên từ toàn bộ kho từ
    const distractors = allVocab
        .filter(w => w.id !== current.id)
        .sort(() => Math.random() - 0.5)
        .slice(0, 3);

    const options = [current, ...distractors].sort(() => Math.random() - 0.5);
    const optionsContainer = document.getElementById("quizOptions");
    optionsContainer.innerHTML = "";

    const letters = ["A", "B", "C", "D"];

    options.forEach((opt, idx) => {
        const btn = document.createElement("button");
        btn.className = "option-btn";
        btn.type = "button";
        btn.dataset.correct = opt.id === current.id ? "true" : "false";

        const letterSpan = document.createElement("span");
        letterSpan.className = "option-letter";
        letterSpan.textContent = letters[idx];

        const textSpan = document.createElement("span");
        textSpan.className = "option-text";
        textSpan.textContent = opt.meaning;

        btn.appendChild(letterSpan);
        btn.appendChild(textSpan);

        btn.addEventListener("click", () => handleAnswer(btn, opt.id === current.id));
        optionsContainer.appendChild(btn);
    });
}

function handleAnswer(clickedBtn, isCorrect) {
    if (!isAnswering) return;
    isAnswering = false;

    const allOptionBtns = document.querySelectorAll("#quizOptions .option-btn");
    allOptionBtns.forEach(b => (b.disabled = true));

    if (isCorrect) {
        clickedBtn.classList.add("correct");
        quizScore++;
        document.getElementById("testScore").textContent = `Điểm: ${quizScore}`;
    } else {
        clickedBtn.classList.add("wrong");
        allOptionBtns.forEach(b => {
            if (b.dataset.correct === "true") {
                b.classList.add("correct");
            }
        });
    }

    setTimeout(() => {
        quizIndex++;
        if (quizIndex < quizList.length) {
            renderQuestion();
        } else {
            showQuizResult();
        }
    }, 850);
}

function showQuizResult() {
    document.getElementById("quizBox").classList.add("hidden");
    document.getElementById("quizResult").classList.remove("hidden");

    const total = quizList.length;
    const wrong = total - quizScore;
    const pct = total > 0 ? Math.round((quizScore / total) * 100) : 0;

    document.getElementById("resultPercent").textContent = `${pct}%`;
    document.getElementById("resultCorrectNum").textContent = quizScore;
    document.getElementById("resultWrongNum").textContent = wrong;
    document.getElementById("finalScoreText").textContent = `Bạn trả lời đúng ${quizScore} / ${total} câu ở mốc ${currentBand}`;

    const titleEl = document.getElementById("resultTitle");
    const ringEl = document.getElementById("resultRingCircle");

    if (pct >= 80) {
        titleEl.textContent = "Xuất sắc!";
        ringEl.style.stroke = "#10b981";
    } else if (pct >= 50) {
        titleEl.textContent = "Khá tốt, tiếp tục nhé!";
        ringEl.style.stroke = "#4f46e5";
    } else {
        titleEl.textContent = "Cần ôn thêm một chút!";
        ringEl.style.stroke = "#f59e0b";
    }

    const circumference = 2 * Math.PI * 50;
    ringEl.style.strokeDashoffset = circumference;
    requestAnimationFrame(() => {
        ringEl.style.strokeDashoffset = circumference * (1 - pct / 100);
    });
}

document.getElementById("quizAudioBtn").addEventListener("click", (e) => {
    if (quizList[quizIndex]) {
        speakWord(quizList[quizIndex].word, e.currentTarget);
    }
});

document.getElementById("retryTestBtn").addEventListener("click", startQuiz);

document.getElementById("backToStudyBtn").addEventListener("click", () => {
    switchToStudy();
});

// --- CHUYỂN MỐC ĐIỂM & TAB ---
bandBtns.forEach(btn => {
    btn.addEventListener("click", () => {
        bandBtns.forEach(b => {
            b.classList.remove("active");
            b.setAttribute("aria-selected", "false");
        });
        btn.classList.add("active");
        btn.setAttribute("aria-selected", "true");
        loadBand(btn.dataset.band);
    });
});

function switchToStudy() {
    tabStudy.classList.add("active");
    tabStudy.setAttribute("aria-selected", "true");
    tabTest.classList.remove("active");
    tabTest.setAttribute("aria-selected", "false");
    studyView.classList.remove("hidden");
    testView.classList.add("hidden");
}

function switchToTest() {
    tabTest.classList.add("active");
    tabTest.setAttribute("aria-selected", "true");
    tabStudy.classList.remove("active");
    tabStudy.setAttribute("aria-selected", "false");
    testView.classList.remove("hidden");
    studyView.classList.add("hidden");
    startQuiz();
}

tabStudy.addEventListener("click", switchToStudy);
tabTest.addEventListener("click", switchToTest);

// Phát âm bằng Web Speech API
function speakWord(text, btnEl) {
    if (!("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = "en-US";
    utter.rate = 0.95;

    if (btnEl) {
        btnEl.classList.add("speaking");
        const clear = () => btnEl.classList.remove("speaking");
        utter.onend = clear;
        utter.onerror = clear;
    }

    window.speechSynthesis.speak(utter);
}

// Đăng ký Service Worker
function registerSW() {
    if ("serviceWorker" in navigator) {
        navigator.serviceWorker.register("sw.js").catch(console.error);
    }
}

init();
