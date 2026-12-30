const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const ROOT_DIR = path.resolve(__dirname, "..");

function collectJsFiles(dirPath) {
    const results = [];
    if (!fs.existsSync(dirPath)) return results;

    for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
        const fullPath = path.join(dirPath, entry.name);
        if (entry.isDirectory()) {
            results.push(...collectJsFiles(fullPath));
        } else if (entry.isFile() && entry.name.endsWith(".js")) {
            results.push(fullPath);
        }
    }
    return results.sort();
}

function readJson(relPath) {
    const fullPath = path.join(ROOT_DIR, relPath);
    const raw = fs.readFileSync(fullPath, "utf8");
    return JSON.parse(raw);
}

describe("1. JS syntax check (node --check)", () => {
    const targetDirs = ["api", path.join("assets", "js"), "server", "scripts"];
    const jsFiles = [];

    for (const dir of targetDirs) {
        const found = collectJsFiles(path.join(ROOT_DIR, dir));
        jsFiles.push(...found);
    }
    jsFiles.push(path.join(ROOT_DIR, "sw.js"));

    it("discovers JS files across api/, assets/js/, server/, scripts/, and sw.js", () => {
        for (const dir of targetDirs) {
            const found = collectJsFiles(path.join(ROOT_DIR, dir));
            assert.ok(found.length > 0, `Expected at least one .js file in ${dir}/`);
        }
        assert.ok(fs.existsSync(path.join(ROOT_DIR, "sw.js")), "Expected sw.js to exist");
    });

    it("passes node --check on every JS file without syntax errors", () => {
        for (const filePath of jsFiles) {
            const rel = path.relative(ROOT_DIR, filePath);
            try {
                execFileSync(process.execPath, ["--check", filePath], {
                    stdio: "pipe",
                    encoding: "utf8"
                });
            } catch (err) {
                assert.fail(`Syntax error in ${rel}:\n${err.stderr || err.message}`);
            }
        }
    });
});

