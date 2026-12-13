import { z } from 'zod';
import { query, withTransaction } from '../config/db.js';
import {
  assembleChunksToStoredFile,
  buildContentDisposition,
  buildFileAccessUrl,
  buildObjectKey,
  deleteChunksForObject,
  deleteStoredFileByKey,
  getMaxUploadBytes,
  getStoredFileBuffer,
  getStoredFileByObjectOrId,
  getStoredFileMeta,
  saveBinaryChunk,
  saveBinaryFile,
  validateUploadSpec,
  verifyFileAccessToken,
} from '../storage/pgStorageService.js';
import { extractDocumentText } from '../utils/textExtractor.js';
import { indexDocumentChunks } from '../ai/documentRetrieval.js';
import { asyncHandler, badRequest, forbidden, notFound } from '../utils/errors.js';

export const presignUploadSchema = z.object({
  category: z.enum([
    'profile-images',
    'post-images',
    'post-documents',
    'classroom-materials',
    'assignment-submissions',
    'chat-attachments',
    'community-files',
    'ai-documents',
  ]),
  fileName: z.string().trim().min(1).max(255),
  mimeType: z.string().trim().min(3).max(120),
  fileSize: z.number().int().positive(),
  visibility: z.enum(['public', 'private']).optional().default('private'),
  scopeType: z.string().trim().max(40).optional().nullable(),
  scopeId: z.string().uuid().optional().nullable(),
});

export const completeUploadSchema = z.object({
  objectId: z.string().uuid(),
  indexForAi: z.boolean().optional().default(false),
  rawTextOverride: z.string().max(100000).optional(),
});

async function verifyScopeUploadPermission(userId, category, scopeId) {
  if (!scopeId) return;
  if (category === 'classroom-materials' || category === 'assignment-submissions') {
    const res = await query(
      'SELECT role FROM classroom_members WHERE classroom_id = $1 AND user_id = $2',
      [scopeId, userId]
    );
    if (res.rowCount === 0) {
      throw forbidden('You must be a classroom member to upload files to this classroom');
    }
  } else if (category === 'community-files') {
    const res = await query(
      'SELECT role, is_muted FROM community_members WHERE community_id = $1 AND user_id = $2',
      [scopeId, userId]
    );
    if (res.rowCount === 0 || res.rows[0].is_muted) {
      throw forbidden('You do not have permission to upload files to this community');
    }
  } else if (category === 'chat-attachments') {
    const res = await query(
      'SELECT 1 FROM conversation_members WHERE conversation_id = $1 AND user_id = $2',
      [scopeId, userId]
    );
    if (res.rowCount === 0) {
      throw forbidden('You are not a member of this conversation');
    }
  }
}

export async function canAccessObject(user, obj) {
  if (obj.status === 'deleted') return false;
  if (
    obj.visibility === 'public' &&
    (obj.category === 'profile-images' || obj.category === 'post-images' || obj.category === 'post-documents')
  ) {
    return true;
  }
  if (!user) return false;
  if (obj.owner_id === user.id || user.roles?.includes('platform_admin')) return true;

  if (obj.category === 'classroom-materials' || obj.category === 'assignment-submissions') {
    if (!obj.scope_id) return false;
    const mem = await query(
      'SELECT role FROM classroom_members WHERE classroom_id = $1 AND user_id = $2',
      [obj.scope_id, user.id]
    );
    if (mem.rowCount === 0) return false;
    const teacherOnlyCheck = await query(
      `SELECT is_teacher_only FROM classroom_materials
       WHERE classroom_id = $1 AND attachments::text LIKE $2 LIMIT 1`,
      [obj.scope_id, `%${obj.file_key}%`]
    );
    if (teacherOnlyCheck.rows[0]?.is_teacher_only && !['owner', 'admin'].includes(mem.rows[0].role)) {
      return false;
    }
    return true;
  }

  if (obj.category === 'community-files' && obj.scope_id) {
    const mem = await query(
      'SELECT 1 FROM community_members WHERE community_id = $1 AND user_id = $2',
      [obj.scope_id, user.id]
    );
    return mem.rowCount > 0;
  }

  if (obj.category === 'chat-attachments' && obj.scope_id) {
    const mem = await query(
      'SELECT 1 FROM conversation_members WHERE conversation_id = $1 AND user_id = $2',
      [obj.scope_id, user.id]
    );
    return mem.rowCount > 0;
  }

  if (obj.category === 'post-images' || obj.category === 'post-documents') {
    const postRes = await query(
      `SELECT p.visibility, p.author_id FROM post_media pm
       JOIN posts p ON p.id = pm.post_id
       WHERE pm.file_key = $1 AND p.is_removed = FALSE LIMIT 1`,
      [obj.file_key]
    );
    if (postRes.rowCount > 0) {
      const p = postRes.rows[0];
      if (p.visibility === 'public') return true;
      if (p.visibility === 'followers') {
        const fol = await query(
          'SELECT 1 FROM follows WHERE follower_id = $1 AND following_id = $2',
          [user.id, p.author_id]
        );
        return fol.rowCount > 0;
      }
    }
  }

  return false;
}

