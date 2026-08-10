import { Component, computed, signal, Input, Output, EventEmitter, inject, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule, Router, NavigationEnd } from '@angular/router';
import { AdminService } from '../../services/admin.service';
import { ThemeService } from '../../services/theme.service';


interface NotificationItem {
  id: string;
  title: string;
  desc: string;
  time: string;
  unread: boolean;
}

@Component({
  selector: 'app-page-header',
  standalone: true,
  imports: [CommonModule, RouterModule],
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

  isDarkMode = computed(() => this.themeService.isDark());
  isProfileMenuOpen = signal(false);
  isNotificationsOpen = signal(false);

  // Notifications feed
  notifications = signal<NotificationItem[]>([
    { id: '1', title: 'Critical SOS Anomaly', desc: 'Citizen Alice Vance triggered duress alarm', time: '2 mins ago', unread: true },
    { id: '2', title: 'Impossible Travel Alert', desc: 'Suspicious location change detected in Germany', time: '1 hr ago', unread: true },
    { id: '3', title: 'Temporary Grant Request', desc: 'Operator Bob requested elevation to Lead Admin', time: '4 hrs ago', unread: false }
  ]);
  
  unreadCount = computed(() => this.notifications().filter(n => n.unread).length);

  adminName = computed(() => this.adminService.admin()?.name || 'Administrator');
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
    this.isNotificationsOpen.update(v => !v);
  }

  markAllRead(): void {
    this.notifications.update(list => list.map(n => ({ ...n, unread: false })));
  }

  openCommandBar(): void {
    this.commandBarOpen.emit();
  }

  toggleTheme(): void {
    this.themeService.toggleTheme();
  }

  onLogout(): void {
    this.adminService.logout();
    this.router.navigate(['/login']);
  }
}
