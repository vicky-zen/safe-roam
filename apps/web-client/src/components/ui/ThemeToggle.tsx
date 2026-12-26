import { useEffect, useState } from 'react';
import { Moon, Sun } from 'lucide-react';

const STORAGE_KEY = 'sr_client_theme';

export function ThemeToggle({ compact = false }: { compact?: boolean }) {
  const [dark, setDark] = useState<boolean>(() =>
    typeof document !== 'undefined' ? document.documentElement.classList.contains('dark') : false
  );

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    try {
      localStorage.setItem(STORAGE_KEY, dark ? 'dark' : 'light');
    } catch {
      // Ignore storage quota errors in restricted sandboxes
    }
    const meta = document.querySelector('meta[name="theme-color"]:not([media])');
    if (meta) meta.setAttribute('content', dark ? '#0A0A0B' : '#FAF9F7');
  }, [dark]);

  return (
    <button
      type="button"
      onClick={() => setDark((prev) => !prev)}
      aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'}
      title={dark ? 'Switch to light theme' : 'Switch to dark theme'}
      className={
        compact
          ? 'inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] border-[1.5px] border-sr-border-control bg-sr-surface text-sr-ink transition-colors hover:bg-sr-inset'
          : 'flex min-h-[44px] w-full items-center justify-between gap-3 rounded-[10px] px-3 py-2 text-sm font-bold text-sr-ink-secondary transition-colors hover:bg-sr-inset hover:text-sr-ink'
      }
    >
      {compact ? (
        dark ? <Sun className="h-4 w-4" aria-hidden="true" /> : <Moon className="h-4 w-4" aria-hidden="true" />
      ) : (
        <>
          <span className="flex items-center gap-3">
            {dark ? <Sun className="h-[18px] w-[18px]" aria-hidden="true" /> : <Moon className="h-[18px] w-[18px]" aria-hidden="true" />}
            <span>{dark ? 'Light theme' : 'Dark theme'}</span>
          </span>
          <span className="text-xs font-semibold text-sr-ink-muted">
            {dark ? 'Dark' : 'Light'}
          </span>
        </>
      )}
    </button>
  );
}