async function runOptionalAiExtraction({ obj, buffer, indexForAi, rawTextOverride, userId }) {
  let extractionResult = { extracted: false, text: '', ocrPerformed: false };
  if (rawTextOverride) {
    extractionResult = { extracted: true, text: rawTextOverride, ocrPerformed: false };
  } else if (
    indexForAi &&
    (obj.mime_type === 'application/pdf' ||
      obj.mime_type.includes('wordprocessingml') ||
      obj.mime_type.startsWith('text/'))
  ) {
    try {
      const fileBuffer = buffer || (await getStoredFileBuffer(obj.file_key));
      if (fileBuffer) {
        extractionResult = await extractDocumentText({
          buffer: fileBuffer,
          mimeType: obj.mime_type,
          fileName: obj.original_name,
        });
      }
    } catch {
      extractionResult = { extracted: false, text: '', ocrPerformed: false };
    }
  } else if (indexForAi && obj.mime_type.startsWith('image/')) {
    extractionResult = await extractDocumentText({
      buffer: Buffer.alloc(0),
      mimeType: obj.mime_type,
      fileName: obj.original_name,
    });
  }

  await query(
    `UPDATE uploaded_objects
     SET status = 'verified',
         extracted_text = COALESCE($1, extracted_text),
         updated_at = NOW()
     WHERE id = $2`,
    [extractionResult.text || null, obj.id]
  );

  let chunksIndexed = 0;
  if (indexForAi && extractionResult.extracted && extractionResult.text) {
    chunksIndexed = await indexDocumentChunks({
      ownerId: userId,
      sourceType: 'user_document',
      sourceId: obj.id,
      text: extractionResult.text.slice(0, 500000),
      sectionTitle: obj.original_name,
    });
  }

  return { extractionResult, chunksIndexed };
}

export const presignUpload = asyncHandler(async (req, res) => {
  const data = req.validatedBody;
  const spec = validateUploadSpec(data);
  await verifyScopeUploadPermission(req.user.id, data.category, data.scopeId);

  const fileKey = buildObjectKey(data.category, req.user.id, spec.ext);

  const inserted = await query(
    `INSERT INTO uploaded_objects (
      owner_id, category, file_key, original_name, mime_type, file_size,
      visibility, scope_type, scope_id, status
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'pending')
    RETURNING id, file_key, original_name, mime_type, file_size, category, visibility`,
    [
      req.user.id,
      data.category,
      fileKey,
      spec.sanitizedName,
      data.mimeType,
      data.fileSize,
      data.visibility,
      data.scopeType || null,
      data.scopeId || null,
    ]
  );

  const obj = inserted.rows[0];

  res.status(201).json({
    uploadUrl: `/api/uploads/binary/${obj.id}`,
    object: {
      ...obj,
      mediaType: spec.mediaType,
    },
  });
});