describe("2. Vocab dataset integrity (data/vocab.json)", () => {
    const EXPECTED_BANDS = ["500-600", "600-700", "700-800", "800-900"];
    const vocab = readJson("data/vocab.json");

    it("is a valid array with >= 2240 words balanced evenly across all 4 bands", () => {
        assert.ok(Array.isArray(vocab), "data/vocab.json must be a JSON array");
        assert.ok(
            vocab.length >= 2240,
            `Expected at least 2240 words, got ${vocab.length}`
        );

        const bandCounts = Object.fromEntries(EXPECTED_BANDS.map((b) => [b, 0]));
        for (const entry of vocab) {
            assert.ok(
                Object.prototype.hasOwnProperty.call(bandCounts, entry.level),
                `Unexpected band level "${entry.level}" on word "${entry.word}"`
            );
            bandCounts[entry.level]++;
        }

        const counts = Object.values(bandCounts);
        const expectedPerBand = vocab.length / EXPECTED_BANDS.length;
        for (const band of EXPECTED_BANDS) {
            assert.equal(
                bandCounts[band],
                expectedPerBand,
                `Expected exact band balance (${expectedPerBand}/band), got ${JSON.stringify(bandCounts)}`
            );
        }
        assert.equal(new Set(counts).size, 1, `Unbalanced bands: ${JSON.stringify(bandCounts)}`);
    });

    it("has 0 case-insensitive duplicate words and valid required fields + >= 3 bilingual examples", () => {
        const seen = new Set();
        const duplicates = [];

        for (let i = 0; i < vocab.length; i++) {
            const item = vocab[i];
            const ctx = `index=${i} (word=${JSON.stringify(item && item.word)})`;

            assert.ok(item && typeof item === "object", `Entry must be an object at ${ctx}`);

            for (const field of ["word", "pos", "ipa", "meaning", "example", "level"]) {
                assert.equal(
                    typeof item[field],
                    "string",
                    `Field "${field}" must be a string at ${ctx}`
                );
                assert.ok(
                    item[field].trim().length > 0,
                    `Field "${field}" must be non-empty at ${ctx}`
                );
            }

            assert.ok(
                EXPECTED_BANDS.includes(item.level),
                `Invalid level "${item.level}" at ${ctx}`
            );

            const normalizedWord = item.word.trim().toLowerCase();
            if (seen.has(normalizedWord)) {
                duplicates.push(item.word);
            }
            seen.add(normalizedWord);

            assert.ok(
                Array.isArray(item.examples),
                `"examples" must be an array at ${ctx}`
            );
            assert.ok(
                item.examples.length >= 3,
                `Expected >= 3 examples at ${ctx}, got ${item.examples.length}`
            );

            for (let j = 0; j < item.examples.length; j++) {
                const ex = item.examples[j];
                assert.ok(
                    ex && typeof ex === "object",
                    `Example #${j} must be an object at ${ctx}`
                );
                assert.ok(
                    typeof ex.en === "string" && ex.en.trim().length > 0,
                    `Example #${j} must have non-empty "en" string at ${ctx}`
                );
                assert.ok(
                    typeof ex.vi === "string" && ex.vi.trim().length > 0,
                    `Example #${j} must have non-empty "vi" string at ${ctx}`
                );
            }
        }

        assert.equal(
            duplicates.length,
            0,
            `Found ${duplicates.length} case-insensitive duplicate word(s): ${duplicates.slice(0, 10).join(", ")}`
        );
    });

    it("has sufficient TOEIC Part 5 POS coverage (adv >= 60, prep >= 30, conj >= 25)", () => {
        const posCounts = { adv: 0, prep: 0, conj: 0 };

        for (const item of vocab) {
            const p = String(item.pos || "").trim().toLowerCase();
            if (p === "adv") posCounts.adv++;
            if (p === "prep") posCounts.prep++;
            if (p === "conj") posCounts.conj++;
        }

        assert.ok(posCounts.adv >= 60, `Expected adv >= 60, got ${posCounts.adv}`);
        assert.ok(posCounts.prep >= 30, `Expected prep >= 30, got ${posCounts.prep}`);
        assert.ok(posCounts.conj >= 25, `Expected conj >= 25, got ${posCounts.conj}`);
    });
});

describe("3. JSON config validation", () => {
    it("parses and validates package.json", () => {
        const pkg = readJson("package.json");
        assert.equal(typeof pkg.name, "string");
        assert.ok(pkg.name.trim().length > 0);
        assert.equal(typeof pkg.scripts, "object");
        assert.ok(pkg.scripts && typeof pkg.scripts["mobile:build"] === "string");
        assert.equal(typeof pkg.dependencies, "object");
    });

    it("parses and validates manifest.json (shortcuts & icons arrays)", () => {
        const manifest = readJson("manifest.json");
        assert.equal(typeof manifest.name, "string");
        assert.ok(manifest.name.trim().length > 0);
        assert.ok(
            Array.isArray(manifest.shortcuts) && manifest.shortcuts.length > 0,
            "manifest.json must have a non-empty shortcuts array"
        );
        assert.ok(
            Array.isArray(manifest.icons) && manifest.icons.length > 0,
            "manifest.json must have a non-empty icons array"
        );
    });

    it("parses and validates vercel.json", () => {
        const vercel = readJson("vercel.json");
        assert.ok(vercel && typeof vercel === "object");
        assert.ok(Array.isArray(vercel.headers), "vercel.json must have a headers array");
        assert.ok(
            vercel.functions && typeof vercel.functions === "object",
            "vercel.json must have a functions object"
        );
    });

    it("parses and validates capacitor.config.json (webDir === 'www')", () => {
        const cap = readJson("capacitor.config.json");
        assert.ok(cap && typeof cap === "object");
        assert.equal(cap.webDir, "www");
        assert.equal(typeof cap.appId, "string");
        assert.ok(cap.appId.trim().length > 0);
    });
});

