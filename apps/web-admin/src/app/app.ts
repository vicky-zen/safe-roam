import { Component, signal, computed, HostListener, inject } from '@angular/core';
import { RouterOutlet, Router, NavigationEnd } from '@angular/router';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';

import { NavComponent } from './components/nav/nav.component';
import { PageHeaderComponent } from './components/page-header/page-header.component';
import { AdminService } from './services/admin.service';
import { HeaderService } from './services/header.service';
import { ThemeService } from './services/theme.service';
import { SidebarService } from './services/sidebar.service';
import { ToastModule } from 'primeng/toast';
import { ConfirmDialogModule } from 'primeng/confirmdialog';
import { slideInAnimation } from './app.animations';

interface CommandItem {
  icon: string;
  title: string;
  category: string;
  shortcut?: string;
  action: () => void;
}

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    RouterOutlet,
    NavComponent,
    PageHeaderComponent,
    ToastModule,
    ConfirmDialogModule
  ],
  templateUrl: './app.html',
  styleUrl: './app.scss',
  animations: [slideInAnimation]
})
export class App {
  protected readonly title = signal('SafeRoam Admin');
  
  private router = inject(Router);
  private adminService = inject(AdminService);
  public headerService = inject(HeaderService);
  private themeService = inject(ThemeService);
  public sidebarService = inject(SidebarService);
  
  isAuthenticated = computed(() => this.adminService.isAuthenticated());
  isSidebarCollapsed = computed(() => this.sidebarService.isCollapsed());
  showHeader = computed(() => !!this.headerService.title());

  constructor() {
    this.router.events.subscribe(event => {
      if (event instanceof NavigationEnd) {
        this.updateHeaderFromRoute();
      }
    });
  }

  private updateHeaderFromRoute() {
    this.headerService.reset();
    let route = this.router.routerState.root;
    while (route.firstChild) {
      route = route.firstChild;
    }
    const data = route.snapshot.data;
    if (data && data['header']) {
      const header = data['header'];
      this.headerService.title.set(header.title || '');
      this.headerService.description.set(header.description || '');
      this.headerService.badgeText.set(header.badgeText || '');
      this.headerService.badgeClass.set(header.badgeClass || '');
      this.headerService.showProfile.set(header.showProfile !== false);
      this.headerService.showBreadcrumb.set(header.showBreadcrumb !== false);
    }
  }

  // Command Bar State
  isCommandBarOpen = signal(false);
  commandSearchQuery = signal('');
  focusedItemIndex = signal(0);