export const uploadBinaryContent = asyncHandler(async (req, res) => {
  const { objectId } = req.params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(objectId)) {
    throw badRequest('Invalid upload object ID', 'INVALID_IDENTIFIER');
  }

  const objRes = await query(
    'SELECT * FROM uploaded_objects WHERE id = $1 AND owner_id = $2 AND status <> $3',
    [objectId, req.user.id, 'deleted']
  );
  if (objRes.rowCount === 0) {
    throw notFound('Upload record not found', 'UPLOAD_NOT_FOUND');
  }
  const obj = objRes.rows[0];

  const buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
  if (buffer.length === 0) {
    throw badRequest('Uploaded file binary payload is empty', 'EMPTY_FILE');
  }

  const maxBytes = getMaxUploadBytes(obj.mime_type.startsWith('image/'));
  const hasChunkParam = req.query.chunkIndex !== undefined;

  if (hasChunkParam) {
    const chunkIndex = Number(req.query.chunkIndex);
    const totalChunks = Number(req.query.totalChunks || 1);
    if (
      !Number.isInteger(chunkIndex) ||
      chunkIndex < 0 ||
      !Number.isInteger(totalChunks) ||
      totalChunks < 1 ||
      chunkIndex >= totalChunks
    ) {
      throw badRequest('Invalid chunk parameters', 'INVALID_CHUNK');
    }

    const { chunkCount, totalBytes } = await saveBinaryChunk({
      objectId: obj.id,
      chunkIndex,
      buffer,
    });

    if (totalBytes > maxBytes) {
      await deleteChunksForObject(obj.id);
      throw badRequest(
        `File exceeds configured ${Math.round((maxBytes / (1024 * 1024)) * 10) / 10} MB limit`,
        'FILE_TOO_LARGE'
      );
    }

    let assembledSize = totalBytes;
    if (chunkCount >= totalChunks) {
      const assembled = await assembleChunksToStoredFile({
        userId: req.user.id,
        objectId: obj.id,
        fileKey: obj.file_key,
        originalName: obj.original_name,
        mimeType: obj.mime_type,
      });
      if (assembled) {
        assembledSize = assembled.file_size;
        await query(
          'UPDATE uploaded_objects SET file_size = $1, updated_at = NOW() WHERE id = $2',
          [assembledSize, obj.id]
        );
      }
    }

    return res.json({
      uploaded: chunkCount >= totalChunks,
      chunkUploaded: true,
      chunkIndex,
      chunkCount,
      totalChunks,
      objectId: obj.id,
      fileKey: obj.file_key,
      fileSize: assembledSize,
    });
  }

  if (buffer.length > maxBytes) {
    throw badRequest(
      `File exceeds configured ${Math.round((maxBytes / (1024 * 1024)) * 10) / 10} MB limit`,
      'FILE_TOO_LARGE'
    );
  }

  await saveBinaryFile({
    userId: req.user.id,
    objectId: obj.id,
    fileKey: obj.file_key,
    originalName: obj.original_name,
    mimeType: obj.mime_type,
    buffer,
  });

  await query(
    'UPDATE uploaded_objects SET file_size = $1, updated_at = NOW() WHERE id = $2',
    [buffer.length, obj.id]
  );

  res.json({
    uploaded: true,
    objectId: obj.id,
    fileKey: obj.file_key,
    fileSize: buffer.length,
  });
});