describe("4. Cache-busting & Service Worker ASSETS sync check", () => {
    it("matches every versioned assets/...?... reference in HTML files with sw.js ASSETS", () => {
        const swContent = fs.readFileSync(path.join(ROOT_DIR, "sw.js"), "utf8");
        const assetsBlockMatch = swContent.match(/const\s+ASSETS\s*=\s*\[([\s\S]*?)\];/);
        assert.ok(assetsBlockMatch, "Could not find const ASSETS = [...] in sw.js");

        const swAssets = new Set();
        const stringLiteralRe = /["']([^"']+)["']/g;
        let match;
        while ((match = stringLiteralRe.exec(assetsBlockMatch[1])) !== null) {
            const normalized = match[1].replace(/^\.\//, "").replace(/^\//, "");
            swAssets.add(normalized);
        }

        const versionedSwAssets = [...swAssets].filter((entry) => /\?v=/.test(entry));
        assert.ok(
            versionedSwAssets.length > 0,
            "Expected versioned ?v=... entries in sw.js ASSETS"
        );

        const htmlFiles = ["index.html", "login.html", "admin.html"];
        const refRe = /(?:href|src)=["'](?:\.\/|\/)?(assets\/[^"']+\?[^"']+)["']/g;
        const missing = [];

        for (const htmlFile of htmlFiles) {
            const html = fs.readFileSync(path.join(ROOT_DIR, htmlFile), "utf8");
            let foundCount = 0;
            let refMatch;
            while ((refMatch = refRe.exec(html)) !== null) {
                foundCount++;
                const assetRef = refMatch[1];
                if (!swAssets.has(assetRef)) {
                    missing.push(`${htmlFile} -> ${assetRef}`);
                }
            }
            assert.ok(
                foundCount > 0,
                `Expected at least one versioned assets/...?... reference in ${htmlFile}`
            );
        }

        assert.deepEqual(
            missing,
            [],
            `Versioned HTML asset references missing from sw.js ASSETS:\n${missing.join("\n")}`
        );
    });
});

describe("5. Unit tests for api/_auth.js", () => {
    const auth = require("../api/_auth");

    it("hashPassword + verifyPassword succeeds for right password and fails for wrong password", () => {
        const hash1 = auth.hashPassword("SuperSecret!123");
        const hash2 = auth.hashPassword("SuperSecret!123");

        assert.equal(typeof hash1, "string");
        assert.ok(hash1.includes(":"), "Password hash should have salt:derived format");
        assert.notEqual(hash1, hash2, "Different calls should use unique random salts");

        assert.equal(auth.verifyPassword("SuperSecret!123", hash1), true);
        assert.equal(auth.verifyPassword("WrongPassword!123", hash1), false);
        assert.equal(auth.verifyPassword("SuperSecret!123", "malformed-hash"), false);
        assert.equal(auth.verifyPassword("SuperSecret!123", ""), false);
    });

    it("signToken + verifyToken round-trips user claims and rejects tampered or malformed tokens", () => {
        const prevSecret = process.env.AUTH_SECRET;
        if (!prevSecret) {
            process.env.AUTH_SECRET = "unit-test-auth-secret-toeic-master-2026";
        }

        try {
            const token = auth.signToken({
                id: 42,
                username: "toeic_tester",
                role: "admin"
            });
            assert.equal(typeof token, "string");
            assert.equal(token.split(".").length, 3);

            const decoded = auth.verifyToken(token);
            assert.ok(decoded, "Valid token should verify");
            assert.equal(decoded.sub, 42);
            assert.equal(decoded.username, "toeic_tester");
            assert.equal(decoded.role, "admin");
            assert.ok(
                typeof decoded.exp === "number" && decoded.exp > Math.floor(Date.now() / 1000),
                "Token exp should be in the future"
            );

            // Tampered signature
            const parts = token.split(".");
            const flippedChar = parts[2][0] === "a" ? "b" : "a";
            const tamperedSig = `${parts[0]}.${parts[1]}.${flippedChar}${parts[2].slice(1)}`;
            assert.equal(auth.verifyToken(tamperedSig), null);

            // Tampered payload
            const fakePayload = Buffer.from(
                JSON.stringify({ sub: 1, username: "hacker", role: "admin", exp: decoded.exp }),
                "utf8"
            )
                .toString("base64")
                .replace(/=/g, "")
                .replace(/\+/g, "-")
                .replace(/\//g, "_");
            assert.equal(auth.verifyToken(`${parts[0]}.${fakePayload}.${parts[2]}`), null);

            // Malformed tokens
            assert.equal(auth.verifyToken(""), null);
            assert.equal(auth.verifyToken("not-a-jwt"), null);
            assert.equal(auth.verifyToken("only.two"), null);
            assert.equal(auth.verifyToken(null), null);
            assert.equal(auth.verifyToken(undefined), null);
        } finally {
            if (prevSecret === undefined) {
                delete process.env.AUTH_SECRET;
            } else {
                process.env.AUTH_SECRET = prevSecret;
            }
        }
    });
});

describe("6. Unit tests for api/_ratelimit.js", () => {
    const { checkRateLimit } = require("../api/_ratelimit");

    function createMockRes() {
        const headers = {};
        let statusCode = null;
        let jsonBody = null;
        return {
            headers,
            get statusCode() {
                return statusCode;
            },
            get jsonBody() {
                return jsonBody;
            },
            setHeader(name, value) {
                headers[name.toLowerCase()] = value;
            },
            status(code) {
                statusCode = code;
                return {
                    json(payload) {
                        jsonBody = payload;
                        return this;
                    }
                };
            }
        };
    }

    it("allows requests up to limit and blocks (limit + 1)-th with 429 and Retry-After", () => {
        const bucket = `unit-test-rl-${Date.now()}-${Math.random()}`;
        const limit = 3;
        const windowMs = 60_000;
        const req = {
            headers: { "x-forwarded-for": "198.51.100.77" },
            socket: { remoteAddress: "127.0.0.1" }
        };

        for (let i = 1; i <= limit; i++) {
            const res = createMockRes();
            const allowed = checkRateLimit(req, res, { bucket, limit, windowMs });
            assert.equal(allowed, true, `Request #${i} of ${limit} should be allowed`);
            assert.equal(res.statusCode, null);
        }

        const blockedRes = createMockRes();
        const blockedAllowed = checkRateLimit(req, blockedRes, { bucket, limit, windowMs });
        assert.equal(blockedAllowed, false, "Request limit + 1 must be blocked");
        assert.equal(blockedRes.statusCode, 429);
        assert.ok(
            blockedRes.headers["retry-after"] && Number(blockedRes.headers["retry-after"]) >= 1,
            `Expected Retry-After header >= 1, got ${blockedRes.headers["retry-after"]}`
        );
        assert.ok(blockedRes.jsonBody && typeof blockedRes.jsonBody.error === "string");
    });
});

describe("7. Unit tests for api/leaderboard.js _helpers", () => {
    const leaderboardHandler = require("../api/leaderboard");
    const helpers = leaderboardHandler._helpers;

    it("exposes _helpers with MAX_XP_DELTA === 80", () => {
        assert.ok(helpers && typeof helpers === "object");
        assert.equal(helpers.MAX_XP_DELTA, 80);
    });

    it("clampXpDelta clamps negative/NaN to 0 and huge numbers to MAX_XP_DELTA (80)", () => {
        assert.equal(helpers.clampXpDelta(-1), 0);
        assert.equal(helpers.clampXpDelta(-500), 0);
        assert.equal(helpers.clampXpDelta(NaN), 0);
        assert.equal(helpers.clampXpDelta("not-a-number"), 0);
        assert.equal(helpers.clampXpDelta(Infinity), 0);
        assert.equal(helpers.clampXpDelta(undefined), 0);
        assert.equal(helpers.clampXpDelta(null), 0);

        assert.equal(helpers.clampXpDelta(0), 0);
        assert.equal(helpers.clampXpDelta(25), 25);
        assert.equal(helpers.clampXpDelta(25.9), 25);
        assert.equal(helpers.clampXpDelta(80), 80);
        assert.equal(helpers.clampXpDelta(81), helpers.MAX_XP_DELTA);
        assert.equal(helpers.clampXpDelta(99999), helpers.MAX_XP_DELTA);
    });

    it("computeMasteredFromProgress counts only 'easy' entries", () => {
        assert.equal(
            helpers.computeMasteredFromProgress({
                1: "easy",
                2: "hard",
                3: "medium",
                4: "easy",
                5: "again",
                6: "easy",
                7: ""
            }),
            3
        );
        assert.equal(helpers.computeMasteredFromProgress({}), 0);
        assert.equal(helpers.computeMasteredFromProgress(null), 0);
        assert.equal(helpers.computeMasteredFromProgress(["easy", "easy"]), 0);
    });

    it("computeStreakFromDailyLog calculates consecutive streaks ending today/yesterday and 0 when broken", () => {
        const now = new Date("2026-06-15T12:00:00Z");

        // Consecutive 3-day streak ending today
        assert.equal(
            helpers.computeStreakFromDailyLog(
                {
                    "2026-06-15": 12,
                    "2026-06-14": 8,
                    "2026-06-13": 20
                },
                now
            ),
            3
        );

        // Consecutive 4-day streak ending yesterday (still active before today's study)
        assert.equal(
            helpers.computeStreakFromDailyLog(
                {
                    "2026-06-14": 5,
                    "2026-06-13": 10,
                    "2026-06-12": 7,
                    "2026-06-11": 3
                },
                now
            ),
            4
        );

        // Streak broken (last active 3 days ago)
        assert.equal(
            helpers.computeStreakFromDailyLog(
                {
                    "2026-06-12": 15,
                    "2026-06-11": 10
                },
                now
            ),
            0
        );

        // Gap in the middle stops streak count at the gap
        assert.equal(
            helpers.computeStreakFromDailyLog(
                {
                    "2026-06-15": 5,
                    "2026-06-14": 5,
                    "2026-06-12": 5
                },
                now
            ),
            2
        );

        // Zero-count days are ignored
        assert.equal(
            helpers.computeStreakFromDailyLog(
                {
                    "2026-06-15": 0,
                    "2026-06-14": 4
                },
                now
            ),
            1
        );

        assert.equal(helpers.computeStreakFromDailyLog({}, now), 0);
        assert.equal(helpers.computeStreakFromDailyLog(null, now), 0);
    });
});

describe("8. Unit tests for api/_cors.js & async rate limiter", () => {
    const cors = require("../api/_cors");
    const rl = require("../api/_ratelimit");

    function createMockRes() {
        const headers = {};
        let statusCode = null;
        let jsonBody = null;
        let ended = false;
        return {
            setHeader(k, v) { headers[k] = v; },
            status(code) { statusCode = code; return this; },
            json(body) { jsonBody = body; ended = true; return this; },
            end() { ended = true; return this; },
            get result() { return { headers, statusCode, jsonBody, ended }; }
        };
    }

    it("allows configured production & Capacitor origins and rejects evil origins in strict mode", () => {
        assert.equal(cors.isOriginAllowed("https://webhoctuvungtoiecchomeomeo.vercel.app"), true);
        assert.equal(cors.isOriginAllowed("capacitor://localhost"), true);
        assert.equal(cors.isOriginAllowed("https://localhost"), true);
        assert.equal(cors.isOriginAllowed("https://evil.example.com"), false);

        const resOk = createMockRes();
        const r1 = cors.applyCors(
            { method: "POST", headers: { origin: "https://webhoctuvungtoiecchomeomeo.vercel.app" } },
            resOk,
            { strict: true }
        );
        assert.equal(r1.allowed, true);
        assert.equal(r1.handled, false);
        assert.equal(resOk.result.headers["Access-Control-Allow-Origin"], "https://webhoctuvungtoiecchomeomeo.vercel.app");

        const resEvil = createMockRes();
        const r2 = cors.applyCors(
            { method: "POST", headers: { origin: "https://evil.example.com" } },
            resEvil,
            { strict: true }
        );
        assert.equal(r2.allowed, false);
        assert.equal(r2.handled, true);
        assert.equal(resEvil.result.statusCode, 403);
        assert.equal(resEvil.result.headers["Access-Control-Allow-Origin"], undefined);
    });

    it("supports checkRateLimitAsync with in-memory fallback when Upstash is not configured", async () => {
        const bucket = `async_test_${Date.now()}`;
        const req = { headers: { "x-forwarded-for": "10.0.0.77" }, socket: { remoteAddress: "10.0.0.77" } };
        const res1 = createMockRes();
        assert.equal(await rl.checkRateLimitAsync(req, res1, { bucket, limit: 2, windowMs: 60000 }), true);
        assert.equal(await rl.checkRateLimitAsync(req, res1, { bucket, limit: 2, windowMs: 60000 }), true);
        const res3 = createMockRes();
        assert.equal(await rl.checkRateLimitAsync(req, res3, { bucket, limit: 2, windowMs: 60000 }), false);
        assert.equal(res3.result.statusCode, 429);
    });
});

describe("9. Topic Decks (data/vocab.json topics & topic-decks.js)", () => {
    const topics = require("../assets/js/topic-decks");

    it("tags every word in data/vocab.json with one of the 12 valid TOEIC topic slugs", () => {
        const vocab = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, "data", "vocab.json"), "utf8"));
        const stats = topics.getTopicStats(vocab, {});
        assert.equal(topics.TOPIC_CATALOG.length, 12);
        let missing = 0;
        for (const w of vocab) {
            if (!topics.VALID_TOPIC_SLUGS.has(w.topic)) missing++;
        }
        assert.equal(missing, 0, "Every vocab item must have a valid topic slug");
        for (const item of topics.TOPIC_CATALOG) {
            assert.ok(stats[item.slug] && stats[item.slug].total > 0, `Topic ${item.slug} should have words`);
        }
    });
});

