import { useState } from 'react';
import { Download, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from './usePWA';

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
      <div className="flex items-center justify-between gap-3 rounded-xl border border-[#E8E3DC] bg-[#FAF9F7] px-4 py-3 dark:border-[#252A36] dark:bg-[#1C202B]">
        <div className="flex items-center gap-3 min-w-0">
          <Smartphone className="h-4 w-4 shrink-0 text-[#5C6270] dark:text-[#949BA8]" />
          <div className="min-w-0">
            <p className="text-xs font-semibold text-[#111318] dark:text-[#F5F3EF]">Installable Web App</p>
            <p className="text-[11px] text-[#5C6270] dark:text-[#949BA8]">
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
          className="flex w-full min-h-[42px] items-center gap-3 rounded-xl border border-[#E8E3DC] bg-[#FAF9F7] px-3 py-2 text-sm font-semibold text-[#111318] transition-colors hover:bg-[#F3F0EC] dark:border-[#252A36] dark:bg-[#1C202B] dark:text-[#F5F3EF] dark:hover:bg-[#252A36]"
        >
          <Download className="h-4 w-4 shrink-0 text-[#D92D4B] dark:text-[#F04462]" />
          <span className="truncate">{isIOS ? 'Add to Home Screen' : 'Install SafeRoam'}</span>
        </button>
      ) : variant === 'card' ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E8E3DC] bg-[#FAF9F7] p-4 dark:border-[#252A36] dark:bg-[#1C202B]">
          <div className="flex items-center gap-3 min-w-0">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white border border-[#E8E3DC] text-[#D92D4B] dark:bg-[#14171F] dark:border-[#252A36] dark:text-[#F04462]">
              <Download className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <p className="text-sm font-bold text-[#111318] dark:text-[#F5F3EF]">Install SafeRoam App</p>
              <p className="text-xs text-[#5C6270] dark:text-[#949BA8]">
                Launch from your home screen with offline shell caching and faster SOS access.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClick}
            className="inline-flex min-h-[40px] shrink-0 items-center gap-2 rounded-xl bg-[#111318] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#232733] dark:bg-[#F5F3EF] dark:text-[#111318] dark:hover:bg-[#E5E2DC]"
          >
            <Download className="h-3.5 w-3.5" />
            <span>{isIOS ? 'iOS Setup Guide' : 'Install App'}</span>
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={handleClick}
          aria-label={isIOS ? 'Install SafeRoam on iOS' : 'Install SafeRoam app'}
          className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl border border-[#E4DFD7] bg-white px-3 py-2 text-xs font-semibold text-[#111318] transition-colors hover:bg-[#F3F0EC] dark:border-[#252A36] dark:bg-[#14171F] dark:text-[#F5F3EF] dark:hover:bg-[#1C202B]"
        >
          <Download className="h-3.5 w-3.5 shrink-0 text-[#D92D4B] dark:text-[#F04462]" />
          <span className="hidden sm:inline whitespace-nowrap">Install</span>
        </button>
      )}

      {showIOSGuide && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-4 backdrop-blur-xs sm:items-center"
          onClick={() => setShowIOSGuide(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="ios-install-title"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-3xl border border-[#E8E3DC] bg-white p-6 shadow-2xl animate-fade-up dark:border-[#252A36] dark:bg-[#14171F]"
          >
            <div className="flex items-center justify-between gap-3">
              <h3 id="ios-install-title" className="text-base font-bold text-[#111318] dark:text-[#F5F3EF]">
                Install on iPhone or iPad
              </h3>
              <button
                type="button"
                aria-label="Close installation guide"
                onClick={() => setShowIOSGuide(false)}
                className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#F3F0EC] text-[#111318] dark:bg-[#1C202B] dark:text-[#F5F3EF]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <ol className="mt-4 space-y-3 text-sm text-[#4C5260] dark:text-[#C6C1B8]">
              <li className="flex items-start gap-2.5">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#F3F0EC] text-xs font-bold text-[#111318] dark:bg-[#1C202B] dark:text-[#F5F3EF]">
                  1
                </span>
                <span>
                  Tap the <strong className="inline-flex items-center gap-1 text-[#111318] dark:text-white"><Share className="h-3.5 w-3.5" /> Share</strong> button in Safari&apos;s toolbar.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#F3F0EC] text-xs font-bold text-[#111318] dark:bg-[#1C202B] dark:text-[#F5F3EF]">
                  2
                </span>
                <span>
                  Scroll down and tap <strong className="text-[#111318] dark:text-white">Add to Home Screen</strong>.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#F3F0EC] text-xs font-bold text-[#111318] dark:bg-[#1C202B] dark:text-[#F5F3EF]">
                  3
                </span>
                <span>
                  Tap <strong className="text-[#111318] dark:text-white">Add</strong> to launch SafeRoam in standalone mode.
                </span>
              </li>
            </ol>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="mt-5 inline-flex min-h-[44px] w-full items-center justify-center rounded-xl bg-[#111318] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#232733] dark:bg-[#F5F3EF] dark:text-[#111318]"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
}
