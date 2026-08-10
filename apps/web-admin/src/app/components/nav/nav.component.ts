import { Component, signal, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { SidebarService } from '../../services/sidebar.service';

interface NavItem {
  label: string;
  icon: string;
  route: string;
  title: string;
  ariaLabel: string;
}

@Component({
  selector: 'app-nav',
  standalone: true,
  imports: [CommonModule, RouterModule],
  templateUrl: './nav.component.html',
  styleUrl: './nav.component.scss'
})
export class NavComponent {
  public sidebarService = inject(SidebarService);
  
  isMobileMenuOpen = signal(false);

  menuItems = signal<NavItem[]>([
    { label: 'Overview', icon: 'pi pi-chart-bar', route: '/dashboard', title: 'Overview', ariaLabel: 'Overview dashboard' },
    { label: 'Live Ops', icon: 'pi pi-globe', route: '/operations-live', title: 'Live Ops', ariaLabel: 'Live Operations' },
    { label: 'Travel Logs', icon: 'pi pi-map', route: '/journeys', title: 'Travel Logs', ariaLabel: 'Travel tracking' },
    { label: 'Citizens', icon: 'pi pi-users', route: '/users', title: 'Citizens', ariaLabel: 'Citizens dashboard' },
    { label: 'Distress Alerts', icon: 'pi pi-bell', route: '/alerts', title: 'Distress Alerts', ariaLabel: 'Active distress signals' },
    { label: 'Escalations', icon: 'pi pi-arrow-up-right', route: '/escalations', title: 'Escalations', ariaLabel: 'Escalations dashboard' },
    { label: 'Incidents', icon: 'pi pi-ticket', route: '/incidents', title: 'Incidents', ariaLabel: 'Support incident tickets' },
    { label: 'Risk & Fraud', icon: 'pi pi-exclamation-triangle', route: '/risk-fraud', title: 'Risk & Fraud', ariaLabel: 'Risk and fraud dashboard' },
    { label: 'Analytics', icon: 'pi pi-chart-line', route: '/analytics', title: 'Analytics', ariaLabel: 'Telemetry analytics' },
    { label: 'Security Logs', icon: 'pi pi-lock', route: '/security', title: 'Security Logs', ariaLabel: 'Security logs' },
    { label: 'SQL Explorer', icon: 'pi pi-database', route: '/data-explorer', title: 'SQL Explorer', ariaLabel: 'Database relational explorer' },
    { label: 'Audit Logs', icon: 'pi pi-list', route: '/audit-logs', title: 'Audit Logs', ariaLabel: 'Audit logs tracking' },
    { label: 'Webhooks', icon: 'pi pi-link', route: '/webhooks', title: 'Webhooks', ariaLabel: 'Webhook integrations' },
    { label: 'Automations', icon: 'pi pi-cog', route: '/automation', title: 'Automations', ariaLabel: 'Automations configurator' },
    { label: 'Feature Flags', icon: 'pi pi-sliders-h', route: '/feature-flags', title: 'Feature Flags', ariaLabel: 'Feature rollouts board' }
  ]);

  toggleMobileMenu(): void {
    this.isMobileMenuOpen.update(v => !v);
  }

  closeMobileMenu(): void {
    this.isMobileMenuOpen.set(false);
  }

  toggleSidebarCollapse(): void {
    this.sidebarService.toggle();
  }
}
