let allVocab = [];
let currentBand = "500-600";
let studyQueue = [];
let currentIndex = 0;

// Biến cho chế độ Test
let quizList = [];
let quizIndex = 0;
let quizScore = 0;
let isAnswering = false;

// Lưu tiến độ vào localStorage
const STORAGE_KEY = "toeic_progress_v1";
let progress = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");

// DOM Elements
const bandBtns = document.querySelectorAll(".band-btn");
const tabStudy = document.getElementById("tabStudy");
const tabTest = document.getElementById("tabTest");
const studyView = document.getElementById("studyView");
const testView = document.getElementById("testView");

const flashcard = document.getElementById("flashcard");
const cardPos = document.getElementById("cardPos");
const cardWord = document.getElementById("cardWord");
const cardIpa = document.getElementById("cardIpa");
const cardMeaning = document.getElementById("cardMeaning");
const cardExample = document.getElementById("cardExample");
const studyCounter = document.getElementById("studyCounter");
const masteredCount = document.getElementById("masteredCount");

// Khởi chạy app
async function init() {
    const res = await fetch("vocab.json");
    allVocab = await res.json();
    loadBand(currentBand);
    registerSW();
}

function loadBand(band) {
    currentBand = band;
    studyQueue = allVocab.filter(item => item.level === band);
    currentIndex = 0;
    renderCard();
    if (!testView.classList.contains("hidden")) {
        startQuiz();
    }
}

// --- PHẦN FLASHCARD ---
function renderCard() {
    if (studyQueue.length === 0) return;
    const wordObj = studyQueue[currentIndex];
    flashcard.classList.remove("flipped");

    cardPos.textContent = wordObj.pos;
    cardWord.textContent = wordObj.word;
    cardIpa.textContent = wordObj.ipa;
    cardMeaning.textContent = wordObj.meaning;
    cardExample.textContent = wordObj.example;

    studyCounter.textContent = `Thẻ ${currentIndex + 1} / ${studyQueue.length}`;
    const mastered = studyQueue.filter(w => progress[w.id] === "easy").length;
    masteredCount.textContent = `Đã thuộc: ${mastered}/${studyQueue.length}`;
}

document.getElementById("cardContainer").addEventListener("click", (e) => {
    if (e.target.id === "audioBtn") return;
    flashcard.classList.toggle("flipped");
});

document.getElementById("audioBtn").addEventListener("click", (e) => {
    e.stopPropagation();
    speakWord(studyQueue[currentIndex].word);
});

document.querySelectorAll(".btn-srs").forEach(btn => {
    btn.addEventListener("click", () => {
        const rate = btn.dataset.rate;
        const currentWord = studyQueue[currentIndex];
        progress[currentWord.id] = rate;
        localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));

        // Nếu bấm "Quên", đẩy từ đó xuống cuối hàng đợi để ôn lại ngay trong phiên
        if (rate === "forget") {
            studyQueue.push(currentWord);
        }

        currentIndex = (currentIndex + 1) % studyQueue.length;
        renderCard();
    });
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
    isAnswering = true;
    const current = quizList[quizIndex];
    document.getElementById("testProgress").textContent = `Câu ${quizIndex + 1} / ${quizList.length}`;
    document.getElementById("testScore").textContent = `Điểm: ${quizScore}`;
    document.getElementById("quizWord").textContent = current.word;
    document.getElementById("quizIpa").textContent = current.ipa;

    // Lấy 3 đáp án nhiễu ngẫu nhiên từ toàn bộ kho từ
    const distractors = allVocab
        .filter(w => w.id !== current.id)
        .sort(() => Math.random() - 0.5)
        .slice(0, 3);

    const options = [current, ...distractors].sort(() => Math.random() - 0.5);
    const optionsContainer = document.getElementById("quizOptions");
    optionsContainer.innerHTML = "";

    options.forEach(opt => {
        const btn = document.createElement("button");
        btn.className = "option-btn";
        btn.textContent = opt.meaning;
        btn.addEventListener("click", () => handleAnswer(btn, opt.id === current.id, current.meaning));
        optionsContainer.appendChild(btn);
    });
}

function handleAnswer(clickedBtn, isCorrect, correctMeaning) {
    if (!isAnswering) return;
    isAnswering = false;

    if (isCorrect) {
        clickedBtn.classList.add("correct");
        quizScore++;
    } else {
        clickedBtn.classList.add("wrong");
        document.querySelectorAll(".option-btn").forEach(b => {
            if (b.textContent === correctMeaning) b.classList.add("correct");
        });
    }

    setTimeout(() => {
        quizIndex++;
        if (quizIndex < quizList.length) {
            renderQuestion();
        } else {
            document.getElementById("quizBox").classList.add("hidden");
            document.getElementById("quizResult").classList.remove("hidden");
            document.getElementById("finalScoreText").textContent = `Bạn đúng ${quizScore} / ${quizList.length} câu`;
        }
    }, 900);
}

document.getElementById("quizAudioBtn").addEventListener("click", () => {
    if (quizList[quizIndex]) speakWord(quizList[quizIndex].word);
});

document.getElementById("retryTestBtn").addEventListener("click", startQuiz);

// --- CHUYỂN MỐC ĐIỂM & TAB ---
bandBtns.forEach(btn => {
    btn.addEventListener("click", () => {
        bandBtns.forEach(b => b.classList.remove("active"));
        btn.classList.add("active");
        loadBand(btn.dataset.band);
    });
});

tabStudy.addEventListener("click", () => {
    tabStudy.classList.add("active");
    tabTest.classList.remove("active");
    studyView.classList.remove("hidden");
    testView.classList.add("hidden");
});

tabTest.addEventListener("click", () => {
    tabTest.classList.add("active");
    tabStudy.classList.remove("active");
    testView.classList.remove("hidden");
    studyView.classList.add("hidden");
    startQuiz();
});

// Phát âm bằng Web Speech API
function speakWord(text) {
    if (!("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = "en-US";
    utter.rate = 0.95;
    window.speechSynthesis.speak(utter);
}

// Đăng ký Service Worker
function registerSW() {
    if ("serviceWorker" in navigator) {
        navigator.serviceWorker.register("sw.js").catch(console.error);
    }
}

init();