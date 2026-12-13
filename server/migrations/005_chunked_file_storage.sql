-- Migration 005: Chunked PostgreSQL storage for large files (up to 50 MB)

CREATE TABLE IF NOT EXISTS stored_file_chunks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  object_id UUID NOT NULL REFERENCES uploaded_objects(id) ON DELETE CASCADE,
  chunk_index INTEGER NOT NULL CHECK (chunk_index >= 0),
  chunk_size INTEGER NOT NULL CHECK (chunk_size > 0),
  chunk_data BYTEA NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (object_id, chunk_index)
);

CREATE INDEX IF NOT EXISTS idx_stored_file_chunks_object
  ON stored_file_chunks(object_id, chunk_index);