export const directUpload = asyncHandler(async (req, res) => {
  let category;
  let fileName;
  let mimeType;
  let visibility;
  let scopeType;
  let scopeId;
  let indexForAi;
  let buffer;

  if (Buffer.isBuffer(req.body)) {
    buffer = req.body;
    category = String(req.headers['x-category'] || 'post-documents');
    fileName = String(req.headers['x-file-name'] || 'upload.bin');
    mimeType = String(req.headers['content-type'] || 'application/octet-stream').split(';')[0].trim();
    visibility = String(req.headers['x-visibility'] || 'private');
    scopeType = req.headers['x-scope-type'] ? String(req.headers['x-scope-type']) : null;
    scopeId = req.headers['x-scope-id'] ? String(req.headers['x-scope-id']) : null;
    indexForAi = req.headers['x-index-for-ai'] === 'true';
  } else {
    const body = req.body || {};
    category = body.category || 'post-documents';
    fileName = body.fileName || 'upload.bin';
    mimeType = body.mimeType || 'application/octet-stream';
    visibility = body.visibility || 'private';
    scopeType = body.scopeType || null;
    scopeId = body.scopeId || null;
    indexForAi = Boolean(body.indexForAi);
    buffer = body.dataBase64 ? Buffer.from(String(body.dataBase64), 'base64') : Buffer.alloc(0);
  }

  if (!buffer || buffer.length === 0) {
    throw badRequest('File content is required', 'EMPTY_FILE');
  }

  const spec = validateUploadSpec({
    category,
    mimeType,
    fileSize: buffer.length,
    fileName,
  });
  await verifyScopeUploadPermission(req.user.id, category, scopeId);

  const fileKey = buildObjectKey(category, req.user.id, spec.ext);
  const vis = visibility === 'public' ? 'public' : 'private';

  const obj = await withTransaction(async (client) => {
    const ins = await client.query(
      `INSERT INTO uploaded_objects (
        owner_id, category, file_key, original_name, mime_type, file_size,
        visibility, scope_type, scope_id, status
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'verified')
      RETURNING *`,
      [req.user.id, category, fileKey, spec.sanitizedName, mimeType, buffer.length, vis, scopeType, scopeId]
    );
    const createdObj = ins.rows[0];
    await client.query(
      `INSERT INTO stored_files (user_id, object_id, file_key, original_filename, mime_type, file_size, file_data)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [req.user.id, createdObj.id, fileKey, spec.sanitizedName, mimeType, buffer.length, buffer]
    );
    return createdObj;
  });

  const { extractionResult, chunksIndexed } = await runOptionalAiExtraction({
    obj,
    buffer,
    indexForAi,
    userId: req.user.id,
  });

  res.status(201).json({
    verified: true,
    objectId: obj.id,
    fileKey: obj.file_key,
    fileName: obj.original_name,
    mimeType: obj.mime_type,
    mediaType: spec.mediaType,
    fileSize: obj.file_size,
    url: buildFileAccessUrl(obj.id, { userId: req.user.id }),
    textExtracted: extractionResult.extracted,
    ocrPerformed: Boolean(extractionResult.ocrPerformed),
    extractionMessage: extractionResult.reason || extractionResult.error || null,
    chunksIndexed,
  });
});

export const completeUpload = asyncHandler(async (req, res) => {
  const { objectId, indexForAi, rawTextOverride } = req.validatedBody;

  const objRes = await query('SELECT * FROM uploaded_objects WHERE id = $1 AND owner_id = $2', [
    objectId,
    req.user.id,
  ]);
  if (objRes.rowCount === 0) {
    throw notFound('Upload record not found', 'UPLOAD_NOT_FOUND');
  }

  const obj = objRes.rows[0];
  let storedMeta = await getStoredFileMeta(obj.file_key);
  if (!storedMeta) {
    const assembled = await assembleChunksToStoredFile({
      userId: req.user.id,
      objectId: obj.id,
      fileKey: obj.file_key,
      originalName: obj.original_name,
      mimeType: obj.mime_type,
    });
    if (assembled) {
      await query('UPDATE uploaded_objects SET file_size = $1, updated_at = NOW() WHERE id = $2', [
        assembled.file_size,
        obj.id,
      ]);
      storedMeta = await getStoredFileMeta(obj.file_key);
    }
  }
  if (!storedMeta) {
    throw badRequest('Uploaded file was not found in PostgreSQL storage', 'UPLOAD_INCOMPLETE');
  }

  const { extractionResult, chunksIndexed } = await runOptionalAiExtraction({
    obj,
    indexForAi,
    rawTextOverride,
    userId: req.user.id,
  });

  res.json({
    verified: true,
    objectId: obj.id,
    fileKey: obj.file_key,
    fileSize: Number(storedMeta.file_size) || obj.file_size,
    textExtracted: extractionResult.extracted,
    ocrPerformed: Boolean(extractionResult.ocrPerformed),
    extractionMessage: extractionResult.reason || extractionResult.error || null,
    chunksIndexed,
  });
});

async function findObjectByIdOrKey(id) {
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
  const objRes = await query(
    isUuid
      ? 'SELECT * FROM uploaded_objects WHERE id = $1'
      : 'SELECT * FROM uploaded_objects WHERE file_key = $1',
    [id]
  );
  return objRes.rows[0] || null;
}

export const getSignedAccessUrl = asyncHandler(async (req, res) => {
  const id = req.params.id || String(req.query.id || '');
  if (!id) throw badRequest('File ID or key is required');
  const asAttachment = req.query.download === '1' || req.query.download === 'true';

  const obj = await findObjectByIdOrKey(id);
  if (!obj) {
    throw notFound('File record not found', 'FILE_NOT_FOUND');
  }

  const allowed = await canAccessObject(req.user, obj);
  if (!allowed) {
    throw forbidden('You do not have permission to access this file', 'FILE_ACCESS_DENIED');
  }

  const stored = await getStoredFileMeta(obj.file_key);
  if (!stored) {
    throw notFound('File binary data not found in storage', 'FILE_NOT_FOUND');
  }

  const url = buildFileAccessUrl(obj.id, {
    userId: req.user?.id || null,
    asAttachment,
  });

  res.json({
    url,
    fileName: obj.original_name,
    mimeType: obj.mime_type,
    fileSize: Number(stored.file_size || obj.file_size),
  });
});

export const streamStoredFile = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!id) throw badRequest('File ID is required');
  const asAttachment = req.query.download === '1' || req.query.download === 'true';
  const tokenParam = typeof req.query.token === 'string' ? req.query.token : '';

  const obj = await findObjectByIdOrKey(id);
  if (!obj || obj.status === 'deleted') {
    throw notFound('File record not found', 'FILE_NOT_FOUND');
  }

  let authorized = false;
  if (tokenParam) {
    try {
      verifyFileAccessToken(tokenParam, obj.id);
      authorized = true;
    } catch {
      authorized = false;
    }
  }
  if (!authorized) {
    authorized = await canAccessObject(req.user, obj);
  }
  if (!authorized) {
    throw forbidden('You do not have permission to access this file', 'FILE_ACCESS_DENIED');
  }

  const stored = await getStoredFileByObjectOrId(obj.id);
  if (!stored) {
    throw notFound('File binary data not found', 'FILE_NOT_FOUND');
  }

  const buf = Buffer.isBuffer(stored.file_data) ? stored.file_data : Buffer.from(stored.file_data);
  const totalLen = buf.length;
  const contentType = obj.mime_type || stored.mime_type || 'application/octet-stream';

  res.setHeader('Content-Type', contentType);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Content-Disposition', buildContentDisposition(obj.original_name, asAttachment));
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader(
    'Cache-Control',
    obj.visibility === 'public' ? 'public, max-age=3600' : 'private, no-store'
  );

  const rangeHeader = req.headers.range;
  if (rangeHeader && /^bytes=\d*-\d*$/i.test(rangeHeader.trim())) {
    const [rawStart, rawEnd] = rangeHeader.replace(/bytes=/i, '').split('-');
    const start = rawStart ? Number(rawStart) : 0;
    const end = rawEnd ? Math.min(Number(rawEnd), totalLen - 1) : totalLen - 1;
    if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= totalLen) {
      res.status(416).setHeader('Content-Range', `bytes */${totalLen}`);
      return res.end();
    }
    const slice = buf.subarray(start, end + 1);
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${totalLen}`);
    res.setHeader('Content-Length', String(slice.length));
    return res.end(slice);
  }

  res.setHeader('Content-Length', String(totalLen));
  const streamChunkBytes = 1024 * 1024;
  if (totalLen <= streamChunkBytes) {
    return res.send(buf);
  }

  for (let offset = 0; offset < totalLen; offset += streamChunkBytes) {
    res.write(buf.subarray(offset, Math.min(offset + streamChunkBytes, totalLen)));
  }
  return res.end();
});

export const deleteUpload = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const objRes = await query('SELECT * FROM uploaded_objects WHERE id = $1', [id]);
  if (objRes.rowCount === 0) {
    throw notFound('File record not found', 'FILE_NOT_FOUND');
  }

  const obj = objRes.rows[0];
  if (obj.owner_id !== req.user.id && !req.user.roles?.includes('platform_admin')) {
    throw forbidden('You can only delete your own uploaded files');
  }

  await deleteChunksForObject(obj.id);
  await deleteStoredFileByKey(obj.file_key);
  await query(`UPDATE uploaded_objects SET status = 'deleted', updated_at = NOW() WHERE id = $1`, [
    obj.id,
  ]);
  await query('DELETE FROM note_chunks WHERE source_id = $1', [obj.id]);

  res.json({ deleted: true });
});
