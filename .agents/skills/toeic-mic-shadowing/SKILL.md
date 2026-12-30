---
name: toeic-mic-shadowing
description: >-
  Implement browser-based Mic Shadowing & pronunciation scoring using the free
  Web Speech Recognition API on Flashcards and example sentences for TOEIC Master.
  Use when the user asks to add speaking practice, microphone recording, or
  pronunciation checking.
---

# Skill: Luyện nói & Chấm phát âm (Mic Shadowing)

Bổ sung tính năng **bấm mic đọc to từ vựng hoặc câu ví dụ** ngay trên Flashcard, chấm điểm độ khớp tức thì bằng **Web Speech Recognition API** (miễn phí 100%, chạy trực tiếp trên trình duyệt, không tốn phí server/API).

## 1. Kiến trúc & Thuật toán Chấm điểm

1. **API nhận dạng giọng nói:**
   - Phát hiện `const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition`.
   - Cấu hình `lang` đồng bộ theo giọng đang chọn của user (`currentAccent === "uk" ? "en-GB" : "en-US"`), `interimResults = true`, `maxAlternatives = 3`, `continuous = false`.
   - **Tắt âm TTS trước khi mở mic** (dừng `<audio>` và `speechSynthesis`) để mic không thu lại tiếng loa của chính app.
2. **Thuật toán chấm khớp thông minh (`assets/js/mic-shadowing.js`):**
   - Chuẩn hóa chuỗi: lowercase, bỏ dấu câu, xử lý dạng viết tắt phổ biến (`don't` ↔ `do not`, `we're` ↔ `we are`, số `30` ↔ `thirty`).
   - **Chấm 1 từ (mặt trước thẻ):** Kiểm tra tất cả `alternatives` từ kết quả nhận dạng; tính độ tương đồng Levenshtein + so khớp âm tiết gần đúng (`0–100%`).
   - **Chấm câu ví dụ (mặt sau thẻ):** So khớp theo từng từ (word-level diff) → tô màu từng từ trong câu: xanh lá (đọc chuẩn), vàng (gần đúng), đỏ gạch chân (đọc thiếu/sai) kèm điểm tổng `%`.
   - Ngưỡng đánh giá: `>= 85%` (Chuẩn — thưởng +5 XP tối đa 1 lần/từ/ngày + sparkle), `60–84%` (Khá tốt — gợi ý đọc lại từ sai), `< 60%` (Thử đọc chậm hơn).
3. **Fallback & Trình duyệt không hỗ trợ:**
   - Nếu trình duyệt không hỗ trợ `SpeechRecognition` (vd: Firefox, WebView bị hạn chế) hoặc bị từ chối quyền mic (`not-allowed`): hiển thị thông báo tiếng Việt thân thiện, tự ẩn nút mic gọn gàng hoặc hiện nút **"Nghe chậm 0.75x để đọc nhại"** (không bao giờ throw lỗi console).
   - Tự dừng ghi âm khi user lật thẻ, đổi thẻ, chuyển tab, hoặc quá 8 giây không có tiếng nói (`no-speech`).

## 2. Các bước triển khai chi tiết

1. Tạo module độc lập `assets/js/mic-shadowing.js` (expose `window.ToeicMicShadowing`):
   - Export hàm thuần `scorePronunciation(expected, transcriptCandidates)` để có thể chạy unit test trong Node (`tests/verify.test.js`).
   - Quản lý trạng thái mic (`idle`, `listening`, `result`, `error`), hoạt ảnh sóng âm mic đang thu.
2. Tích hợp UI trong `index.html` & `assets/js/app.js`:
   - Mặt trước Flashcard: thêm nút mic gọn `🎙️ Đọc thử` ngay trong `.audio-controls-row` (trên màn nhỏ `<= 420px` hiển thị dạng icon tròn `38x38px` để giữ 1 hàng đẹp).
   - Mặt sau Flashcard: thêm nút mic nhỏ cạnh mỗi câu ví dụ (hoặc cho câu ví dụ chính) để luyện Shadowing cả câu.
   - Hiện kết quả chấm ngay bên dưới nút mic dạng pill gọn (có thể đóng/đọc lại, tự xóa khi sang thẻ mới).
   - Đảm bảo bấm nút mic gọi `e.stopPropagation()` để không vô tình lật thẻ Flashcard.
3. Style sóng mic nhịp đập (`micListeningPulse`) và màu highlight từng từ trong `assets/css/style.css` (hỗ trợ Light/Dark + `prefers-reduced-motion`).
4. Đăng ký `assets/js/mic-shadowing.js?v=XX` trong `index.html` và `sw.js`, nâng `CACHE_NAME`.
5. Thêm unit test cho `scorePronunciation` vào `tests/verify.test.js`.

## 4. Tiêu chí nghiệm thu (Verification)

- `npm test` xanh 100%, `node --check assets/js/mic-shadowing.js assets/js/app.js`.
- Kiểm tra trên Chrome Desktop & Mobile: bấm mic không lật thẻ, đọc đúng hiện xanh + điểm %, chuyển thẻ tự tắt mic; kiểm tra giả lập trình duyệt không có `SpeechRecognition` không phát sinh lỗi console.