describe("10. Part 5 Mini-Test (data/part5.json & part5-test.js)", () => {
    const part5 = require("../assets/js/part5-test");

    it("validates 120 ETS-style questions balanced across 4 bands and 4 categories", () => {
        const bank = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, "data", "part5.json"), "utf8"));
        assert.equal(bank.length, 120);
        const bands = {};
        const cats = {};
        const ids = new Set();
        for (const q of bank) {
            assert.ok(!ids.has(q.id));
            ids.add(q.id);
            assert.ok(q.question.includes("-------"));
            assert.equal(Array.isArray(q.options) && q.options.length, 4);
            assert.ok(Number.isInteger(q.answerIndex) && q.answerIndex >= 0 && q.answerIndex <= 3);
            assert.ok(typeof q.explanation === "string" && q.explanation.trim().length > 10);
            bands[q.band] = (bands[q.band] || 0) + 1;
            cats[q.category] = (cats[q.category] || 0) + 1;
        }
        assert.deepEqual(bands, { "500-600": 30, "600-700": 30, "700-800": 30, "800-900": 30 });
        assert.deepEqual(cats, { word_form: 30, vocab: 30, prep_conj: 30, verb_tense: 30 });

        const sample = bank.slice(0, 4);
        const scored = part5.scorePart5Submission(sample, [sample[0].answerIndex, (sample[1].answerIndex + 1) % 4, sample[2].answerIndex, null]);
        assert.equal(scored.correct, 2);
        assert.equal(scored.total, 4);
    });
});

