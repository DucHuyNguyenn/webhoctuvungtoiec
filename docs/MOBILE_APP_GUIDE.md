# Hướng dẫn cài & build App điện thoại Android / iOS (TOEIC Master)

## Cách 1: Cài trực tiếp lên iPhone & Android (PWA — Miễn phí, chạy ngay hôm nay)
Web đã đạt chuẩn PWA đầy đủ (icon PNG 192/512, `apple-touch-icon` 180px, full-screen không thanh địa chỉ, thanh tab dưới đáy kiểu app native, phát âm MP3 US/UK):

- **Trên Android (Chrome / Edge / Samsung Internet)**:
  1. Mở https://webhoctuvungtoiecchomeomeo.vercel.app/
  2. Bấm nút **"Cài App"** trên web (hoặc bấm menu `⋮` → **Cài đặt ứng dụng / Thêm vào màn hình chính**).
- **Trên iPhone / iPad (Safari)**:
  1. Mở https://webhoctuvungtoiecchomeomeo.vercel.app/ bằng **Safari**.
  2. Bấm nút **Chia sẻ (Share ↑)** ở thanh dưới cùng → chọn **Thêm vào Màn hình chính (Add to Home Screen)** → **Thêm**.

---

## Cách 2: Đóng gói file cài đặt Native `.apk` (Android) & `.ipa` (iOS) bằng Capacitor
Dự án đã có sẵn:
- [capacitor.config.json](../capacitor.config.json) trỏ `webDir` vào `www/` sạch và kết nối backend Vercel + Neon PostgreSQL (`https://webhoctuvungtoiecchomeomeo.vercel.app`).
- Script `npm run mobile:build` ([scripts/build-www.js](../scripts/build-www.js)) chỉ đóng gói file frontend (`index.html`, `login.html`, `admin.html`, `assets/`, `data/vocab.json`) — tuyệt đối không lộ `api/`, `database/`, `.env`.
- Cầu nối native [assets/js/native-bridge.js](../assets/js/native-bridge.js) tự động kích hoạt **Haptics**, **StatusBar**, **nút Back Android**, và **Local Notifications nhắc học hằng ngày** khi cài thêm các plugin Capacitor.

### Build Android (`.apk` / `.aab`) trên Windows/macOS:
Yêu cầu: đã cài **Android Studio** & **JDK 17+**.
```bash
npm install @capacitor/core @capacitor/cli @capacitor/android @capacitor/app @capacitor/haptics @capacitor/status-bar @capacitor/local-notifications
npm run mobile:build
npx cap add android
npx cap sync android
npx cap open android
```
Trong Android Studio → menu **Build → Build Bundle(s) / APK(s) → Build APK(s)** để xuất file `.apk` cài thẳng vào điện thoại Android hoặc đăng Google Play.

Mỗi lần sửa code frontend sau đó, chỉ cần chạy:
```bash
npm run mobile:build
npx cap sync android
```

### Build iOS (`.ipa`) trên macOS:
Yêu cầu: máy **Mac** đã cài **Xcode** & **CocoaPods** (iOS chỉ build được trên macOS).
```bash
npm install @capacitor/core @capacitor/cli @capacitor/ios
npx cap add ios
npx cap sync ios
npx cap open ios
```
Trong Xcode → chọn thiết bị iPhone hoặc **Product → Archive** để cài lên iPhone / đẩy lên App Store / TestFlight.
