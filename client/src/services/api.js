const API_BASE = import.meta.env.VITE_API_URL || '/api';

let accessToken = null;
let refreshPromise = null;

export function setAccessToken(token) {
  accessToken = token || null;
}

export function getAccessToken() {
  return accessToken;
}

async function refreshAccessToken() {
  if (refreshPromise) return refreshPromise;
  refreshPromise = fetch(`${API_BASE}/auth/refresh`, {
    method: 'POST',
    credentials: 'include',
  })
    .then(async (res) => {
      if (!res.ok) {
        setAccessToken(null);
        return null;
      }
      const data = await res.json();
      setAccessToken(data.accessToken);
      return data;
    })
    .catch(() => {
      setAccessToken(null);
      return null;
    })
    .finally(() => {
      refreshPromise = null;
    });
  return refreshPromise;
}

export async function apiRequest(path, options = {}) {
  const { method = 'GET', body, headers = {}, retryOnAuth = true } = options;
  const reqHeaders = { ...headers };
  if (body !== undefined && !(body instanceof FormData)) {
    reqHeaders['Content-Type'] = 'application/json';
  }
  if (accessToken) {
    reqHeaders.Authorization = `Bearer ${accessToken}`;
  }

  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers: reqHeaders,
    credentials: 'include',
    body: body instanceof FormData ? body : body !== undefined ? JSON.stringify(body) : undefined,
  });

  if (res.status === 401 && retryOnAuth && !path.startsWith('/auth/login') && !path.startsWith('/auth/refresh')) {
    const refreshed = await refreshAccessToken();
    if (refreshed?.accessToken) {
      return apiRequest(path, { ...options, retryOnAuth: false });
    }
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data?.error?.message || `Request failed (${res.status})`);
    err.status = res.status;
    err.code = data?.error?.code;
    err.details = data?.error?.details;
    throw err;
  }
  return data;
}

export async function streamApiRequest(
  path,
  { body, signal, onMeta, onDelta, onDone, onError, retryOnAuth = true } = {}
) {
  const reqHeaders = {
    'Content-Type': 'application/json',
    Accept: 'text/event-stream',
  };
  if (accessToken) {
    reqHeaders.Authorization = `Bearer ${accessToken}`;
  }

  const res = await fetch(`${API_BASE}${path}`, {
    method: 'POST',
    headers: reqHeaders,
    credentials: 'include',
    signal,
    body: JSON.stringify(body || {}),
  });

  if (res.status === 401 && retryOnAuth) {
    const refreshed = await refreshAccessToken();
    if (refreshed?.accessToken) {
      return streamApiRequest(path, {
        body,
        signal,
        onMeta,
        onDelta,
        onDone,
        onError,
        retryOnAuth: false,
      });
    }
  }

  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    const err = new Error(data?.error?.message || `Request failed (${res.status})`);
    err.status = res.status;
    err.code = data?.error?.code;
    throw err;
  }

  if (!res.body) {
    throw new Error('Streaming response body is unavailable');
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let donePayload = null;
  let streamError = null;

  const dispatchEvent = (rawBlock) => {
    let eventType = 'message';
    const dataLines = [];
    for (const line of rawBlock.split('\n')) {
      if (line.startsWith('event:')) {
        eventType = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trimStart());
      }
    }
    if (dataLines.length === 0) return;

    let parsed = null;
    try {
      parsed = JSON.parse(dataLines.join('\n'));
    } catch {
      return;
    }

    if (eventType === 'meta' && onMeta) {
      onMeta(parsed);
    } else if (eventType === 'delta' && onDelta && parsed?.delta) {
      onDelta(parsed.delta);
    } else if (eventType === 'done') {
      donePayload = parsed;
      if (onDone) onDone(parsed);
    } else if (eventType === 'error') {
      streamError = new Error(parsed?.message || 'AI request failed.');
      streamError.code = parsed?.code;
      streamError.status = parsed?.status;
      if (onError) onError(streamError);
    }
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');

      let boundary;
      while ((boundary = buffer.indexOf('\n\n')) !== -1) {
        const block = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        if (block.trim()) dispatchEvent(block);
      }
    }
    if (buffer.trim()) {
      dispatchEvent(buffer);
    }
  } finally {
    reader.releaseLock();
  }

  if (streamError) {
    throw streamError;
  }
  return donePayload;
}

/**
 * Compresses large images cleanly while preserving crisp resolution (up to 2048px)
 * so handwritten notes remain legible.
 */
export async function compressHandwrittenImage(file) {
  if (!file || !file.type.startsWith('image/')) return file;
  if (file.size <= 900 * 1024) return file;

  return new Promise((resolve) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      const maxDim = 2048;
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        const ratio = Math.min(maxDim / width, maxDim / height);
        width = Math.round(width * ratio);
        height = Math.round(height * ratio);
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, width, height);
      canvas.toBlob(
        (blob) => {
          if (!blob || blob.size >= file.size) {
            resolve(file);
            return;
          }
          resolve(new File([blob], file.name.replace(/\.[^.]+$/, '.jpg'), { type: 'image/jpeg' }));
        },
        'image/jpeg',
        0.88
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(file);
    };
    img.src = objectUrl;
  });
}

const MAX_UPLOAD_SIZE_MB = 50;
const MAX_UPLOAD_SIZE_BYTES = MAX_UPLOAD_SIZE_MB * 1024 * 1024;

const MIME_BY_EXTENSION = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  txt: 'text/plain',
  md: 'text/markdown',
};

