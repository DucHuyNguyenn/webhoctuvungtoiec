// Đóng gói chỉ các file frontend sạch vào thư mục www/ cho Capacitor (không bao giờ copy api/, database/, server/, .env)
const fs = require("fs");
const path = require("path");

const rootDir = path.join(__dirname, "..");
const outDir = path.join(rootDir, "www");

const STATIC_FILES = [
    "index.html",
    "login.html",
    "admin.html",
    "manifest.json",
    "sw.js"
];

const STATIC_DIRS = [
    "assets",
    "data"
];

function copyRecursive(src, dest) {
    const stat = fs.statSync(src);
    if (stat.isDirectory()) {
        fs.mkdirSync(dest, { recursive: true });
        for (const entry of fs.readdirSync(src)) {
            if (entry.startsWith(".")) continue;
            copyRecursive(path.join(src, entry), path.join(dest, entry));
        }
        return;
    }
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
}

function main() {
    fs.rmSync(outDir, { recursive: true, force: true });
    fs.mkdirSync(outDir, { recursive: true });

    let copiedFiles = 0;
    for (const relFile of STATIC_FILES) {
        const src = path.join(rootDir, relFile);
        if (!fs.existsSync(src)) continue;
        fs.copyFileSync(src, path.join(outDir, relFile));
        copiedFiles++;
    }

    for (const relDir of STATIC_DIRS) {
        const src = path.join(rootDir, relDir);
        if (!fs.existsSync(src)) continue;
        copyRecursive(src, path.join(outDir, relDir));
    }

    console.log(`✅ Đã build thư mục www/ sạch cho Capacitor (${copiedFiles} file gốc + assets/ + data/).`);
}

main();
