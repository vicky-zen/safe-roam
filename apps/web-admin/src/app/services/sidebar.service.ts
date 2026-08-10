import { Injectable, signal, effect } from '@angular/core';

@Injectable({
  providedIn: 'root'
})
export class SidebarService {
  private readonly COLLAPSED_KEY = 'sr_sidebar_collapsed';
  
  isCollapsed = signal<boolean>(false);

  constructor() {
    // Check local storage for preference
    const saved = localStorage.getItem(this.COLLAPSED_KEY);
    if (saved) {
      this.isCollapsed.set(saved === 'true');
    }

    // Reactively save state
    effect(() => {
      localStorage.setItem(this.COLLAPSED_KEY, String(this.isCollapsed()));
    });
  }

  toggle(): void {
    this.isCollapsed.update(prev => !prev);
  }

  setCollapsed(collapsed: boolean): void {
    this.isCollapsed.set(collapsed);
  }
}