describe("11. Study Plan, Daily Missions, Badges & Streak Freeze", () => {
    const studyPlan = require("../assets/js/study-plan");
    const badges = require("../assets/js/badges");

    it("calculates exam study KPI and prevents double-claiming daily mission rewards", () => {
        const plan = studyPlan.calculateStudyPlan({
            examDate: "2027-01-30",
            targetScore: 700,
            allVocab: Array.from({ length: 100 }, (_, i) => ({ id: i + 1, level: "500-600" })),
            progress: { 1: "easy", 2: "easy" },
            dueSrsCount: 15,
            todayStr: "2027-01-01"
        });
        assert.ok(plan.dailyNewWords >= 10 && plan.dailyNewWords <= 60);
        assert.ok(plan.daysLeft >= 1);

        const missions = studyPlan.createDailyMissions("2027-01-01", plan, 15);
        assert.equal(missions.quests.length, 3);
        missions.quests[0].progress = missions.quests[0].target;

        const firstClaim = studyPlan.claimMissionReward(missions, missions.quests[0].id);
        assert.equal(firstClaim.claimed, true);
        assert.ok(firstClaim.rewardXp > 0);

        const secondClaim = studyPlan.claimMissionReward(firstClaim.nextState, missions.quests[0].id);
        assert.equal(secondClaim.claimed, false);
        assert.equal(secondClaim.rewardXp, 0);
    });

    it("evaluates 12 badges without duplicate unlocks and applies Streak Freeze for 1-day miss only", () => {
        assert.equal(badges.BADGE_CATALOG.length, 12);
        const eval1 = badges.evaluateBadges({ studiedCount: 1, masteredCount: 55, streak: 7, blitzBest: 25 }, {});
        assert.ok(eval1.newlyUnlocked.some(b => b.id === "streak_7"));
        assert.ok(eval1.newlyUnlocked.some(b => b.id === "master_50"));

        const eval2 = badges.evaluateBadges({ studiedCount: 1, masteredCount: 55, streak: 7, blitzBest: 25 }, eval1.unlocked);
        assert.equal(eval2.newlyUnlocked.length, 0);

        const saved = badges.applyStreakFreeze(
            { streak: 8, lastDate: "2026-12-28", todayCount: 0 },
            { count: 1, usedDates: [], lastGrantStreak: 7 },
            "2026-12-30"
        );
        assert.equal(saved.usedFreeze, true);
        assert.equal(saved.streakData.streak, 8);
        assert.equal(saved.freezeState.count, 0);

        const broken = badges.applyStreakFreeze(
            { streak: 8, lastDate: "2026-12-26", todayCount: 0 },
            { count: 1, usedDates: [], lastGrantStreak: 7 },
            "2026-12-30"
        );
        assert.equal(broken.usedFreeze, false);
        assert.equal(broken.streakData.streak, 0);
    });
});