  // Command Deck Listing
  private readonly rawCommands = computed<CommandItem[]>(() => [
    // 1. Navigation Commands
    {
      icon: 'pi pi-chart-bar',
      title: 'Go to Overview',
      category: 'Navigation',
      shortcut: 'G O',
      action: () => this.navigate('/dashboard')
    },
    {
      icon: 'pi pi-bell',
      title: 'Go to Alerts',
      category: 'Navigation',
      shortcut: 'G D',
      action: () => this.navigate('/alerts')
    },
    {
      icon: 'pi pi-map',
      title: 'Go to Travel',
      category: 'Navigation',
      shortcut: 'G T',
      action: () => this.navigate('/journeys')
    },
    {
      icon: 'pi pi-map-marker',
      title: 'Go to Zones',
      category: 'Navigation',
      shortcut: 'G Z',
      action: () => this.navigate('/zones')
    },
    {
      icon: 'pi pi-users',
      title: 'Go to Citizens',
      category: 'Navigation',
      shortcut: 'G C',
      action: () => this.navigate('/users')
    },
    {
      icon: 'pi pi-bolt',
      title: 'Go to Escalations',
      category: 'Navigation',
      shortcut: 'G E',
      action: () => this.navigate('/escalations')
    },
    {
      icon: 'pi pi-chart-line',
      title: 'Go to Analytics',
      category: 'Navigation',
      shortcut: 'G A',
      action: () => this.navigate('/analytics')
    },
    {
      icon: 'pi pi-shield',
      title: 'Go to Audit Logs',
      category: 'Navigation',
      shortcut: 'G L',
      action: () => this.navigate('/audit-logs')
    },
    {
      icon: 'pi pi-map',
      title: 'Go to Live Ops',
      category: 'Navigation',
      shortcut: 'G M',
      action: () => this.navigate('/operations-live')
    },
    {
      icon: 'pi pi-exclamation-triangle',
      title: 'Go to Risk',
      category: 'Navigation',
      shortcut: 'G F',
      action: () => this.navigate('/risk-fraud')
    },
    {
      icon: 'pi pi-briefcase',
      title: 'Go to Incidents',
      category: 'Navigation',
      shortcut: 'G I',
      action: () => this.navigate('/incidents')
    },
    {
      icon: 'pi pi-key',
      title: 'Go to Governance',
      category: 'Navigation',
      shortcut: 'G G',
      action: () => this.navigate('/governance')
    },
    {
      icon: 'pi pi-sliders-h',
      title: 'Go to Flags',
      category: 'Navigation',
      shortcut: 'G P',
      action: () => this.navigate('/feature-flags')
    },
    {
      icon: 'pi pi-database',
      title: 'Go to Explorer',
      category: 'Navigation',
      shortcut: 'G S',
      action: () => this.navigate('/data-explorer')
    },
    {
      icon: 'pi pi-cog',
      title: 'Go to Automation',
      category: 'Navigation',
      shortcut: 'G U',
      action: () => this.navigate('/automation')
    },
    {
      icon: 'pi pi-lock',
      title: 'Go to Security',
      category: 'Navigation',
      shortcut: 'G Y',
      action: () => this.navigate('/security')
    },

    // 2. Operator Actions
    {
      icon: 'pi pi-plus-circle',
      title: 'Create New Support Incident Ticket',
      category: 'Operations',
      shortcut: 'C I',
      action: () => this.navigate('/incidents')
    },
    {
      icon: 'pi pi-user-plus',
      title: 'Request Temporary Access Elevation Grant',
      category: 'Operations',
      shortcut: 'R A',
      action: () => this.navigate('/governance')
    },
    {
      icon: 'pi pi-eye-slash',
      title: 'Review Risk Anomalies',
      category: 'Operations',
      shortcut: 'R R',
      action: () => this.navigate('/risk-fraud')
    },
    {
      icon: 'pi pi-cog',
      title: 'Trigger Background Jobs Audit Sync',
      category: 'Operations',
      shortcut: 'T B',
      action: () => this.navigate('/automation')
    },

    // 3. System Actions
    {
      icon: 'pi pi-sun',
      title: 'Toggle Visual Theme (Light/Dark)',
      category: 'System',
      shortcut: 'T T',
      action: () => this.toggleTheme()
    },
    {
      icon: 'pi pi-download',
      title: 'Download Recent Audit Records',
      category: 'System',
      shortcut: 'D D',
      action: () => this.onExportCsv()
    },
    {
      icon: 'pi pi-sign-out',
      title: 'Logout Securely',
      category: 'System',
      shortcut: 'Q Q',
      action: () => this.onLogout()
    }
  ]);

