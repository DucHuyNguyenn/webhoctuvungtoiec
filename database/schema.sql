-- Schema cho ứng dụng TOEIC Master Vocabulary
CREATE TABLE IF NOT EXISTS vocab (
    id SERIAL PRIMARY KEY,
    word VARCHAR(120) NOT NULL,
    pos VARCHAR(30) NOT NULL DEFAULT 'n',
    ipa VARCHAR(120) NOT NULL DEFAULT '',
    meaning TEXT NOT NULL,
    example TEXT NOT NULL DEFAULT '',
    level VARCHAR(20) NOT NULL CHECK (level IN ('500-600', '600-700', '700-800', '800-900')),
    image_url TEXT DEFAULT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Tránh trùng từ trong cùng mốc điểm (không phân biệt hoa/thường)
CREATE UNIQUE INDEX IF NOT EXISTS vocab_word_level_unique_idx
    ON vocab (LOWER(word), level);

CREATE INDEX IF NOT EXISTS vocab_level_idx ON vocab (level);


-- Bảng lưu lịch sử các phiên học 40 từ để ôn lại và tránh trùng lặp
CREATE TABLE IF NOT EXISTS study_sessions (
    id SERIAL PRIMARY KEY,
    title VARCHAR(160) NOT NULL,
    band VARCHAR(20) NOT NULL CHECK (band IN ('500-600', '600-700', '700-800', '800-900')),
    word_ids INTEGER[] NOT NULL,
    word_count INTEGER NOT NULL DEFAULT 0,
    best_score INTEGER DEFAULT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS study_sessions_band_created_idx
    ON study_sessions (band, created_at DESC);
