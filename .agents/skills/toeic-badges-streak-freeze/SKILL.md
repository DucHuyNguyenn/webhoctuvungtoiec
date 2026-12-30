---
name: toeic-badges-streak-freeze
description: >-
  Implement Achievement Badges (12+ unlockable milestones) and Streak Freeze
  protection (saves streak when missing 1 day) with cloud sync for TOEIC Master.
  Use when the user asks to add badges, achievements, medals, or streak freeze.
---

# Skill: Huy hiệu thành tích & Đóng băng chuỗi (Badges + Streak Freeze)

Bổ sung hệ thống **Huy hiệu thành tích (Badges)** và **Đóng băng chuỗi (Streak Freeze)** kiểu Duolingo giúp tăng động lực duy trì thói quen học mỗi ngày mà không bị nản khi lỡ bận 1 ngày.

## 1. Danh mục 12 Huy hiệu chuẩn (`BADGE_CATALOG`)

Mỗi huy hiệu gồm `{ id, icon, title, desc, tier: "bronze"|"silver"|"gold"|"legend" }`:

1. `first_step`: Học thẻ đầu tiên (1 từ đã ôn).
2. `streak_3`: Giữ chuỗi 3 ngày liên tiếp.
3. `streak_7`: Tuần lễ bền bỉ — chuỗi 7 ngày liên tiếp.
4. `streak_30`: Kỷ luật thép — chuỗi 30 ngày liên tiếp.
5. `master_50`: Thuộc 50 từ vựng TOEIC.
6. `master_250`: Thuộc 250 từ vựng TOEIC.
7. `master_500`: Cao thủ 500 từ vựng TOEIC.
8. `master_1000`: Kho từ khổng lồ — thuộc 1.000+ từ.
9. `band_clear`: Thuộc ít nhất 80% 1 mốc điểm (500–600..800–900).
10. `blitz_ace`: Đạt kỷ lục Speed Blitz >= 20 điểm.
11. `wrong_zero`: Dọn sạch Sổ từ sai sau khi từng có >= 10 từ sai.
12. `night_owl` / `early_bird`: Hoàn thành phiên học trước 7h sáng hoặc sau 22h tối.

## 2. Cơ chế Đóng băng chuỗi (Streak Freeze)

- **Số lượng tối đa:** Tối đa **2 lượt đóng băng** giữ cùng lúc (`maxFreezes = 2`).
- **Cách nhận miễn phí:**
  - Người dùng mới nhận sẵn **1 lượt đóng băng** khi đạt chuỗi 3 ngày đầu tiên.
  - Cứ mỗi 7 ngày giữ chuỗi liên tiếp (hoặc đổi bằng mốc XP/nhiệm vụ) tự động nạp thêm +1 lượt (nếu đang `< 2`).
- **Cách tự động kích hoạt khi bỏ lỡ đúng 1 ngày:**
  - Khi load app, nếu `lastDate === twoDaysAgo` (tức hôm qua bị bỏ lỡ đúng 1 ngày) và `freezeCount > 0`:
    - Trừ `freezeCount -= 1`, ghi nhận `usedDates.push(yesterday)`, **giữ nguyên `streak`** thay vì reset về 0.
    - Hiện toast nổi bật: *"❄️ Đã dùng 1 Đóng băng chuỗi để bảo vệ chuỗi X ngày của bạn!"*.
  - Nếu nghỉ >= 2 ngày liên tiếp: không đủ 1 lượt đóng băng → reset chuỗi bình thường.
  - Đồng bộ trạng thái ngày đóng băng với `computeStreakFromDailyLog` để không bị mâu thuẫn khi sync `api/leaderboard.js`.

## 3. Hợp đồng Dữ liệu & Cloud Sync

- **LocalStorage keys mới (nhớ xóa khi `logout`):**
  - `toeic_badges_v1`: `{ unlocked: { "<badgeId>": timestamp }, updatedAt: 0 }`
  - `toeic_streak_freeze_v1`: `{ count: 1, usedDates: ["YYYY-MM-DD"], lastGrantStreak: 0, updatedAt: 0 }`
- **PostgreSQL (`database/schema.sql`, `api/_db.js`, `api/sync.js`):**
  - Thêm cột JSONB vào `user_learning_state`:
    - `ALTER TABLE user_learning_state ADD COLUMN IF NOT EXISTS badges JSONB NOT NULL DEFAULT '{}'::jsonb;`
    - `ALTER TABLE user_learning_state ADD COLUMN IF NOT EXISTS streak_freeze JSONB NOT NULL DEFAULT '{}'::jsonb;`
  - Merge `badges.unlocked` bằng union giữ timestamp sớm nhất; merge `streak_freeze` theo `updatedAt` mới hơn.

## 4. Các bước triển khai chi tiết

1. Cập nhật `database/schema.sql`, `api/_db.js`, `api/sync.js` (không thêm file API mới).
2. Tạo module độc lập `assets/js/badges.js` (expose `window.ToeicBadges`):
   - Hàm thuần `evaluateBadges(state)` và `applyStreakFreeze(streakData, freezeState, todayStr)` dễ test độc lập.
   - Khi mở khóa huy hiệu mới: bắn `launchConfetti(45)` + hiển thị banner toast huy hiệu mới.
3. Hiển thị khu vực **"Huy hiệu & Đóng băng chuỗi (❄️ X/2)"** trong modal Bảng xếp hạng / Hồ sơ tài khoản (`account-modal.js` hoặc tab Lịch sử) để giữ header gọn.
4. Style card huy hiệu (trạng thái khóa mờ + đã mở sáng viền gradient theo hạng đồng/bạc/vàng) trong `assets/css/style.css` (Light/Dark + mobile).
5. Cập nhật `sw.js` (`CACHE_NAME` + `?v=...`) và thêm unit test cho `evaluateBadges` + `applyStreakFreeze` vào `tests/verify.test.js`.

## 5. Tiêu chí nghiệm thu (Verification)

- `npm test` xanh 100%, `node --check api/sync.js api/_db.js assets/js/badges.js assets/js/app.js`.
- Unit test xác nhận: nghỉ đúng 1 ngày có Freeze → giữ nguyên streak và giảm Freeze đi 1; nghỉ 2 ngày liên tiếp → reset streak; mỗi huy hiệu chỉ báo mở khóa 1 lần; logout xóa sạch key cục bộ.
