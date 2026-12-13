import { query } from '../config/db.js';
import { chunkText } from '../utils/textExtractor.js';

function tokenize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2);
}

function scoreChunk(queryTokens, content) {
  if (queryTokens.length === 0) return 1;
  const lower = content.toLowerCase();
  let hits = 0;
  for (const token of queryTokens) {
    if (lower.includes(token)) {
      hits += 1;
    }
  }
  return hits / queryTokens.length;
}

export async function indexDocumentChunks({
  ownerId,
  sourceType,
  sourceId,
  classroomId = null,
  isTeacherOnly = false,
  text,
  pageNumber = 1,
  sectionTitle = '',
}) {
  await query('DELETE FROM note_chunks WHERE source_type = $1 AND source_id = $2', [
    sourceType,
    sourceId,
  ]);

  const chunks = chunkText(text, { pageNumber, sectionTitle });
  for (const chunk of chunks) {
    await query(
      `INSERT INTO note_chunks (
        owner_id, source_type, source_id, classroom_id, is_teacher_only,
        chunk_index, page_number, section_title, content
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        ownerId,
        sourceType,
        sourceId,
        classroomId,
        Boolean(isTeacherOnly),
        chunk.chunkIndex,
        chunk.pageNumber,
        chunk.sectionTitle,
        chunk.content,
      ]
    );
  }
  return chunks.length;
}

export async function retrieveAuthorizedChunks({
  userId,
  queryText,
  classroomId = null,
  sourceIds = [],
  includeTeacherOnly = false,
  limit = 6,
}) {
  let rows = [];

  if (classroomId) {
    // Verify membership before retrieving classroom chunks
    const memberRes = await query(
      'SELECT role FROM classroom_members WHERE classroom_id = $1 AND user_id = $2',
      [classroomId, userId]
    );
    if (memberRes.rowCount === 0) {
      return [];
    }
    const role = memberRes.rows[0].role;
    const allowTeacherOnly = includeTeacherOnly && (role === 'owner' || role === 'admin');

    const res = await query(
      `SELECT id, source_type, source_id, chunk_index, page_number, section_title, content, is_teacher_only
       FROM note_chunks
       WHERE classroom_id = $1
         AND ($2::boolean = TRUE OR is_teacher_only = FALSE)
       ORDER BY created_at DESC, chunk_index ASC
       LIMIT 150`,
      [classroomId, allowTeacherOnly]
    );
    rows = res.rows;
  } else if (sourceIds && sourceIds.length > 0) {
    const sourcePlaceholders = sourceIds.map((_, i) => `$${i + 2}`).join(', ');
    const res = await query(
      `SELECT nc.id, nc.source_type, nc.source_id, nc.chunk_index, nc.page_number, nc.section_title, nc.content
       FROM note_chunks nc
       LEFT JOIN posts p ON nc.source_type = 'post' AND nc.source_id = p.id
       LEFT JOIN classroom_members cm ON nc.classroom_id IS NOT NULL AND cm.classroom_id = nc.classroom_id AND cm.user_id = $1
       WHERE nc.source_id IN (${sourcePlaceholders})
         AND (
           nc.owner_id = $1
           OR (nc.source_type = 'post' AND p.visibility = 'public' AND p.is_removed = FALSE)
           OR (cm.user_id IS NOT NULL AND (nc.is_teacher_only = FALSE OR cm.role IN ('owner', 'admin')))
         )
       ORDER BY nc.chunk_index ASC
       LIMIT 150`,
      [userId, ...sourceIds]
    );
    rows = res.rows;
  } else {
    const res = await query(
      `SELECT id, source_type, source_id, chunk_index, page_number, section_title, content
       FROM note_chunks
       WHERE owner_id = $1
       ORDER BY created_at DESC, chunk_index ASC
       LIMIT 100`,
      [userId]
    );
    rows = res.rows;
  }

  const queryTokens = tokenize(queryText);
  const scored = rows
    .map((r) => ({
      ...r,
      score: scoreChunk(queryTokens, r.content),
    }))
    .sort((a, b) => b.score - a.score || a.chunk_index - b.chunk_index);

  return scored.slice(0, limit);
}
