import jwt from 'jsonwebtoken';
import { v4 as uuidv4 } from 'uuid';
import { query } from '../config/db.js';
import { env } from '../config/env.js';
import { badRequest } from '../utils/errors.js';

export const ALLOWED_CATEGORIES = new Set([
  'profile-images',
  'post-images',
  'post-documents',
  'classroom-materials',
  'assignment-submissions',
  'chat-attachments',
  'community-files',
  'ai-documents',
]);

const IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const DOC_MIMES = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/plain',
  'text/markdown',
]);

const EXT_BY_MIME = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
  'application/msword': 'doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.ms-powerpoint': 'ppt',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
  'text/plain': 'txt',
  'text/markdown': 'md',
};

export function getMaxUploadBytes(isImage = false) {
  const imageMb = Number(process.env.MAX_IMAGE_SIZE_MB || 4);
  const fileMb = Number(process.env.MAX_FILE_SIZE_MB || 4);
  const mb = isImage ? imageMb : fileMb;
  const safeMb = Number.isFinite(mb) && mb > 0 ? mb : 4;
  return Math.round(safeMb * 1024 * 1024);
}

export function sanitizeFilename(fileName) {
  const base = String(fileName || 'file')
    .replace(/[/\\]+/g, '_')
    .replace(/\.\.+/g, '.')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/^_+/, '')
    .slice(0, 120);
  return base || 'file';
}

export function validateUploadSpec({ category, mimeType, fileSize, fileName }) {
  if (!ALLOWED_CATEGORIES.has(category)) {
    throw badRequest('Invalid upload category', 'INVALID_CATEGORY');
  }

  const isImage = IMAGE_MIMES.has(mimeType);
  const isDoc = DOC_MIMES.has(mimeType);
  if (!isImage && !isDoc) {
    throw badRequest(`Unsupported file type: ${mimeType}`, 'UNSUPPORTED_FILE_TYPE');
  }

  if ((category === 'profile-images' || category === 'post-images') && !isImage) {
    throw badRequest('Only JPEG, PNG, and WebP images are allowed for this upload category', 'INVALID_FILE_TYPE');
  }

  if (category === 'post-documents' && !isDoc) {
    throw badRequest('Only PDF and DOC/DOCX documents are allowed for document uploads', 'INVALID_FILE_TYPE');
  }

  const maxBytes = getMaxUploadBytes(isImage);
  if (!Number.isFinite(fileSize) || fileSize <= 0 || fileSize > maxBytes) {
    throw badRequest(
      `File size must be between 1 byte and ${Math.round((maxBytes / (1024 * 1024)) * 10) / 10} MB`,
      'FILE_TOO_LARGE'
    );
  }

  return {
    mediaType: isImage ? 'image' : mimeType === 'application/pdf' ? 'pdf' : 'doc',
    ext: EXT_BY_MIME[mimeType] || 'bin',
    sanitizedName: sanitizeFilename(fileName),
  };
}

export function buildObjectKey(category, userId, ext) {
  return `${category}/${userId}/${uuidv4()}.${ext}`;
}

export function buildContentDisposition(fileName, asAttachment = false) {
  const safe = sanitizeFilename(fileName).replace(/["\r\n]/g, '_');
  const encoded = encodeURIComponent(safe);
  const disposition = asAttachment ? 'attachment' : 'inline';
  return `${disposition}; filename="${safe}"; filename*=UTF-8''${encoded}`;
}

export function signFileAccessToken({ fileId, userId = null, expiresIn = '15m' }) {
  return jwt.sign({ purpose: 'file_access', fileId, sub: userId || null }, env.jwtAccessSecret, {
    expiresIn,
  });
}

export function verifyFileAccessToken(token, expectedFileId) {
  const payload = jwt.verify(token, env.jwtAccessSecret);
  if (payload?.purpose !== 'file_access' || payload?.fileId !== expectedFileId) {
    throw new Error('Invalid file access token');
  }
  return payload;
}

export function buildFileAccessUrl(objectId, { userId = null, asAttachment = false } = {}) {
  const token = signFileAccessToken({ fileId: objectId, userId });
  const params = new URLSearchParams({ token });
  if (asAttachment) params.set('download', '1');
  return `/api/uploads/file/${objectId}?${params.toString()}`;
}

export async function saveBinaryFile({
  userId,
  objectId,
  fileKey,
  originalName,
  mimeType,
  buffer,
}) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw badRequest('Uploaded file payload is empty', 'EMPTY_FILE');
  }

  const res = await query(
    `INSERT INTO stored_files (user_id, object_id, file_key, original_filename, mime_type, file_size, file_data)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (file_key)
     DO UPDATE SET
       original_filename = EXCLUDED.original_filename,
       mime_type = EXCLUDED.mime_type,
       file_size = EXCLUDED.file_size,
       file_data = EXCLUDED.file_data
     RETURNING id, object_id, file_key, original_filename, mime_type, file_size, created_at`,
    [userId, objectId, fileKey, sanitizeFilename(originalName), mimeType, buffer.length, buffer]
  );

  return res.rows[0];
}

export async function getStoredFileMeta(fileKey) {
  const res = await query(
    `SELECT id, user_id, object_id, file_key, original_filename, mime_type, file_size, created_at
     FROM stored_files
     WHERE file_key = $1
     LIMIT 1`,
    [fileKey]
  );
  return res.rows[0] || null;
}

export async function getStoredFileBuffer(fileKey) {
  const res = await query(
    `SELECT file_data, mime_type, file_size, original_filename
     FROM stored_files
     WHERE file_key = $1
     LIMIT 1`,
    [fileKey]
  );
  if (res.rowCount === 0) return null;
  const row = res.rows[0];
  return Buffer.isBuffer(row.file_data) ? row.file_data : Buffer.from(row.file_data);
}

export async function getStoredFileByObjectOrId(idOrKey) {
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idOrKey);
  const res = await query(
    isUuid
      ? `SELECT sf.id, sf.user_id, sf.object_id, sf.file_key, sf.original_filename, sf.mime_type, sf.file_size, sf.file_data, sf.created_at
         FROM stored_files sf
         WHERE sf.object_id = $1 OR sf.id = $1
         LIMIT 1`
      : `SELECT sf.id, sf.user_id, sf.object_id, sf.file_key, sf.original_filename, sf.mime_type, sf.file_size, sf.file_data, sf.created_at
         FROM stored_files sf
         WHERE sf.file_key = $1
         LIMIT 1`,
    [idOrKey]
  );
  return res.rows[0] || null;
}

export async function deleteStoredFileByKey(fileKey) {
  if (!fileKey) return false;
  const res = await query('DELETE FROM stored_files WHERE file_key = $1 RETURNING id', [fileKey]);
  return res.rowCount > 0;
}

export function extractAttachmentFileKeys(rows = [], fields = ['attachments']) {
  const keys = [];
  for (const row of rows) {
    for (const field of fields) {
      const list = Array.isArray(row?.[field]) ? row[field] : [];
      for (const item of list) {
        if (item?.fileKey) keys.push(item.fileKey);
      }
    }
  }
  return keys;
}

export async function cleanupStoredFiles(fileKeys = []) {
  const uniqueKeys = [...new Set(fileKeys.filter(Boolean))];
  for (const key of uniqueKeys) {
    await deleteStoredFileByKey(key).catch(() => {});
    await query(`UPDATE uploaded_objects SET status = 'deleted', updated_at = NOW() WHERE file_key = $1`, [
      key,
    ]).catch(() => {});
  }
}
