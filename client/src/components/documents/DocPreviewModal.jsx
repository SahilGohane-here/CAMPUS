import React, { useEffect, useState } from 'react';
import mammoth from 'mammoth';
import { Download, FileText, Loader2, X } from 'lucide-react';
import { getSignedFileUrl } from '../../services/api.js';
import { triggerBrowserDownload } from '../../utils/formatters.js';

export function DocPreviewModal({ isOpen, onClose, fileKey, fileName = 'document.docx' }) {
  const [html, setHtml] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen || !fileKey) return;
    let cancelled = false;
    setLoading(true);
    setError('');
    setHtml('');

    async function loadDoc() {
      try {
        const res = await getSignedFileUrl(fileKey);
        if (!fileName.toLowerCase().endsWith('.docx')) {
          if (!cancelled) {
            setError('Inline preview is supported for DOCX files. Download the file to open it on your device.');
          }
          return;
        }
        const fileRes = await fetch(res.url);
        if (!fileRes.ok) throw new Error('Unable to fetch document for preview.');
        const arrayBuffer = await fileRes.arrayBuffer();
        const converted = await mammoth.convertToHtml({ arrayBuffer });
        if (!cancelled) {
          setHtml(converted.value || '<p>Document has no readable text content.</p>');
        }
      } catch (err) {
        if (!cancelled) setError(err.message || 'Could not preview document.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    loadDoc();
    return () => {
      cancelled = true;
    };
  }, [isOpen, fileKey, fileName]);

  const handleDownload = async () => {
    const res = await getSignedFileUrl(fileKey, { download: true });
    triggerBrowserDownload(res.url, fileName);
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
      <div className="campus-card w-full max-w-3xl max-h-[88vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b campus-divider">
          <div className="flex items-center gap-2 font-semibold truncate">
            <FileText className="w-5 h-5 text-[#1877F2] shrink-0" />
            <span className="truncate">{fileName}</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={handleDownload}
              className="campus-btn-primary px-3 py-1.5 text-[13px] flex items-center gap-1.5"
            >
              <Download className="w-4 h-4" />
              Download
            </button>
            <button onClick={onClose} className="p-2 rounded-full hover:bg-[var(--bg-input)]">
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-auto p-6">
          {loading && (
            <div className="flex items-center justify-center py-12 gap-2 text-[var(--text-secondary)]">
              <Loader2 className="w-5 h-5 animate-spin" />
              <span>Preparing document preview...</span>
            </div>
          )}
          {!loading && error && (
            <div className="text-center py-8">
              <p className="text-[var(--text-secondary)] mb-4">{error}</p>
              <button onClick={handleDownload} className="campus-btn-primary px-4 py-2 text-[14px]">
                Download {fileName}
              </button>
            </div>
          )}
          {!loading && !error && (
            <div
              className="prose prose-sm max-w-none leading-relaxed"
              dangerouslySetInnerHTML={{ __html: html }}
            />
          )}
        </div>
      </div>
    </div>
  );
}
