import { Component, signal, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { SidebarService } from '../../services/sidebar.service';
import { SafeIconComponent } from '../ui/safe-icon/safe-icon.component';

interface NavItem {
  label: string;
  icon: string;
  route: string;
  title: string;
  ariaLabel: string;
}

interface NavGroup {
  label: string;
  items: NavItem[];
}

@Component({
  selector: 'app-nav',
  standalone: true,
  imports: [CommonModule, RouterModule, SafeIconComponent],
  templateUrl: './nav.component.html',
  styleUrl: './nav.component.scss'
})
export class NavComponent {
  public sidebarService = inject(SidebarService);
  
  isMobileMenuOpen = signal(false);

  navigationGroups = signal<NavGroup[]>([
    {
      label: 'Monitor',
      items: [
        { label: 'Overview', icon: 'chart-bar', route: '/dashboard', title: 'Overview', ariaLabel: 'Overview dashboard' },
        { label: 'Live operations', icon: 'globe', route: '/operations-live', title: 'Live operations', ariaLabel: 'Live Operations' },
        { label: 'Travel logs', icon: 'map', route: '/journeys', title: 'Travel logs', ariaLabel: 'Travel tracking' }
      ]
    },
    {
      label: 'Safety response',
      items: [
        { label: 'Distress alerts', icon: 'bell', route: '/alerts', title: 'Distress alerts', ariaLabel: 'Active distress signals' },
        { label: 'Escalations', icon: 'arrow-up-right', route: '/escalations', title: 'Escalations', ariaLabel: 'Escalations dashboard' },
        { label: 'Incidents', icon: 'ticket', route: '/incidents', title: 'Incidents', ariaLabel: 'Support incident tickets' },
        { label: 'Citizens', icon: 'users', route: '/users', title: 'Citizens', ariaLabel: 'Citizens dashboard' }
      ]
    },
    {
      label: 'Intelligence',
      items: [
        { label: 'Risk & fraud', icon: 'exclamation-triangle', route: '/risk-fraud', title: 'Risk & fraud', ariaLabel: 'Risk and fraud dashboard' },
        { label: 'Analytics', icon: 'chart-line', route: '/analytics', title: 'Analytics', ariaLabel: 'Telemetry analytics' },
        { label: 'Security logs', icon: 'lock', route: '/security', title: 'Security logs', ariaLabel: 'Security logs' },
        { label: 'Audit logs', icon: 'list', route: '/audit-logs', title: 'Audit logs', ariaLabel: 'Audit logs tracking' }
      ]
    },
    {
      label: 'Platform',
      items: [
        { label: 'Data explorer', icon: 'database', route: '/data-explorer', title: 'Data explorer', ariaLabel: 'Database relational explorer' },
        { label: 'Webhooks', icon: 'link', route: '/webhooks', title: 'Webhooks', ariaLabel: 'Webhook integrations' },
        { label: 'Automations', icon: 'cog', route: '/automation', title: 'Automations', ariaLabel: 'Automations configurator' },
        { label: 'Feature flags', icon: 'sliders-horizontal', route: '/feature-flags', title: 'Feature flags', ariaLabel: 'Feature rollouts board' }
      ]
    }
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
