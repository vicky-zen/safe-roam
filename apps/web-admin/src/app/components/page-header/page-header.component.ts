import { Component, computed, signal, Input, Output, EventEmitter, inject, OnInit, DestroyRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule, Router, NavigationEnd } from '@angular/router';
import { AdminService, Alert } from '../../services/admin.service';
import { ThemeService } from '../../services/theme.service';
import { filter } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { SafeIconComponent } from '../ui/safe-icon/safe-icon.component';


interface NotificationItem {
  id: string;
  title: string;
  desc: string;
  time: string;
  active: boolean;
}

@Component({
  selector: 'app-page-header',
  standalone: true,
  imports: [CommonModule, RouterModule, SafeIconComponent],
  templateUrl: './page-header.component.html',
  styleUrl: './page-header.component.scss'
})
export class PageHeaderComponent implements OnInit {
  @Input() title: string = '';
  @Input() description: string = '';
  @Input() user: { name: string; role: string } | null = null;
  @Input() actions: any[] = [];
  @Input() showProfile: boolean = true;
  @Input() badgeText: string = '';
  @Input() badgeClass: string = 'sage';
  @Output() commandBarOpen = new EventEmitter<void>();

  private themeService = inject(ThemeService);
  private adminService = inject(AdminService);
  private router = inject(Router);
  private destroyRef = inject(DestroyRef);

  isDarkMode = computed(() => this.themeService.isDark());
  isProfileMenuOpen = signal(false);
  isNotificationsOpen = signal(false);

  notifications = signal<NotificationItem[]>([]);
  notificationsLoading = signal(false);
  notificationsError = signal('');
  activeAlertCount = computed(() => this.notifications().filter(item => item.active).length);
  sectionLabel = signal('Overview');

  adminName = computed(() => this.adminService.admin()?.name || 'Signed-in operator');
  adminRole = computed(() => {
    const role = this.adminService.admin()?.role;
    if (!role) return 'Staff';
    return role.split('_').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
  });

  displayUser = computed(() => {
    if (this.user) {
      return this.user;
    }
    return {
      name: this.adminName(),
      role: this.adminRole()
    };
  });

  ngOnInit(): void {
    this.updateSectionLabel(this.router.url);
    this.router.events.pipe(
      filter((event): event is NavigationEnd => event instanceof NavigationEnd),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(event => this.updateSectionLabel(event.urlAfterRedirects));
    this.loadNotifications();
  }

  loadNotifications(): void {
    this.notificationsLoading.set(true);
    this.notificationsError.set('');
    this.adminService.getDashboardRecentAlerts().subscribe({
      next: (response) => {
        this.notifications.set((response.data ?? []).map(alert => this.toNotification(alert)));
        this.notificationsLoading.set(false);
      },
      error: () => {
        this.notifications.set([]);
        this.notificationsError.set('The operations feed could not be loaded.');
        this.notificationsLoading.set(false);
      }
    });
  }

  toggleProfileMenu(event: MouseEvent): void {
    event.stopPropagation();
    this.isProfileMenuOpen.update(v => !v);
  }

  closeProfileMenu(event?: MouseEvent): void {
    if (event) {
      event.stopPropagation();
    }
    this.isProfileMenuOpen.set(false);
  }

  toggleNotifications(event: MouseEvent): void {
    event.stopPropagation();
    const willOpen = !this.isNotificationsOpen();
    this.isNotificationsOpen.set(willOpen);
    if (willOpen) this.loadNotifications();
  }

  openCommandBar(): void {
    this.commandBarOpen.emit();
  }

  toggleTheme(event?: MouseEvent): void {
    this.themeService.toggleTheme(event);
  }

  onLogout(): void {
    try {
      sessionStorage.removeItem('sr_admin_had_session');
    } catch {
      // Ignore storage restrictions
    }
    this.adminService.logout();
    this.router.navigate(['/login']);
  }

  private toNotification(alert: Alert): NotificationItem {
    const type = this.label(alert.alertType || alert.triggerType || 'Safety alert');
    const severity = alert.severity ? this.label(alert.severity) : 'Unclassified';
    const status = this.label(alert.status);
    const user = alert.user?.name || 'User record';
    return {
      id: alert.id,
      title: `${severity} · ${type}`,
      desc: `${user} · ${status}`,
      time: this.relativeTime(alert.createdAt),
      active: ['active', 'pending', 'escalating', 'manual_handoff_requested'].includes(alert.status)
    };
  }

  private label(value: string): string {
    return value.replace(/_/g, ' ').replace(/\b\w/g, char => char.toUpperCase());
  }

  private updateSectionLabel(url: string): void {
    const path = url.split('?')[0].split('/').filter(Boolean);
    const root = path[0] || 'dashboard';
    const sections: Record<string, string> = {
      dashboard: 'Overview',
      users: path.includes('intelligence') ? 'User intelligence' : 'People',
      journeys: 'Monitoring',
      alerts: 'Response',
      zones: 'Safety map',
      escalations: 'Dispatch',
      analytics: 'Insights',
      'audit-logs': 'Governance',
      'operations-live': 'Live operations',
      'risk-fraud': 'Risk',
      incidents: 'Response',
      governance: 'Access control',
      'feature-flags': 'Platform',
      'data-explorer': 'Data',
      automation: 'Platform',
      security: 'Security',
      webhooks: 'Integrations'
    };
    this.sectionLabel.set(sections[root] || 'Operations');
  }

  private relativeTime(value: string): string {
    const timestamp = new Date(value).getTime();
    if (!Number.isFinite(timestamp)) return 'Time unavailable';
    const seconds = Math.round((timestamp - Date.now()) / 1000);
    const formatter = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
    if (Math.abs(seconds) < 60) return formatter.format(seconds, 'second');
    const minutes = Math.round(seconds / 60);
    if (Math.abs(minutes) < 60) return formatter.format(minutes, 'minute');
    const hours = Math.round(minutes / 60);
    if (Math.abs(hours) < 24) return formatter.format(hours, 'hour');
    return formatter.format(Math.round(hours / 24), 'day');
  }
}
