import { Injectable, signal } from '@angular/core';

export interface HeaderAction {
  label: string;
  icon?: string;
  action: () => void;
  ariaLabel?: string;
  class?: string;
}

@Injectable({
  providedIn: 'root'
})
export class HeaderService {
  title = signal<string>('');
  description = signal<string>('');
  badgeText = signal<string>('');
  badgeClass = signal<string>('');
  showProfile = signal<boolean>(true);
  showBreadcrumb = signal<boolean>(true);
  actions = signal<HeaderAction[]>([]);

  reset() {
    this.title.set('');
    this.description.set('');
    this.badgeText.set('');
    this.badgeClass.set('');
    this.showProfile.set(true);
    this.showBreadcrumb.set(true);
    this.actions.set([]);
  }
}
