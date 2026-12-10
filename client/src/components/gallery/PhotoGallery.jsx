import React, { useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, FolderArchive, Maximize2, X, ZoomIn, ZoomOut } from 'lucide-react';
import { useSignedUrl } from '../common/Avatar.jsx';
import { getSignedFileUrl } from '../../services/api.js';
import { downloadFilesAsZip, triggerBrowserDownload } from '../../utils/formatters.js';

function GalleryImage({ fileKey, alt, className = '', onClick }) {
  const url = useSignedUrl(fileKey);
  if (!url) {
    return (
      <div className={`bg-[var(--bg-input)] animate-pulse flex items-center justify-center ${className}`}>
        <span className="text-[13px] text-[var(--text-secondary)]">Loading note page...</span>
      </div>
    );
  }
  return <img src={url} alt={alt} className={className} onClick={onClick} loading="lazy" />;
}

export function PhotoGallery({ images = [], title = 'Handwritten Notes', onDownloadRecord }) {
  const [index, setIndex] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [downloadingZip, setDownloadingZip] = useState(false);
  const touchStartX = useRef(null);

  if (!images || images.length === 0) return null;
  const current = images[index] || images[0];

  const prev = (e) => {
    e?.stopPropagation();
    setIndex((i) => (i > 0 ? i - 1 : images.length - 1));
  };

  const next = (e) => {
    e?.stopPropagation();
    setIndex((i) => (i < images.length - 1 ? i + 1 : 0));
  };

  const onTouchStart = (e) => {
    touchStartX.current = e.touches[0].clientX;
  };

  const onTouchEnd = (e) => {
    if (touchStartX.current === null || images.length <= 1) return;
    const diff = e.changedTouches[0].clientX - touchStartX.current;
    if (Math.abs(diff) > 40) {
      if (diff < 0) next();
      else prev();
    }
    touchStartX.current = null;
  };

  const handleDownloadSingle = async (item) => {
    const res = await getSignedFileUrl(item.file_key || item.fileKey, { download: true });
    triggerBrowserDownload(res.url, item.file_name || item.fileName || 'note-page.jpg');
    onDownloadRecord?.(item.id);
  };

  const handleDownloadZip = async () => {
    setDownloadingZip(true);
    try {
      const files = await Promise.all(
        images.map(async (img) => {
          const res = await getSignedFileUrl(img.file_key || img.fileKey, { download: true });
          return { url: res.url, fileName: img.file_name || img.fileName };
        })
      );
      await downloadFilesAsZip(
        files,
        `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'notes'}.zip`
      );
      onDownloadRecord?.();
    } finally {
      setDownloadingZip(false);
    }
  };

  return (
    <>
      <div
        className="relative bg-black/5 dark:bg-black/40 overflow-hidden select-none"
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
      >
        <div
          className="relative w-full max-h-[520px] flex items-center justify-center cursor-zoom-in"
          onClick={() => {
            setZoom(1);
            setLightboxOpen(true);
          }}
        >
          <GalleryImage
            fileKey={current.file_key || current.fileKey}
            alt={current.file_name || `Page ${index + 1}`}
            className="w-full max-h-[520px] object-contain"
          />

          {images.length > 1 && (
            <div className="absolute top-3 right-3 rounded-full bg-black/70 text-white text-[12px] font-semibold px-2.5 py-1">
              {index + 1}/{images.length}
            </div>
          )}

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setZoom(1);
              setLightboxOpen(true);
            }}
            className="absolute bottom-3 right-3 rounded-full bg-black/65 text-white p-2 hover:bg-black/80"
            aria-label="Fullscreen zoom view"
          >
            <Maximize2 className="w-4 h-4" />
          </button>
        </div>

        {images.length > 1 && (
          <>
            <button
              type="button"
              onClick={prev}
              className="absolute left-2 top-1/2 -translate-y-1/2 rounded-full bg-black/55 hover:bg-black/75 text-white p-2 touch-target"
              aria-label="Previous note page"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={next}
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full bg-black/55 hover:bg-black/75 text-white p-2 touch-target"
              aria-label="Next note page"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
            <div className="flex items-center justify-center gap-1.5 py-2 bg-[var(--bg-surface)]">
              {images.map((img, i) => (
                <button
                  key={img.id || i}
                  type="button"
                  onClick={() => setIndex(i)}
                  className={`h-2 rounded-full transition-all ${
                    i === index ? 'w-5 bg-[#1877F2]' : 'w-2 bg-[var(--divider)]'
                  }`}
                  aria-label={`Page ${i + 1}`}
                />
              ))}
            </div>
          </>
        )}
      </div>

      {lightboxOpen && (
        <div className="fixed inset-0 z-50 bg-black/95 flex flex-col text-white">
          <div className="flex items-center justify-between px-4 py-3 border-b border-white/15">
            <div className="text-[14px] font-semibold truncate">
              {title} {images.length > 1 ? `(${index + 1}/${images.length})` : ''}
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setZoom((z) => Math.max(1, Number((z - 0.5).toFixed(1))))}
                className="p-2 rounded-md bg-white/10 hover:bg-white/20"
                aria-label="Zoom out"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <span className="text-[13px] w-10 text-center">{zoom}x</span>
              <button
                onClick={() => setZoom((z) => Math.min(3, Number((z + 0.5).toFixed(1))))}
                className="p-2 rounded-md bg-white/10 hover:bg-white/20"
                aria-label="Zoom in"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
              <button
                onClick={() => handleDownloadSingle(current)}
                className="campus-btn-primary px-3 py-1.5 text-[13px] flex items-center gap-1.5"
              >
                <Download className="w-4 h-4" />
                <span className="hidden sm:inline">Page</span>
              </button>
              {images.length > 1 && (
                <button
                  onClick={handleDownloadZip}
                  disabled={downloadingZip}
                  className="bg-[#42B72A] hover:bg-[#36a420] text-white font-semibold rounded-md px-3 py-1.5 text-[13px] flex items-center gap-1.5"
                >
                  <FolderArchive className="w-4 h-4" />
                  <span className="hidden sm:inline">{downloadingZip ? 'Zipping...' : 'All ZIP'}</span>
                </button>
              )}
              <button
                onClick={() => setLightboxOpen(false)}
                className="p-2 rounded-full hover:bg-white/15"
                aria-label="Close lightbox"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          <div
            className="flex-1 overflow-auto flex items-center justify-center p-4 relative"
            onTouchStart={onTouchStart}
            onTouchEnd={onTouchEnd}
          >
            <div
              className="transition-transform duration-150 origin-center"
              style={{ transform: `scale(${zoom})` }}
            >
              <GalleryImage
                fileKey={current.file_key || current.fileKey}
                alt={current.file_name || `Page ${index + 1}`}
                className="max-h-[82vh] max-w-[92vw] object-contain"
              />
            </div>

            {images.length > 1 && (
              <>
                <button
                  onClick={prev}
                  className="fixed left-3 top-1/2 -translate-y-1/2 rounded-full bg-white/15 hover:bg-white/30 p-3"
                  aria-label="Previous"
                >
                  <ChevronLeft className="w-6 h-6" />
                </button>
                <button
                  onClick={next}
                  className="fixed right-3 top-1/2 -translate-y-1/2 rounded-full bg-white/15 hover:bg-white/30 p-3"
                  aria-label="Next"
                >
                  <ChevronRight className="w-6 h-6" />
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
