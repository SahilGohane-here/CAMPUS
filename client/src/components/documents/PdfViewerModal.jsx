import React, { useEffect, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { ChevronLeft, ChevronRight, Download, Loader2, X, ZoomIn, ZoomOut } from 'lucide-react';
import { getSignedFileUrl } from '../../services/api.js';
import { triggerBrowserDownload } from '../../utils/formatters.js';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export function PdfViewerModal({ isOpen, onClose, fileKey, fileName = 'document.pdf', directUrl = null }) {
  const canvasRef = useRef(null);
  const [pdfDoc, setPdfDoc] = useState(null);
  const [pageNum, setPageNum] = useState(1);
  const [numPages, setNumPages] = useState(0);
  const [scale, setScale] = useState(1.2);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [resolvedUrl, setResolvedUrl] = useState(directUrl);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setLoading(true);
    setError('');
    setPdfDoc(null);
    setPageNum(1);

    async function load() {
      try {
        let targetUrl = directUrl;
        if (!targetUrl && fileKey) {
          const res = await getSignedFileUrl(fileKey);
          targetUrl = res.url;
        }
        if (!targetUrl) throw new Error('PDF file URL is unavailable.');
        if (cancelled) return;
        setResolvedUrl(targetUrl);

        const loadingTask = pdfjsLib.getDocument(targetUrl);
        const doc = await loadingTask.promise;
        if (cancelled) return;
        setPdfDoc(doc);
        setNumPages(doc.numPages);
      } catch (err) {
        if (!cancelled) setError(err.message || 'Could not load PDF preview.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [isOpen, fileKey, directUrl]);

  useEffect(() => {
    if (!pdfDoc || !canvasRef.current) return;
    let renderTask = null;
    let cancelled = false;

    async function renderPage() {
      try {
        const page = await pdfDoc.getPage(pageNum);
        if (cancelled) return;
        const viewport = page.getViewport({ scale });
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        canvas.height = viewport.height;
        canvas.width = viewport.width;
        renderTask = page.render({ canvasContext: ctx, viewport });
        await renderTask.promise;
      } catch {
        // Ignore cancelled renders
      }
    }

    renderPage();
    return () => {
      cancelled = true;
      if (renderTask) renderTask.cancel();
    };
  }, [pdfDoc, pageNum, scale]);

  const handleDownload = async () => {
    try {
      if (fileKey) {
        const res = await getSignedFileUrl(fileKey, { download: true });
        triggerBrowserDownload(res.url, fileName);
      } else if (resolvedUrl) {
        triggerBrowserDownload(resolvedUrl, fileName);
      }
    } catch (err) {
      setError(err.message || 'Download failed.');
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/80 flex flex-col">
      <div className="flex items-center justify-between px-4 py-3 bg-[#242526] text-white border-b border-[#3E4042]">
        <div className="truncate font-semibold text-[15px] pr-3">{fileName}</div>
        <div className="flex items-center gap-2 shrink-0">
          {numPages > 0 && (
            <div className="flex items-center gap-1 bg-[#3A3B3C] rounded-md px-2 py-1 text-[13px]">
              <button
                onClick={() => setPageNum((p) => Math.max(1, p - 1))}
                disabled={pageNum <= 1}
                className="p-1 disabled:opacity-40"
                aria-label="Previous page"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span>
                {pageNum} / {numPages}
              </span>
              <button
                onClick={() => setPageNum((p) => Math.min(numPages, p + 1))}
                disabled={pageNum >= numPages}
                className="p-1 disabled:opacity-40"
                aria-label="Next page"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}

          <button
            onClick={() => setScale((s) => Math.max(0.6, Number((s - 0.2).toFixed(1))))}
            className="p-2 rounded-md bg-[#3A3B3C] hover:bg-[#4E4F50]"
            aria-label="Zoom out"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <span className="text-[13px] hidden sm:inline">{Math.round(scale * 100)}%</span>
          <button
            onClick={() => setScale((s) => Math.min(2.6, Number((s + 0.2).toFixed(1))))}
            className="p-2 rounded-md bg-[#3A3B3C] hover:bg-[#4E4F50]"
            aria-label="Zoom in"
          >
            <ZoomIn className="w-4 h-4" />
          </button>

          <button
            onClick={handleDownload}
            className="campus-btn-primary px-3 py-1.5 text-[13px] flex items-center gap-1.5"
          >
            <Download className="w-4 h-4" />
            <span className="hidden sm:inline">Download</span>
          </button>
          <button
            onClick={onClose}
            className="p-2 rounded-full hover:bg-[#3A3B3C]"
            aria-label="Close PDF viewer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-auto flex items-start justify-center p-4">
        {loading && (
          <div className="flex flex-col items-center justify-center text-white py-20 gap-3">
            <Loader2 className="w-8 h-8 animate-spin text-[#1877F2]" />
            <p className="text-[14px]">Loading PDF preview with PDF.js...</p>
          </div>
        )}
        {error && !loading && (
          <div className="bg-[#242526] text-white rounded-lg p-6 max-w-md text-center my-12">
            <p className="text-[#FA383E] font-semibold mb-2">PDF Preview Unavailable</p>
            <p className="text-[13px] text-[#B0B3B8] mb-4">{error}</p>
            <button onClick={handleDownload} className="campus-btn-primary px-4 py-2 text-[14px]">
              Download Original PDF
            </button>
          </div>
        )}
        {!loading && !error && (
          <canvas ref={canvasRef} className="shadow-2xl rounded bg-white max-w-full h-auto" />
        )}
      </div>
    </div>
  );
}
