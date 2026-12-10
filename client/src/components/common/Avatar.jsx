import React, { useEffect, useState } from 'react';
import { getSignedFileUrl } from '../../services/api.js';

const urlCache = new Map();

export function useSignedUrl(fileKey) {
  const [url, setUrl] = useState(() => (fileKey && urlCache.has(fileKey) ? urlCache.get(fileKey) : null));

  useEffect(() => {
    if (!fileKey) {
      setUrl(null);
      return;
    }
    if (fileKey.startsWith('http://') || fileKey.startsWith('https://') || fileKey.startsWith('blob:') || fileKey.startsWith('data:')) {
      setUrl(fileKey);
      return;
    }
    if (urlCache.has(fileKey)) {
      setUrl(urlCache.get(fileKey));
      return;
    }

    let cancelled = false;
    getSignedFileUrl(fileKey)
      .then((res) => {
        if (!cancelled && res?.url) {
          urlCache.set(fileKey, res.url);
          setUrl(res.url);
        }
      })
      .catch(() => {
        if (!cancelled) setUrl(null);
      });

    return () => {
      cancelled = true;
    };
  }, [fileKey]);

  return url;
}

export function Avatar({ name = 'U', srcKey, size = 40, online = false, className = '' }) {
  const signedUrl = useSignedUrl(srcKey);
  const initials = String(name || 'U')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('');

  return (
    <div
      className={`relative inline-flex shrink-0 items-center justify-center rounded-full bg-[#E7F3FF] dark:bg-[#263951] text-[#1877F2] font-semibold select-none ${className}`}
      style={{ width: size, height: size, fontSize: Math.max(12, Math.round(size * 0.36)) }}
    >
      {signedUrl ? (
        <img
          src={signedUrl}
          alt={name}
          className="w-full h-full rounded-full object-cover"
          loading="lazy"
        />
      ) : (
        <span>{initials || 'U'}</span>
      )}
      {online && (
        <span
          className="absolute bottom-0 right-0 block rounded-full bg-[#42B72A] ring-2 ring-white dark:ring-[#242526]"
          style={{ width: Math.max(9, Math.round(size * 0.25)), height: Math.max(9, Math.round(size * 0.25)) }}
        />
      )}
    </div>
  );
}
