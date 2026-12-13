-- Migration 003: User profession, certifications, and in-app downloaded notes/PDFs for AI analysis

ALTER TABLE user_profiles
  ADD COLUMN IF NOT EXISTS profession VARCHAR(160) DEFAULT '';

ALTER TABLE user_profiles
  ADD COLUMN IF NOT EXISTS certifications JSONB NOT NULL DEFAULT '[]'::jsonb;

CREATE TABLE IF NOT EXISTS downloaded_notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  source_kind VARCHAR(40) NOT NULL DEFAULT 'post' CHECK (source_kind IN ('post', 'classroom_material', 'chat_attachment')),
  source_id UUID,
  post_id UUID REFERENCES posts(id) ON DELETE SET NULL,
  media_id UUID REFERENCES post_media(id) ON DELETE SET NULL,
  classroom_id UUID REFERENCES classrooms(id) ON DELETE SET NULL,
  title VARCHAR(255) NOT NULL,
  file_key TEXT NOT NULL,
  file_name VARCHAR(255) NOT NULL,
  mime_type VARCHAR(120) NOT NULL DEFAULT 'application/pdf',
  media_type VARCHAR(20) NOT NULL DEFAULT 'pdf',
  file_size BIGINT NOT NULL DEFAULT 0,
  subject VARCHAR(120) DEFAULT '',
  extracted_text TEXT DEFAULT '',
  ai_indexed BOOLEAN NOT NULL DEFAULT FALSE,
  downloaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, file_key)
);

CREATE INDEX IF NOT EXISTS idx_downloaded_notes_user ON downloaded_notes(user_id, downloaded_at DESC);
