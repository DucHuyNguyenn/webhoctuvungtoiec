---
name: toeic-study-plan-missions
description: >-
  Implement Exam-Date Study Plan calculator and Daily Missions (3 daily quests
  with XP rewards and cloud sync) for TOEIC Master. Use when the user asks to add
  personalized study schedules, exam countdowns, or daily learning missions.
---

# Skill: Lộ trình theo ngày thi & Nhiệm vụ hằng ngày (Study Plan & Daily Missions)

Cho phép người học chọn **ngày thi TOEIC + điểm mục tiêu** để app tự tính KPI từ mới / từ ôn mỗi ngày, kết hợp **3 Nhiệm vụ hằng ngày (Daily Missions)** giúp giữ nhịp học đều đặn và thưởng XP.

## 1. Hợp đồng Dữ liệu (LocalStorage + Cloud Sync)

- **LocalStorage keys mới:**
  - `toeic_study_plan_v1`: `{ examDate: "YYYY-MM-DD", targetScore: 750, dailyNewWords: 20, dailyReviewWords: 15, updatedAt: 0 }`
  - `toeic_daily_missions_v1`: `{ date: "YYYY-MM-DD", quests: [{ id, type, target, progress, rewardXp, claimed }], updatedAt: 0 }`
- **PostgreSQL (`database/schema.sql`, `api/_db.js`, `api/sync.js`):**
  - Mở rộng `user_learning_state` bằng 2 cột JSONB idempotent (không tạo API file mới):
    - `ALTER TABLE user_learning_state ADD COLUMN IF NOT EXISTS study_plan JSONB NOT NULL DEFAULT '{}'::jsonb;`
    - `ALTER TABLE user_learning_state ADD COLUMN IF NOT EXISTS daily_missions JSONB NOT NULL DEFAULT '{}'::jsonb;`
  - Merge theo `updatedAt` mới hơn (và cho phép xóa lộ trình sạch sẽ khi `examDate === null`).
  - **Quan trọng:** Khi đăng xuất (`logout`), xóa cả 2 key này khỏi `localStorage` để tránh rò rỉ sang tài khoản khác trên cùng thiết bị.

## 2. Công thức tính Lộ trình & Quy tắc Nhiệm vụ

1. **Tính KPI tự động theo ngày thi:**
   - Số từ cần chinh phục = tổng từ các mốc `<= targetScore` chưa đạt trạng thái `"easy"`.
   - `daysLeft = max(1, ceil((examDate - today) / 86400000))`.
   - `dailyNewWords = clamp(ceil(remainingWords / daysLeft), 10, 60)`.
   - `dailyReviewWords = max(10, min(dueSrsCount, 40))`.
   - Tự động cập nhật lại khi user hoàn thành thêm từ hoặc đổi ngày thi.
2. **3 Nhiệm vụ hằng ngày (reset theo ngày local `YYYY-MM-DD`):**
   - Nhiệm vụ 1: Học/đánh giá `dailyNewWords` thẻ Flashcard (+15 XP).
   - Nhiệm vụ 2: Hoàn thành 1 bài Test (hoặc trả lời đúng 10 câu Quiz / 1 vòng Matching / Blitz) (+20 XP).
   - Nhiệm vụ 3: Ôn tối thiểu 5 từ đến hạn SRS hoặc Sổ từ sai (nếu chưa có từ đến hạn thì đổi thành: Nghe phát âm / Podcast 5 từ) (+15 XP).
   - Khi đủ tiến độ, user bấm **"Nhận +XX XP"** → kiểm tra `claimed === false` để chống nhận trùng, gọi `addXp(rewardXp)` (tôn trọng giới hạn chống gian lận của `api/leaderboard.js`) + hiệu ứng pháo giấy nhỏ.

## 3. Các bước triển khai chi tiết

1. Cập nhật `database/schema.sql`, `api/_db.js`, `api/sync.js` cho 2 cột `study_plan` và `daily_missions`.
2. Tạo module độc lập `assets/js/study-plan.js` (expose `window.ToeicStudyPlan`):
   - Hàm `trackEvent(eventType, amount)` được gọi gọn từ `app.js` khi: đánh giá thẻ, trả lời đúng Quiz, hoàn thành bài Test, ôn SRS/từ sai, nghe phát âm.
   - Render widget gọn 1 dòng đếm ngược ngày thi + thanh tiến độ nhiệm vụ (có nút mở modal cài đặt lộ trình & danh sách 3 nhiệm vụ).
3. Thêm nút/banner gọn trong `index.html` (không làm chật header mobile 360px) và modal cài đặt lộ trình + danh sách nhiệm vụ.
4. Thêm style Light/Dark trong `assets/css/style.css`, cập nhật `sw.js` + `?v=...`, thêm dọn state khi logout trong `app.js`.
5. Thêm unit test cho hàm tính `dailyNewWords` và logic chống nhận thưởng trùng vào `tests/verify.test.js`.

## 4. Tiêu chí nghiệm thu (Verification)

- `npm test` xanh 100%, `node --check api/sync.js api/_db.js assets/js/study-plan.js assets/js/app.js`.
- Test đặt ngày thi 30 ngày tới, mục tiêu 750 → KPI tính đúng, tiến độ 3 nhiệm vụ tăng theo thời gian thực, bấm Nhận XP chỉ cộng 1 lần duy nhất, F5 và đổi thiết bị đồng bộ chính xác, đăng xuất xóa sạch dữ liệu cục bộ.
