import { Routes } from '@angular/router';
import { adminGuard } from './admin.guard';

export const routes: Routes = [
  {
    path: 'login',
    loadComponent: () => import('./components/login/login.component').then(m => m.LoginComponent),
    data: { animation: 'LoginPage' }
  },
  {
    path: '',
    canActivate: [adminGuard],
      children: [
      {
        path: 'dashboard',
        loadComponent: () => import('./components/dashboard/dashboard.component').then(m => m.DashboardComponent),
        data: { 
          animation: 'DashboardPage',
          header: {
            title: 'Overview',
            description: 'Real-time telemetry, active citizens, and zone moderation.'
          }
        }
      },
      {
        path: 'users',
        loadComponent: () => import('./components/users/users.component').then(m => m.UsersComponent),
        data: { 
          animation: 'UsersPage',
          header: {
            title: 'Citizens',
            description: 'Protected citizen profiles, travel logs, and emergency contacts.'
          }
        }
      },
      {
        path: 'journeys',
        loadComponent: () => import('./components/journeys/journeys.component').then(m => m.JourneysComponent),
        data: { 
          animation: 'JourneysPage',
          header: {
            title: 'Travel',
            description: 'Real-time geofence tracking loops and active travel timers.'
          }
        }
      },
      {
        path: 'alerts',
        loadComponent: () => import('./components/alerts/alerts.component').then(m => m.AlertsComponent),
        data: { 
          animation: 'AlertsPage',
          header: {
            title: 'Alerts',
            description: 'Distress signals triage queue and anomaly telemetry.'
          }
        }
      },
      {
        path: 'zones',
        loadComponent: () => import('./components/zones/zones.component').then(m => m.ZonesComponent),
        data: { 
          animation: 'ZonesPage',
          header: {
            title: 'Zones',
            description: 'Audit citizen-reported danger zones and verify threat coordinates.'
          }
        }
      },
      {
        path: 'escalations',
        loadComponent: () => import('./components/escalations/escalations.component').then(m => m.EscalationsComponent),
        data: { 
          animation: 'EscalationsPage',
          header: {
            title: 'Escalations',
            description: 'Dispatch pathways, emergency contact alerts, and priority tiers.'
          }
        }
      },
      {
        path: 'analytics',
        loadComponent: () => import('./components/analytics/analytics.component').then(m => m.AnalyticsComponent),
        data: { 
          animation: 'AnalyticsPage',
          header: {
            title: 'Analytics',
            description: 'Safety telemetry charts, SOS triggers distributions, and statistics.'
          }
        }
      },
      {
        path: 'audit-logs',
        loadComponent: () => import('./components/audit-logs/audit-logs.component').then(m => m.AuditLogsComponent),
        data: { 
          animation: 'AuditLogsPage',
          header: {
            title: 'Audit Logs',
            description: 'Administrative actions, compliance overrides, and compliance tracking.'
          }
        }
      },
      {
        path: 'operations-live',
        loadComponent: () => import('./components/operations-live/operations-live.component').then(m => m.OperationsLiveComponent),
        data: {
          animation: 'OperationsLivePage',
          header: {
            title: 'Live Ops',
            description: 'Real-time map tracking active users and distress events.'
          }
        }
      },
      {
        path: 'users/:id/intelligence',
        loadComponent: () => import('./components/user-intelligence/user-intelligence.component').then(m => m.UserIntelligenceComponent),
        data: {
          animation: 'UserIntelligencePage',
          header: {
            title: 'User Intel',
            description: 'Behavioral profiling, security records, and risk timelines.'
          }
        }
      },
      {
        path: 'risk-fraud',
        loadComponent: () => import('./components/risk-fraud/risk-fraud.component').then(m => m.RiskFraudComponent),
        data: {
          animation: 'RiskFraudPage',
          header: {
            title: 'Risk',
            description: 'Impossible travel logs, login anomalies, and threat indexes.'
          }
        }
      },
      {
        path: 'incidents',
        loadComponent: () => import('./components/incidents/incidents.component').then(m => m.IncidentsComponent),
        data: {
          animation: 'IncidentsPage',
          header: {
            title: 'Incidents',
            description: 'Alarms management, P1-P4 incidents, and support SLAs.'
          }
        }
      },
      {
        path: 'governance',
        loadComponent: () => import('./components/governance/governance.component').then(m => m.GovernanceComponent),
        data: {
          animation: 'GovernancePage',
          header: {
            title: 'Governance',
            description: 'Temporary privilege escalation grants and access logs.'
          }
        }
      },
      {
        path: 'feature-flags',
        loadComponent: () => import('./components/feature-flags/feature-flags.component').then(m => m.FeatureFlagsComponent),
        data: {
          animation: 'FeatureFlagsPage',
          header: {
            title: 'Flags',
            description: 'Targeted releases and percentage rollout control board.'
          }
        }
      },
      {
        path: 'data-explorer',
        loadComponent: () => import('./components/data-explorer/data-explorer.component').then(m => m.DataExplorerComponent),
        data: {
          animation: 'DataExplorerPage',
          header: {
            title: 'Explorer',
            description: 'Direct database modeling and relational queries execution.'
          }
        }
      },
      {
        path: 'automation',
        loadComponent: () => import('./components/automation/automation.component').then(m => m.AutomationComponent),
        data: {
          animation: 'AutomationPage',
          header: {
            title: 'Automation',
            description: 'System automated actions rules and alarm triggers.'
          }
        }
      },
      {
        path: 'security',
        loadComponent: () => import('./components/security-ops/security-ops.component').then(m => m.SecurityOpsComponent),
        data: {
          animation: 'SecurityOpsPage',
          header: {
            title: 'Security',
            description: 'Login attempts audit and malicious IP blacklists.'
          }
        }
      },
      {
        path: 'webhooks',
        loadComponent: () => import('./components/webhooks/webhooks.component').then(m => m.WebhooksComponent),
        data: {
          animation: 'WebhooksPage',
          header: {
            title: 'Webhooks',
            description: 'HTTP callbacks for external system integrations.'
          }
        }
      },
      {
        path: '',
        redirectTo: 'dashboard',
        pathMatch: 'full'
      }
    ]
  },
  {
    path: '**',
    redirectTo: 'dashboard'
  }
];
