import React, { useEffect, useState } from 'react';
import { Download, RefreshCw, X } from 'lucide-react';

export function PwaBanner() {
  const [installPrompt, setInstallPrompt] = useState(null);
  const [updateWaiting, setUpdateWaiting] = useState(null);
  const [dismissedInstall, setDismissedInstall] = useState(false);

  useEffect(() => {
    const onBeforeInstall = (e) => {
      e.preventDefault();
      setInstallPrompt(e);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker
        .register('/sw.js')
        .then((reg) => {
          if (reg.waiting) {
            setUpdateWaiting(reg.waiting);
          }
          reg.addEventListener('updatefound', () => {
            const newWorker = reg.installing;
            if (!newWorker) return;
            newWorker.addEventListener('statechange', () => {
              if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
                setUpdateWaiting(newWorker);
              }
            });
          });
        })
        .catch(() => {});

      let refreshing = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!refreshing) {
          refreshing = true;
          window.location.reload();
        }
      });
    }

    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
    };
  }, []);

  const handleInstall = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    await installPrompt.userChoice;
    setInstallPrompt(null);
  };

  const handleUpdate = () => {
    if (updateWaiting) {
      updateWaiting.postMessage({ type: 'SKIP_WAITING' });
    }
  };

  if (!updateWaiting && (!installPrompt || dismissedInstall)) return null;

  return (
    <div className="fixed bottom-16 md:bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm">
      {updateWaiting && (
        <div className="campus-card p-3 flex items-center justify-between gap-3 border border-[#1877F2]">
          <div className="text-[13px]">
            <p className="font-semibold">New CAMPUS update ready</p>
            <p className="text-[var(--text-secondary)]">Reload to get the latest features.</p>
          </div>
          <button
            onClick={handleUpdate}
            className="campus-btn-primary px-3 py-1.5 text-[13px] flex items-center gap-1.5 shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Update
          </button>
        </div>
      )}

      {installPrompt && !dismissedInstall && (
        <div className="campus-card p-3 flex items-center justify-between gap-3">
          <div className="text-[13px]">
            <p className="font-semibold">Install CAMPUS App</p>
            <p className="text-[var(--text-secondary)]">
              Add to your home screen for quick access (depends on browser & OS support).
            </p>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              onClick={handleInstall}
              className="campus-btn-primary px-3 py-1.5 text-[13px] flex items-center gap-1"
            >
              <Download className="w-3.5 h-3.5" />
              Install
            </button>
            <button
              onClick={() => setDismissedInstall(true)}
              aria-label="Dismiss install prompt"
              className="p-1.5 rounded-full hover:bg-[var(--bg-input)] text-[var(--text-secondary)]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
