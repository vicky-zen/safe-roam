import { useState } from 'react';
import { Download, Share, Smartphone } from 'lucide-react';
import { usePWAInstall } from './usePWA';
import { Sheet } from '../ui/Sheet';

export function PWAInstallButton({
  variant = 'compact',
}: {
  variant?: 'compact' | 'sidebar' | 'card';
}) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;
  if (!isInstallable && !isIOS) {
    if (variant !== 'card') return null;
    return (
      <div className="flex items-center justify-between gap-3 rounded-[14px] border border-sr-border-card bg-sr-inset px-4 py-3">
        <div className="flex min-w-0 items-center gap-3">
          <Smartphone className="h-4 w-4 shrink-0 text-sr-ink-secondary" aria-hidden="true" />
          <div className="min-w-0">
            <p className="text-xs font-bold text-sr-ink [overflow-wrap:anywhere]">Installable Web App</p>
            <p className="text-xs text-sr-ink-muted [overflow-wrap:anywhere]">
              Use your browser menu (&ldquo;Install app&rdquo; or &ldquo;Add to Home Screen&rdquo;) for full-screen access.
            </p>
          </div>
        </div>
      </div>
    );
  }

  const handleClick = () => {
    if (isInstallable) {
      void install();
    } else if (isIOS) {
      setShowIOSGuide(true);
    }
  };

  return (
    <>
      {variant === 'sidebar' ? (
        <button
          type="button"
          onClick={handleClick}
          className="flex min-h-[44px] w-full items-center gap-3 rounded-[10px] border-[1.5px] border-sr-border-control bg-sr-inset px-3 py-2 text-sm font-bold text-sr-ink transition-colors hover:bg-sr-surface"
        >
          <Download className="h-4 w-4 shrink-0 text-sr-brand-text" aria-hidden="true" />
          <span className="min-w-0 break-words text-left leading-snug">{isIOS ? 'Add to Home Screen' : 'Install SafeRoam'}</span>
        </button>
      ) : variant === 'card' ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-sr-border-card bg-sr-inset p-4">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-sr-border-subtle bg-sr-surface text-sr-brand-text">
              <Download className="h-4 w-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="text-sm font-bold text-sr-ink [overflow-wrap:anywhere]">Install SafeRoam App</p>
              <p className="text-xs text-sr-ink-muted [overflow-wrap:anywhere]">
                Launch from your home screen with offline shell caching and faster access.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClick}
            className="sr-press inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-[10px] bg-sr-brand px-4 py-2 text-xs font-bold text-sr-brand-ink transition-[background-color,transform] hover:bg-sr-brand-hover"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            <span>{isIOS ? 'iOS Setup Guide' : 'Install App'}</span>
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={handleClick}
          aria-label={isIOS ? 'Install SafeRoam on iOS' : 'Install SafeRoam app'}
          className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-[10px] border-[1.5px] border-sr-border-control bg-sr-surface px-3 py-2 text-xs font-bold text-sr-ink transition-colors hover:bg-sr-inset"
        >
          <Download className="h-4 w-4 shrink-0 text-sr-brand-text" aria-hidden="true" />
          <span className="hidden sm:inline">Install</span>
        </button>
      )}

      <Sheet
        open={showIOSGuide}
        onClose={() => setShowIOSGuide(false)}
        title="Install on iPhone or iPad"
        enableDetents={false}
        desktopCentered
      >
        <ol className="mt-1 space-y-3 text-sm text-sr-ink-secondary">
          <li className="flex items-start gap-2.5">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-sr-border-subtle bg-sr-inset text-xs font-bold text-sr-ink">
              1
            </span>
            <span>
              Tap the <strong className="inline-flex items-center gap-1 text-sr-ink"><Share className="h-3.5 w-3.5" aria-hidden="true" /> Share</strong> button in Safari&apos;s toolbar.
            </span>
          </li>
          <li className="flex items-start gap-2.5">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-sr-border-subtle bg-sr-inset text-xs font-bold text-sr-ink">
              2
            </span>
            <span>
              Scroll down and tap <strong className="text-sr-ink">Add to Home Screen</strong>.
            </span>
          </li>
          <li className="flex items-start gap-2.5">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-sr-border-subtle bg-sr-inset text-xs font-bold text-sr-ink">
              3
            </span>
            <span>
              Tap <strong className="text-sr-ink">Add</strong> to launch SafeRoam in standalone mode.
            </span>
          </li>
        </ol>
        <button
          type="button"
          onClick={() => setShowIOSGuide(false)}
          className="sr-press mt-5 inline-flex min-h-[44px] w-full items-center justify-center rounded-[10px] bg-sr-brand px-4 py-2.5 text-sm font-bold text-sr-brand-ink transition-[background-color,transform] hover:bg-sr-brand-hover"
        >
          Got it
        </button>
      </Sheet>
    </>
  );
}