describe("12. Mic Shadowing & Custom Decks", () => {
    const mic = require("../assets/js/mic-shadowing");
    const decks = require("../assets/js/custom-decks");

    it("scores pronunciation accurately including contractions and partial word matches", () => {
        const perfect = mic.scorePronunciation("We're scheduling a meeting", ["we are scheduling a meeting"]);
        assert.equal(perfect.score, 100);
        assert.equal(perfect.level, "great");

        const partial = mic.scorePronunciation("schedule", ["skedule"]);
        assert.ok(partial.score >= 60);
    });

    it("parses quick-paste lines and round-trips CSV cleanly", () => {
        const vocabMap = new Map([["schedule", { id: 1, word: "schedule", pos: "n/v", ipa: "/ˈskedʒ.uːl/", meaning: "lịch trình" }]]);
        const parsed = decks.parseQuickPasteLines("schedule\nreimburse - hoàn tiền\nreimburse - trùng\nprovisional | adj | tạm thời | A provisional plan.", vocabMap);
        assert.deepEqual(parsed.matchedWordIds, [1]);
        assert.equal(parsed.customItems.length, 2);
        assert.equal(parsed.duplicatesSkipped, 1);

        const csv = decks.exportDeckToCsv({ name: "Test", wordIds: [1], customItems: parsed.customItems }, new Map([[1, vocabMap.get("schedule")]]));
        assert.ok(csv.includes("schedule") && csv.includes("reimburse"));
    });
});
