import { query } from '../config/db.js';
import { getStoredFileBuffer } from '../storage/pgStorageService.js';
import { extractDocumentText } from '../utils/textExtractor.js';
import { indexDocumentChunks } from '../ai/documentRetrieval.js';

export async function saveDownloadedNoteAndIndex({
  userId,
  sourceKind = 'post',
  sourceId = null,
  postId = null,
  mediaId = null,
  classroomId = null,
  title,
  fileKey,
  fileName,
  mimeType = 'application/pdf',
  mediaType = 'pdf',
  fileSize = 0,
  subject = '',
  fallbackText = '',
}) {
  if (!userId || !fileKey) return null;

  let extractedText = '';

  const objRes = await query(
    'SELECT id, extracted_text FROM uploaded_objects WHERE file_key = $1 LIMIT 1',
    [fileKey]
  );
  if (objRes.rowCount > 0 && objRes.rows[0].extracted_text) {
    extractedText = objRes.rows[0].extracted_text;
  }

  if (!extractedText && sourceId) {
    const chunkRes = await query(
      'SELECT content FROM note_chunks WHERE source_id = $1 ORDER BY chunk_index ASC LIMIT 80',
      [sourceId]
    );
    if (chunkRes.rowCount > 0) {
      extractedText = chunkRes.rows.map((r) => r.content).join('\n\n');
    }
  }

  if (
    !extractedText &&
    (mimeType === 'application/pdf' ||
      mimeType.includes('wordprocessingml') ||
      mimeType.startsWith('text/'))
  ) {
    try {
      const buffer = await getStoredFileBuffer(fileKey);
      if (buffer) {
        const extraction = await extractDocumentText({ buffer, mimeType, fileName });
        if (extraction.extracted && extraction.text) {
          extractedText = extraction.text;
        }
      }
    } catch {
      // Non-fatal: fallback metadata text will still be indexed if available
    }
  }

  const combinedText = [
    title ? `Title: ${title}` : '',
    subject ? `Subject: ${subject}` : '',
    extractedText || fallbackText || '',
  ]
    .filter(Boolean)
    .join('\n\n')
    .trim();

  const savedRes = await query(
    `INSERT INTO downloaded_notes (
       user_id, source_kind, source_id, post_id, media_id, classroom_id,
       title, file_key, file_name, mime_type, media_type, file_size, subject,
       extracted_text, ai_indexed, downloaded_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, FALSE, NOW())
     ON CONFLICT (user_id, file_key)
     DO UPDATE SET
       title = EXCLUDED.title,
       subject = CASE WHEN EXCLUDED.subject <> '' THEN EXCLUDED.subject ELSE downloaded_notes.subject END,
       extracted_text = CASE
         WHEN EXCLUDED.extracted_text <> ''
         THEN EXCLUDED.extracted_text
         ELSE downloaded_notes.extracted_text
       END,
       downloaded_at = NOW()
     RETURNING *`,
    [
      userId,
      sourceKind,
      sourceId,
      postId,
      mediaId,
      classroomId,
      (title || fileName || 'Downloaded Note').slice(0, 255),
      fileKey,
      (fileName || 'note').slice(0, 255),
      mimeType || 'application/octet-stream',
      mediaType || 'pdf',
      Number(fileSize) || 0,
      (subject || '').slice(0, 120),
      combinedText,
    ]
  );

  const note = savedRes.rows[0];
  let aiIndexed = Boolean(note.ai_indexed);

  if (combinedText) {
    const chunks = await indexDocumentChunks({
      ownerId: userId,
      sourceType: 'user_document',
      sourceId: note.id,
      text: combinedText,
      sectionTitle: note.title || note.file_name,
    });
    if (chunks > 0) {
      await query('UPDATE downloaded_notes SET ai_indexed = TRUE WHERE id = $1', [note.id]);
      aiIndexed = true;
    }
  }

  return { ...note, ai_indexed: aiIndexed };
}
