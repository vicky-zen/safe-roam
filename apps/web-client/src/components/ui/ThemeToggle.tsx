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
    if (meta) meta.setAttribute('content', dark ? '#0D0F14' : '#FAF9F7');
  }, [dark]);

  return (
    <button
      type="button"
      onClick={() => setDark((prev) => !prev)}
      aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'}
      title={dark ? 'Switch to light theme' : 'Switch to dark theme'}
      className={
        compact
          ? 'inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#E4DFD7] bg-white text-[#4C5260] transition-colors hover:bg-[#F3F0EC] hover:text-[#111318] dark:border-[#252A36] dark:bg-[#14171F] dark:text-[#C6C1B8] dark:hover:bg-[#1C202B] dark:hover:text-[#F5F3EF]'
          : 'flex w-full min-h-[42px] items-center justify-between gap-3 rounded-xl px-3 py-2 text-sm font-semibold text-[#4C5260] transition-colors hover:bg-[#F5F2EE] hover:text-[#111318] dark:text-[#C6C1B8] dark:hover:bg-[#1C202B] dark:hover:text-[#F5F3EF]'
      }
    >
      {compact ? (
        dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />
      ) : (
        <>
          <span className="flex items-center gap-3">
            {dark ? <Sun className="h-[18px] w-[18px]" /> : <Moon className="h-[18px] w-[18px]" />}
            <span>{dark ? 'Light theme' : 'Dark theme'}</span>
          </span>
          <span className="text-[11px] font-medium text-[#7A818F] dark:text-[#949BA8]">
            {dark ? 'Dark' : 'Light'}
          </span>
        </>
      )}
    </button>
  );
}
