-- Schema cho ứng dụng TOEIC Master Vocabulary (Auth + RBAC + Sessions + Realtime Presence)
CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    username VARCHAR(60) NOT NULL,
    display_name VARCHAR(100) NOT NULL,
    email VARCHAR(160) DEFAULT NULL,
    password_hash TEXT NOT NULL,
    role VARCHAR(20) NOT NULL DEFAULT 'user' CHECK (role IN ('admin', 'user')),
    xp INTEGER NOT NULL DEFAULT 0,
    streak INTEGER NOT NULL DEFAULT 0,
    words_mastered INTEGER NOT NULL DEFAULT 0,
    daily_xp INTEGER NOT NULL DEFAULT 0,
    daily_xp_date DATE DEFAULT NULL,
    last_xp_at TIMESTAMPTZ DEFAULT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_login_at TIMESTAMPTZ DEFAULT NULL
);

ALTER TABLE users ADD COLUMN IF NOT EXISTS xp INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS streak INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS words_mastered INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS daily_xp INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS daily_xp_date DATE DEFAULT NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_xp_at TIMESTAMPTZ DEFAULT NULL;

CREATE INDEX IF NOT EXISTS users_xp_idx
    ON users (xp DESC);

CREATE UNIQUE INDEX IF NOT EXISTS users_username_unique_idx
    ON users (LOWER(username));

CREATE UNIQUE INDEX IF NOT EXISTS users_email_unique_idx
    ON users (LOWER(email))
    WHERE email IS NOT NULL AND email <> '';

CREATE TABLE IF NOT EXISTS vocab (
    id SERIAL PRIMARY KEY,
    word VARCHAR(120) NOT NULL,
    pos VARCHAR(30) NOT NULL DEFAULT 'n',
    ipa VARCHAR(120) NOT NULL DEFAULT '',
    meaning TEXT NOT NULL,
    example TEXT NOT NULL DEFAULT '',
    examples JSONB NOT NULL DEFAULT '[]'::jsonb,
    level VARCHAR(20) NOT NULL CHECK (level IN ('500-600', '600-700', '700-800', '800-900')),
    topic VARCHAR(32) NOT NULL DEFAULT 'office',
    image_url TEXT DEFAULT NULL,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE vocab ADD COLUMN IF NOT EXISTS created_by INTEGER REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE vocab ADD COLUMN IF NOT EXISTS examples JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE vocab ADD COLUMN IF NOT EXISTS topic VARCHAR(32) NOT NULL DEFAULT 'office';

-- Tránh trùng từ trong cùng mốc điểm (không phân biệt hoa/thường)
CREATE UNIQUE INDEX IF NOT EXISTS vocab_word_level_unique_idx
    ON vocab (LOWER(word), level);

CREATE INDEX IF NOT EXISTS vocab_level_idx ON vocab (level);
CREATE INDEX IF NOT EXISTS vocab_topic_idx ON vocab (topic);

-- Bảng lưu lịch sử các phiên học 40 từ để ôn lại và tránh trùng lặp
CREATE TABLE IF NOT EXISTS study_sessions (
    id SERIAL PRIMARY KEY,
    user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
    title VARCHAR(160) NOT NULL,
    band VARCHAR(20) NOT NULL CHECK (band IN ('500-600', '600-700', '700-800', '800-900')),
    word_ids INTEGER[] NOT NULL,
    word_count INTEGER NOT NULL DEFAULT 0,
    best_score INTEGER DEFAULT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE study_sessions ADD COLUMN IF NOT EXISTS user_id INTEGER REFERENCES users(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS study_sessions_band_created_idx
    ON study_sessions (band, created_at DESC);

CREATE INDEX IF NOT EXISTS study_sessions_user_idx
    ON study_sessions (user_id, created_at DESC);

-- Bảng theo dõi người dùng trực tuyến realtime (tương thích cả Vercel Serverless & Local)
CREATE TABLE IF NOT EXISTS user_presence (
    session_key VARCHAR(120) PRIMARY KEY,
    user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
    username VARCHAR(100) NOT NULL,
    display_name VARCHAR(120) NOT NULL DEFAULT '',
    role VARCHAR(20) NOT NULL DEFAULT 'guest',
    current_view VARCHAR(40) NOT NULL DEFAULT 'study',
    current_band VARCHAR(20) NOT NULL DEFAULT '500-600',
    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS user_presence_last_seen_idx
    ON user_presence (last_seen_at DESC);


-- Bảng góp ý / phản hồi từ người dùng gửi cho Admin
CREATE TABLE IF NOT EXISTS feedback (
    id SERIAL PRIMARY KEY,
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    username VARCHAR(100) NOT NULL DEFAULT 'Khách',
    display_name VARCHAR(120) NOT NULL DEFAULT '',
    category VARCHAR(30) NOT NULL DEFAULT 'feature' CHECK (category IN ('bug', 'feature', 'vocab', 'other')),
    rating SMALLINT NOT NULL DEFAULT 5 CHECK (rating >= 1 AND rating <= 5),
    message TEXT NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'resolved')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS feedback_status_created_idx
    ON feedback (status, created_at DESC);

-- Bảng đồng bộ trạng thái học tập của người dùng (progress, SRS, lỗi sai, ghi chú, nhật ký)
CREATE TABLE IF NOT EXISTS user_learning_state (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    progress JSONB NOT NULL DEFAULT '{}'::jsonb,
    srs_schedule JSONB NOT NULL DEFAULT '{}'::jsonb,
    wrong_words JSONB NOT NULL DEFAULT '{}'::jsonb,
    starred_ids INTEGER[] NOT NULL DEFAULT '{}',
    skipped_ids INTEGER[] NOT NULL DEFAULT '{}',
    notes JSONB NOT NULL DEFAULT '{}'::jsonb,
    daily_log JSONB NOT NULL DEFAULT '{}'::jsonb,
    study_plan JSONB NOT NULL DEFAULT '{}'::jsonb,
    daily_missions JSONB NOT NULL DEFAULT '{}'::jsonb,
    badges JSONB NOT NULL DEFAULT '{}'::jsonb,
    streak_freeze JSONB NOT NULL DEFAULT '{}'::jsonb,
    custom_decks JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE user_learning_state ADD COLUMN IF NOT EXISTS study_plan JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE user_learning_state ADD COLUMN IF NOT EXISTS daily_missions JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE user_learning_state ADD COLUMN IF NOT EXISTS badges JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE user_learning_state ADD COLUMN IF NOT EXISTS streak_freeze JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE user_learning_state ADD COLUMN IF NOT EXISTS custom_decks JSONB NOT NULL DEFAULT '{}'::jsonb;

-- Metadata hệ thống (ví dụ: theo dõi số lượng từ seed để không tự seed lại khi Admin xóa từ)
CREATE TABLE IF NOT EXISTS app_meta (
    key VARCHAR(80) PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