  onExportCsv(): void {
    this.adminService.getAuditLogs({ page: 1, limit: 100 }).subscribe({
      next: (response) => {
        const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), records: response.data ?? [] }, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const downloadAnchor = document.createElement('a');
        downloadAnchor.href = url;
        downloadAnchor.download = `saferoam-audit-${new Date().toISOString().slice(0, 10)}.json`;
        downloadAnchor.click();
        URL.revokeObjectURL(url);
      }
    });
  }

  filteredCommands = computed(() => {
    const query = this.commandSearchQuery().toLowerCase().trim();
    if (!query) return this.rawCommands();
    return this.rawCommands().filter(cmd => 
      cmd.title.toLowerCase().includes(query) || 
      cmd.category.toLowerCase().includes(query)
    );
  });

  prepareRoute(outlet: RouterOutlet) {
    return outlet && outlet.activatedRouteData && outlet.activatedRouteData['animation'];
  }

  // Keyboard shortcut listener
  @HostListener('window:keydown', ['$event'])
  handleKeyboardEvent(event: KeyboardEvent): void {
    if (!this.isAuthenticated()) return;

    // Toggle Command Bar with Ctrl+K or Cmd+K
    if ((event.ctrlKey || event.metaKey) && event.key === 'k') {
      event.preventDefault();
      this.toggleCommandBar();
      return;
    }

    if (this.isCommandBarOpen()) {
      if (event.key === 'Escape') {
        event.preventDefault();
        this.isCommandBarOpen.set(false);
      } else if (event.key === 'ArrowDown') {
        event.preventDefault();
        const nextIndex = (this.focusedItemIndex() + 1) % this.filteredCommands().length;
        this.focusedItemIndex.set(nextIndex);
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        const prevIndex = (this.focusedItemIndex() - 1 + this.filteredCommands().length) % this.filteredCommands().length;
        this.focusedItemIndex.set(prevIndex);
      } else if (event.key === 'Enter') {
        event.preventDefault();
        this.executeFocusedCommand();
      }
    }
  }

  toggleCommandBar(): void {
    this.commandSearchQuery.set('');
    this.focusedItemIndex.set(0);
    this.isCommandBarOpen.update(v => !v);
  }

  executeFocusedCommand(): void {
    const list = this.filteredCommands();
    const idx = this.focusedItemIndex();
    if (list[idx]) {
      list[idx].action();
      this.isCommandBarOpen.set(false);
    }
  }

  private navigate(path: string): void {
    this.router.navigate([path]);
  }

  private toggleTheme(): void {
    this.themeService.toggleTheme();
  }

  private onLogout(): void {
    this.adminService.logout();
    this.router.navigate(['/login']);
  }

  // AI Copilot Drawer State
  isCopilotOpen = signal(false);
  copilotInput = signal('');
  isCopilotLoading = signal(false);
  copilotMessages = signal<any[]>([
    {
      sender: 'assistant',
      text: 'Hello! I am your SafeRoam AI Assistant. Ask me about "unresolved tickets", "high risk users", "active incidents" or "active anomalies". How can I assist you today?',
      timestamp: new Date()
    }
  ]);

  toggleCopilotDrawer(): void {
    this.isCopilotOpen.update(v => !v);
  }

  sendCopilotQuery(): void {
    const query = this.copilotInput().trim();
    if (!query) return;

    // Add user message
    this.copilotMessages.update(msgs => [
      ...msgs,
      { sender: 'user', text: query, timestamp: new Date() }
    ]);
    this.copilotInput.set('');
    this.isCopilotLoading.set(true);

    this.adminService.queryAiCopilot(query).subscribe({
      next: (res) => {
        if (res.success && res.data) {
          this.copilotMessages.update(msgs => [
            ...msgs,
            {
              sender: 'assistant',
              text: res.data.answer,
              list: res.data.list || [],
              timestamp: new Date()
            }
          ]);
        } else {
          this.copilotMessages.update(msgs => [
            ...msgs,
            {
              sender: 'assistant',
              text: 'The query executed but did not return a valid payload response.',
              timestamp: new Date()
            }
          ]);
        }
        this.isCopilotLoading.set(false);
      },
      error: () => {
        this.copilotMessages.update(msgs => [
          ...msgs,
          {
            sender: 'assistant',
            text: 'Apologies, I encountered an internal error compiling your natural language search.',
            timestamp: new Date()
          }
        ]);
        this.isCopilotLoading.set(false);
      }
    });
  }
}
