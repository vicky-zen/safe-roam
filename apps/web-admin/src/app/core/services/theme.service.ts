import { Injectable, signal, effect } from '@angular/core';

@Injectable({
  providedIn: 'root'
})
export class ThemeService {
  private readonly THEME_KEY = 'sr_theme';
  isDarkMode = signal<boolean>(false);

  constructor() {
    // 1. Check storage first, fallback to system preference
    const savedTheme = sessionStorage.getItem(this.THEME_KEY);
    const systemPrefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    const initialDark = savedTheme === 'dark' || (!savedTheme && systemPrefersDark);
    
    this.isDarkMode.set(initialDark);

    // 2. Synchronize theme states when signal changes
    effect(() => {
      const dark = this.isDarkMode();
      const themeVal = dark ? 'dark' : 'light';
      
      // Update HTML attribute
      document.documentElement.setAttribute('data-theme', themeVal);

      // Update Body class for backward compatibility with app.ts / page-header.component.ts
      if (dark) {
        document.body.classList.add('dark-theme');
      } else {
        document.body.classList.remove('dark-theme');
      }

      sessionStorage.setItem(this.THEME_KEY, themeVal);
    });

    // 3. Observe mutations on document.body class list in case other code toggles theme directly
    const observer = new MutationObserver((mutations) => {
      mutations.forEach((mutation) => {
        if (mutation.attributeName === 'class') {
          const bodyHasDark = document.body.classList.contains('dark-theme');
          if (bodyHasDark !== this.isDarkMode()) {
            this.isDarkMode.set(bodyHasDark);
          }
        }
      });
    });

    observer.observe(document.body, { attributes: true, attributeFilter: ['class'] });
  }

  toggleTheme(): void {
    this.isDarkMode.update(prev => !prev);
  }

  setTheme(dark: boolean): void {
    this.isDarkMode.set(dark);
  }
}
