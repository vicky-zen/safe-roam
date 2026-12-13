import { useCallback, useEffect, useState } from 'react';
import { queuedPings } from '../../lib/pingQueue';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);

  useEffect(() => {
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsInstalled(isStandalone);

    const ua = window.navigator.userAgent.toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(ua));

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const install = useCallback(async () => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setIsInstalled(true);
      setDeferredPrompt(null);
      return true;
    }
    return false;
  }, [deferredPrompt]);

  return {
    isInstallable: Boolean(deferredPrompt),
    isInstalled,
    isIOS,
    install,
  };
}

export function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [justReconnected, setJustReconnected] = useState(false);
  const [queuedCount, setQueuedCount] = useState(0);

  const refreshQueue = useCallback(async () => {
    try {
      const pending = await queuedPings();
      setQueuedCount(pending.length);
    } catch {
      setQueuedCount(0);
    }
  }, []);

  useEffect(() => {
    void refreshQueue();
    let timer: number | undefined;
    const handleOnline = () => {
      setIsOnline(true);
      setJustReconnected(true);
      void refreshQueue();
      timer = window.setTimeout(() => setJustReconnected(false), 4500);
    };
    const handleOffline = () => {
      setIsOnline(false);
      setJustReconnected(false);
      void refreshQueue();
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      if (timer) window.clearTimeout(timer);
    };
  }, [refreshQueue]);

  return { isOnline, justReconnected, queuedCount, refreshQueue };
}

export function useServiceWorkerUpdate() {
  const [waitingRegistration, setWaitingRegistration] =
    useState<ServiceWorkerRegistration | null>(null);

  useEffect(() => {
    const handler = (event: Event) => {
      const custom = event as CustomEvent<ServiceWorkerRegistration>;
      if (custom.detail?.waiting) {
        setWaitingRegistration(custom.detail);
      }
    };
    window.addEventListener('saferoam:sw-update', handler);
    return () => window.removeEventListener('saferoam:sw-update', handler);
  }, []);

  const applyUpdate = useCallback(() => {
    if (!waitingRegistration?.waiting) return;
    waitingRegistration.waiting.postMessage({ type: 'SKIP_WAITING' });
    setWaitingRegistration(null);
  }, [waitingRegistration]);

  const dismissUpdate = useCallback(() => {
    setWaitingRegistration(null);
  }, []);

  return {
    updateAvailable: Boolean(waitingRegistration),
    applyUpdate,
    dismissUpdate,
  };
}