function resolveUploadMimeType(file) {
  const raw = String(file?.type || '').trim().toLowerCase();
  if (raw === 'image/jpg') return 'image/jpeg';
  if (raw && raw !== 'application/octet-stream') return raw;
  const ext = String(file?.name || '').toLowerCase().split('.').pop();
  return MIME_BY_EXTENSION[ext] || raw || 'application/octet-stream';
}

async function putBinaryWithRetry(url, body, contentType, retryOnAuth = true, retryOnTransient = true) {
  const uploadHeaders = { 'Content-Type': contentType };
  if (accessToken) {
    uploadHeaders.Authorization = `Bearer ${accessToken}`;
  }

  let putRes;
  try {
    putRes = await fetch(url, {
      method: 'PUT',
      headers: uploadHeaders,
      credentials: 'include',
      body,
    });
  } catch (err) {
    if (retryOnTransient) {
      await new Promise((r) => setTimeout(r, 400));
      return putBinaryWithRetry(url, body, contentType, retryOnAuth, false);
    }
    throw err;
  }

  if (putRes.status === 401 && retryOnAuth) {
    const refreshed = await refreshAccessToken();
    if (refreshed?.accessToken) {
      return putBinaryWithRetry(url, body, contentType, false, retryOnTransient);
    }
  }

  if (putRes.status >= 502 && putRes.status <= 504 && retryOnTransient) {
    await new Promise((r) => setTimeout(r, 400));
    return putBinaryWithRetry(url, body, contentType, retryOnAuth, false);
  }

  return putRes;
}

export async function uploadFile(file, options = {}) {
  const {
    category = 'post-images',
    visibility = 'public',
    scopeType = null,
    scopeId = null,
    indexForAi = false,
    compressImages = true,
  } = options;

  const processedFile =
    compressImages && file.type.startsWith('image/') ? await compressHandwrittenImage(file) : file;

  if (!processedFile || processedFile.size <= 0) {
    throw new Error('Selected file is empty.');
  }
  if (processedFile.size > MAX_UPLOAD_SIZE_BYTES) {
    throw new Error(`"${processedFile.name}" exceeds the ${MAX_UPLOAD_SIZE_MB} MB upload limit.`);
  }

  const resolvedMimeType = resolveUploadMimeType(processedFile);

  const presign = await apiRequest('/uploads/presign', {
    method: 'POST',
    body: {
      category,
      fileName: processedFile.name,
      mimeType: resolvedMimeType,
      fileSize: processedFile.size,
      visibility,
      scopeType,
      scopeId,
    },
  });

  const uploadTargetBase = presign.uploadUrl.startsWith('http')
    ? presign.uploadUrl
    : API_BASE.startsWith('http')
    ? `${API_BASE.replace(/\/api\/?$/, '')}${presign.uploadUrl}`
    : presign.uploadUrl;

  const CHUNK_SIZE_BYTES = 3 * 1024 * 1024;
  if (processedFile.size <= CHUNK_SIZE_BYTES) {
    const putRes = await putBinaryWithRetry(uploadTargetBase, processedFile, resolvedMimeType);

    if (!putRes.ok) {
      const errPayload = await putRes.json().catch(() => ({}));
      throw new Error(errPayload?.error?.message || 'File upload to PostgreSQL storage failed.');
    }
    options.onProgress?.(100);
  } else {
    const totalChunks = Math.ceil(processedFile.size / CHUNK_SIZE_BYTES);
    for (let chunkIndex = 0; chunkIndex < totalChunks; chunkIndex += 1) {
      const start = chunkIndex * CHUNK_SIZE_BYTES;
      const end = Math.min(start + CHUNK_SIZE_BYTES, processedFile.size);
      const chunkBlob = processedFile.slice(start, end);
      const sep = uploadTargetBase.includes('?') ? '&' : '?';
      const chunkUrl = `${uploadTargetBase}${sep}chunkIndex=${chunkIndex}&totalChunks=${totalChunks}`;

      const putRes = await putBinaryWithRetry(chunkUrl, chunkBlob, resolvedMimeType);

      if (!putRes.ok) {
        const errPayload = await putRes.json().catch(() => ({}));
        throw new Error(errPayload?.error?.message || 'Chunked file upload failed.');
      }
      options.onProgress?.(Math.round(((chunkIndex + 1) / totalChunks) * 100));
    }
  }

  const completed = await apiRequest('/uploads/complete', {
    method: 'POST',
    body: {
      objectId: presign.object.id,
      indexForAi,
    },
  });

  return {
    objectId: presign.object.id,
    fileKey: presign.object.file_key,
    fileName: presign.object.original_name,
    mimeType: presign.object.mime_type,
    mediaType: presign.object.mediaType,
    fileSize: completed.fileSize || presign.object.file_size,
    textExtracted: completed.textExtracted,
    ocrPerformed: completed.ocrPerformed,
    extractionMessage: completed.extractionMessage,
  };
}

export async function getSignedFileUrl(idOrKey, { download = false } = {}) {
  const params = new URLSearchParams({ id: idOrKey });
  if (download) params.set('download', '1');
  const res = await apiRequest(`/uploads/access?${params.toString()}`);
  if (res?.url && res.url.startsWith('/') && API_BASE.startsWith('http')) {
    return { ...res, url: `${API_BASE.replace(/\/api\/?$/, '')}${res.url}` };
  }
  return res;
}

export { refreshAccessToken };
