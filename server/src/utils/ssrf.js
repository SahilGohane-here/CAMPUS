import dns from 'dns/promises';
import net from 'net';
import { AppError, badRequest } from './errors.js';

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'metadata.google.internal',
  'metadata',
]);

export function isBlockedIp(ip) {
  if (!ip) return true;
  let normalized = ip.toLowerCase();
  if (normalized.startsWith('::ffff:')) {
    normalized = normalized.slice(7);
  }

  if (net.isIPv4(normalized)) {
    const parts = normalized.split('.').map(Number);
    const [a, b] = parts;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8 private
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 private
    if (a === 192 && b === 168) return true; // 192.168.0.0/16 private
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
    if (a >= 224) return true; // multicast/reserved
    return false;
  }

  if (net.isIPv6(normalized)) {
    if (normalized === '::' || normalized === '::1') return true;
    if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true; // ULA fc00::/7
    if (normalized.startsWith('fe8') || normalized.startsWith('fe9') || normalized.startsWith('fea') || normalized.startsWith('feb')) {
      return true; // fe80::/10 link-local
    }
    return false;
  }

  return true;
}

export async function validateCustomEndpointUrl(rawUrl, options = {}) {
  const { skipDnsLookup = false } = options;
  if (!rawUrl || typeof rawUrl !== 'string') {
    throw badRequest('Custom endpoint URL is required', 'INVALID_ENDPOINT');
  }

  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw badRequest('Invalid endpoint URL format', 'INVALID_ENDPOINT');
  }

  if (parsed.protocol !== 'https:') {
    throw badRequest('Custom public endpoints must use HTTPS', 'HTTPS_REQUIRED');
  }

  if (parsed.username || parsed.password) {
    throw badRequest('Credentials must not be embedded in the endpoint URL', 'INVALID_ENDPOINT');
  }

  const hostname = parsed.hostname.toLowerCase();
  if (
    BLOCKED_HOSTNAMES.has(hostname) ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname.endsWith('.localhost')
  ) {
    throw badRequest('Private, loopback, and metadata hostnames are blocked', 'SSRF_BLOCKED');
  }

  if (net.isIP(hostname)) {
    if (isBlockedIp(hostname)) {
      throw badRequest('Private, loopback, link-local, or metadata IP addresses are blocked', 'SSRF_BLOCKED');
    }
    return parsed.toString().replace(/\/+$/, '');
  }

  if (!skipDnsLookup) {
    try {
      const records = await dns.lookup(hostname, { all: true });
      if (!records || records.length === 0) {
        throw badRequest('Could not resolve custom endpoint hostname', 'INVALID_ENDPOINT');
      }
      for (const rec of records) {
        if (isBlockedIp(rec.address)) {
          throw badRequest('Endpoint resolves to a blocked private or internal IP address', 'SSRF_BLOCKED');
        }
      }
    } catch (err) {
      if (err.code === 'SSRF_BLOCKED' || err.code === 'INVALID_ENDPOINT') throw err;
      throw badRequest('Unable to verify custom endpoint DNS resolution', 'INVALID_ENDPOINT');
    }
  }

  return parsed.toString().replace(/\/+$/, '');
}

function buildRequestSignal(timeoutMs, externalSignal) {
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  if (!externalSignal) return timeoutSignal;
  if (typeof AbortSignal.any === 'function') {
    return AbortSignal.any([externalSignal, timeoutSignal]);
  }
  const controller = new AbortController();
  const forwardAbort = (src) => {
    if (!controller.signal.aborted) controller.abort(src.reason);
  };
  if (externalSignal.aborted) controller.abort(externalSignal.reason);
  else externalSignal.addEventListener('abort', () => forwardAbort(externalSignal), { once: true });
  timeoutSignal.addEventListener('abort', () => forwardAbort(timeoutSignal), { once: true });
  return controller.signal;
}

async function executeUpstreamFetch(url, options = {}) {
  const {
    method = 'POST',
    headers = {},
    body,
    timeoutMs = 45000,
    validateSsrf = false,
    signal: externalSignal = null,
  } = options;

  let targetUrl = url;
  if (validateSsrf) {
    targetUrl = await validateCustomEndpointUrl(url);
  }

  let response;
  try {
    response = await fetch(targetUrl, {
      method,
      headers,
      body,
      redirect: 'manual',
      signal: buildRequestSignal(timeoutMs, externalSignal),
    });
  } catch (err) {
    if (externalSignal?.aborted) {
      throw new AppError(499, 'AI generation stopped by user.', 'AI_ABORTED');
    }
    if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
      throw new AppError(504, 'AI provider request timed out. Please try again.', 'AI_TIMEOUT');
    }
    throw new AppError(502, 'Unable to reach the AI provider right now. Please try again.', 'AI_PROVIDER_DOWN');
  }

  if (response.status >= 300 && response.status < 400) {
    const location = response.headers.get('location');
    if (validateSsrf && location) {
      await validateCustomEndpointUrl(new URL(location, targetUrl).toString());
    }
    throw badRequest('Redirects on AI API endpoints are blocked for security', 'REDIRECT_BLOCKED');
  }

  return response;
}

export async function safeExternalFetch(url, options = {}) {
  const { maxBytes = 2 * 1024 * 1024 } = options;
  const response = await executeUpstreamFetch(url, options);

  const contentLength = Number(response.headers.get('content-length') || 0);
  if (contentLength > maxBytes) {
    throw badRequest('AI provider response exceeded maximum allowed size', 'RESPONSE_TOO_LARGE');
  }

  const buffer = await response.arrayBuffer();
  if (buffer.byteLength > maxBytes) {
    throw badRequest('AI provider response exceeded maximum allowed size', 'RESPONSE_TOO_LARGE');
  }

  const text = new TextDecoder('utf-8').decode(buffer);
  return {
    ok: response.ok,
    status: response.status,
    headers: response.headers,
    text,
    json: () => {
      try {
        return JSON.parse(text);
      } catch {
        return null;
      }
    },
  };
}

export async function safeExternalFetchStream(url, options = {}) {
  const response = await executeUpstreamFetch(url, options);
  return {
    ok: response.ok,
    status: response.status,
    headers: response.headers,
    body: response.body,
    text: () => response.text(),
  };
}

export async function* iterateSSEEvents(bodyStream) {
  if (!bodyStream) return;
  const reader = bodyStream.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');

      let boundary;
      while ((boundary = buffer.indexOf('\n\n')) !== -1) {
        const rawEvent = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        const dataLines = [];
        let eventType = 'message';
        for (const line of rawEvent.split('\n')) {
          if (line.startsWith('event:')) {
            eventType = line.slice(6).trim();
          } else if (line.startsWith('data:')) {
            dataLines.push(line.slice(5).trimStart());
          }
        }
        if (dataLines.length > 0) {
          yield { event: eventType, data: dataLines.join('\n') };
        }
      }
    }
    if (buffer.trim()) {
      const dataLines = buffer
        .split('\n')
        .filter((l) => l.startsWith('data:'))
        .map((l) => l.slice(5).trimStart());
      if (dataLines.length > 0) {
        yield { event: 'message', data: dataLines.join('\n') };
      }
    }
  } finally {
    reader.releaseLock();
  }
}
