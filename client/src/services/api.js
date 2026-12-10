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

  const presign = await apiRequest('/uploads/presign', {
    method: 'POST',
    body: {
      category,
      fileName: processedFile.name,
      mimeType: processedFile.type || 'application/octet-stream',
      fileSize: processedFile.size,
      visibility,
      scopeType,
      scopeId,
    },
  });

  const uploadHeaders = {
    'Content-Type': processedFile.type || 'application/octet-stream',
  };
  if (accessToken) {
    uploadHeaders.Authorization = `Bearer ${accessToken}`;
  }

  const uploadTarget = presign.uploadUrl.startsWith('http')
    ? presign.uploadUrl
    : API_BASE.startsWith('http')
    ? `${API_BASE.replace(/\/api\/?$/, '')}${presign.uploadUrl}`
    : presign.uploadUrl;

  const putRes = await fetch(uploadTarget, {
    method: 'PUT',
    headers: uploadHeaders,
    credentials: 'include',
    body: processedFile,
  });

  if (!putRes.ok) {
    const errPayload = await putRes.json().catch(() => ({}));
    throw new Error(errPayload?.error?.message || 'File upload to PostgreSQL storage failed.');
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
