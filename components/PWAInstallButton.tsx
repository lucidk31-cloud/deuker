'use client';

import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { Download, Share, WifiOff, X } from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

const emptySubscribe = () => () => {};

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [installedOverride, setInstalledOverride] = useState(false);

  const isStandalone = useSyncExternalStore(
    emptySubscribe,
    () =>
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true,
    () => false,
  );
  const isIOS = useSyncExternalStore(
    emptySubscribe,
    () => /iphone|ipad|ipod/.test(window.navigator.userAgent.toLowerCase()),
    () => false,
  );
  const isInstalled = isStandalone || installedOverride;

  useEffect(() => {
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setInstalledOverride(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const install = async () => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setInstalledOverride(true);
      setDeferredPrompt(null);
      return true;
    }
    return false;
  };

  return { isInstallable: Boolean(deferredPrompt), isInstalled, isIOS, install };
}

export function PWAInstallButton({ compact = false }: { compact?: boolean }) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="inline-flex items-center gap-2 min-h-[40px] px-3.5 py-2 rounded-lg border border-white/15 bg-[#141619] text-xs font-medium text-white hover:border-[#FF6A00] transition-colors whitespace-nowrap shrink-0"
      >
        <Download className="w-4 h-4 text-[#FF6A00]" />
        {compact ? 'Installeer' : 'Installeer app'}
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="inline-flex items-center gap-2 min-h-[40px] px-3.5 py-2 rounded-lg border border-white/15 bg-[#141619] text-xs font-medium text-white hover:border-[#FF6A00] transition-colors whitespace-nowrap shrink-0"
        >
          <Share className="w-4 h-4 text-[#FF6A00]" />
          {compact ? 'Op beginscherm' : 'Installeer op iPhone'}
        </button>

        {showIOSGuide && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="ios-install-title"
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 p-4"
          >
            <div className="w-full max-w-sm rounded-xl border border-white/10 bg-[#141619] p-6">
              <div className="flex items-center justify-between">
                <h3 id="ios-install-title" className="text-base font-semibold text-white">
                  DEUKER installeren op iPhone
                </h3>
                <button
                  type="button"
                  aria-label="Sluit installatie-instructies"
                  onClick={() => setShowIOSGuide(false)}
                  className="min-w-[44px] min-h-[44px] flex items-center justify-center text-[#9198A1] hover:text-white"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <ol className="mt-4 space-y-3 text-sm text-[#9198A1] list-decimal list-inside">
                <li>
                  Tik onderaan in Safari op de knop <strong className="text-white">Deel</strong>.
                </li>
                <li>
                  Scrol omlaag en kies <strong className="text-white">Zet op beginscherm</strong>.
                </li>
                <li>
                  Tik op <strong className="text-white">Voeg toe</strong> om DEUKER als volledige mobiele app te gebruiken.
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 w-full min-h-[44px] rounded-lg bg-[#FF6A00] text-sm font-semibold text-white hover:bg-[#E55F00] transition-colors"
              >
                Begrepen
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}

function subscribeOnline(callback: () => void) {
  window.addEventListener('online', callback);
  window.addEventListener('offline', callback);
  return () => {
    window.removeEventListener('online', callback);
    window.removeEventListener('offline', callback);
  };
}

export function OfflineBanner() {
  const isOnline = useSyncExternalStore(
    subscribeOnline,
    () => navigator.onLine,
    () => true,
  );

  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-20 md:bottom-5 left-4 z-50 flex items-center gap-2 rounded-lg border border-[#F59E0B]/40 bg-[#141619] px-3.5 py-2 text-xs font-medium text-[#F59E0B] shadow-lg"
    >
      <WifiOff className="w-4 h-4 shrink-0" />
      <span>Offline — opnames worden lokaal opgeslagen; cloud-AI wacht op verbinding.</span>
    </div>
  );
}
