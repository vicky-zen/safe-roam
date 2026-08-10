import { Injectable, signal, effect } from '@angular/core';

@Injectable({
  providedIn: 'root'
})
export class ThemeService {
  readonly isDark = signal<boolean>(false);

  constructor() {
    // Check session storage or preferences
    const savedTheme = sessionStorage.getItem('sr_theme');
    const systemPrefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    const dark = savedTheme === 'dark' || (!savedTheme && systemPrefersDark);
    
    this.isDark.set(dark);

    // Apply class to body in a reactive effect
    effect(() => {
      const darkActive = this.isDark();
      if (darkActive) {
        document.body.classList.add('dark-theme');
        document.body.setAttribute('data-theme', 'dark');
        sessionStorage.setItem('sr_theme', 'dark');
      } else {
        document.body.classList.remove('dark-theme');
        document.body.removeAttribute('data-theme');
        sessionStorage.setItem('sr_theme', 'light');
      }
    });
  }

  toggleTheme(): void {
    this.isDark.update(current => !current);
  }

  setTheme(dark: boolean): void {
    this.isDark.set(dark);
  }
}
