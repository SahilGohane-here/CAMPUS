import JSZip from 'jszip';

export function formatRelativeTime(dateInput) {
  if (!dateInput) return '';
  const date = new Date(dateInput);
  const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h`;
  if (diffSec < 604800) return `${Math.floor(diffSec / 86400)}d`;
  return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function formatBytes(bytes = 0) {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / 1024 ** i).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

export function triggerBrowserDownload(url, fileName) {
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName || 'download';
  link.rel = 'noopener noreferrer';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export async function downloadFilesAsZip(files, zipName = 'campus-notes.zip') {
  const zip = new JSZip();
  for (let i = 0; i < files.length; i += 1) {
    const f = files[i];
    if (!f.url) continue;
    const res = await fetch(f.url);
    if (!res.ok) continue;
    const blob = await res.blob();
    const safeName = f.fileName || `page-${i + 1}.jpg`;
    zip.file(`${String(i + 1).padStart(2, '0')}-${safeName}`, blob);
  }
  const zipBlob = await zip.generateAsync({ type: 'blob' });
  const blobUrl = URL.createObjectURL(zipBlob);
  triggerBrowserDownload(blobUrl, zipName);
  setTimeout(() => URL.revokeObjectURL(blobUrl), 10000);
}
