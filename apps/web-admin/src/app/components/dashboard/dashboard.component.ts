import { Component, OnInit, signal, inject, AfterViewInit, ViewChild, ElementRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { AdminService, Alert, UnsafeZone } from '../../services/admin.service';
import { HeaderService } from '../../services/header.service';
import { CardModule } from 'primeng/card';
import { TableModule } from 'primeng/table';
import { ButtonModule } from 'primeng/button';
import { TagModule } from 'primeng/tag';
import { TooltipModule } from 'primeng/tooltip';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { SkeletonModule } from 'primeng/skeleton';
import { ConfirmationService, MessageService } from 'primeng/api';
import Chart from 'chart.js/auto';
import { SafeIconComponent } from '../ui/safe-icon/safe-icon.component';

interface ExecutiveStats {
  // Users
  totalUsers: number;
  activeUsers: number;
  newUsersToday: number;
  growthRate: number;
  // Safety
  activeSos: number;
  activeAnomalies: number;
  openIncidents: number;
  criticalAlerts: number;
  // Operations
  apiTraffic: number;
  errorRatePct: number;
  queueHealth: string;
  activeJobs: number;
  // Business
  tripsToday: number;
  highRiskAreaCount: number;
  deviceActivityPct: number;
  engagementScore: number;
}

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [
    CommonModule,
    RouterModule,
    FormsModule,
    CardModule,
    TableModule,
    ButtonModule,
    TagModule,
    TooltipModule,
    DialogModule,
    InputTextModule,
    SkeletonModule,
    SafeIconComponent
  ],
  templateUrl: './dashboard.component.html',
  styleUrl: './dashboard.component.scss'
})
export class DashboardComponent implements OnInit, AfterViewInit {
  private headerService = inject(HeaderService);
  private adminService = inject(AdminService);
  private confirmationService = inject(ConfirmationService);
  private messageService = inject(MessageService);

  @ViewChild('trendsChart') trendsChartRef!: ElementRef<HTMLCanvasElement>;
  private trendsChart: Chart | null = null;

  isLoading = signal(true);
  errorMessage = signal<string | null>(null);
  lastUpdated = signal('just now');

  // Executive dashboard states
  stats = signal<ExecutiveStats>({
    totalUsers: 0,
    activeUsers: 0,
    newUsersToday: 0,
    growthRate: 0,
    activeSos: 0,
    activeAnomalies: 0,
    openIncidents: 0,
    criticalAlerts: 0,
    apiTraffic: 0,
    errorRatePct: 0,
    queueHealth: 'Unknown',
    activeJobs: 0,
    tripsToday: 0,
    highRiskAreaCount: 0,
    deviceActivityPct: 0,
    engagementScore: 0
  });

  recentAlerts = signal<Alert[]>([]);
  pendingZones = signal<UnsafeZone[]>([]);
  recentActivities = signal<Array<{ text: string; type: string; time: string; icon: string }>>([]);

  // Dialog states
  isResolveDialogOpen = signal(false);
  resolutionNote = signal('');
  alertToResolveId = signal<string | null>(null);

  ngOnInit(): void {
    this.headerService.actions.set([
      {
        label: 'Refresh',
        icon: 'refresh',
        class: 'sr-btn-sm',
        action: () => this.loadData(),
        ariaLabel: 'Sync System telemetry data'
      }
    ]);
    this.loadData();
  }

  ngAfterViewInit(): void {
    // Initial chart rendering will be handled after data load
  }

  loadData(): void {
    this.isLoading.set(true);
    this.errorMessage.set(null);

    // Call metrics and lists
    this.adminService.getDashboard().subscribe({
      next: (res) => {
        if (res.success) {
          const data = res.data;
          this.stats.update(s => ({
            ...s,
            totalUsers: data.totalUsers ?? 0,
            activeUsers: data.activeUsers ?? 0,
            newUsersToday: data.newUsersToday ?? 0,
            growthRate: data.growthRate ?? 0,
            deviceActivityPct: data.totalUsers > 0 ? Math.min(100, Math.round(((data.deviceCounts ?? 0) / data.totalUsers) * 100)) : 0,
            apiTraffic: data.apiUsage?.requestsTotal ?? 0,
            errorRatePct: data.apiUsage?.errorRatePct ?? 0
          }));

          // Render/update trends chart if canvas is ready
          this.renderChart(data.loginTrends || []);
        }
      },
      error: (err) => this.messageService.add({ severity: 'error', summary: 'Error', detail: 'Failed to load executive stats' })
    });

    this.adminService.getDashboardStats().subscribe({
      next: (res) => {
        if (res.success) {
          this.stats.update(s => ({
            ...s,
            activeSos: res.data.activeSos,
            criticalAlerts: res.data.criticalAlerts,
            activeAnomalies: res.data.activeAnomalies,
            openIncidents: res.data.openIncidents,
            tripsToday: res.data.tripsToday,
            highRiskAreaCount: res.data.highRiskAreaCount,
            activeJobs: res.data.activeJobs,
            queueHealth: res.data.queueHealth
          }));
        }
      }
    });

    this.adminService.getDashboardRecentAlerts().subscribe({
      next: (res) => {
        if (res.success) {
          this.recentAlerts.set(res.data);
        }
      }
    });

    this.adminService.getDashboardPendingModeration().subscribe({
      next: (res) => {
        if (res.success) {
          this.pendingZones.set(res.data);
        }
        this.lastUpdated.set(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
        this.isLoading.set(false);
      },
      error: () => {
        this.lastUpdated.set(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
        this.isLoading.set(false);
      }
    });

    this.adminService.getAuditLogs({ page: 1, limit: 5 }).subscribe({
      next: (res) => {
        const rows = Array.isArray(res.data) ? res.data : [];
        this.recentActivities.set(rows.map((row: any) => ({
          text: `${row.admin?.name ?? 'System'} · ${String(row.action).replace(/[._]/g, ' ')}${row.actionTarget ? ` · ${row.actionTarget}` : ''}`,
          type: String(row.action).includes('security') || String(row.action).includes('login') ? 'security' : 'governance',
          time: new Date(row.createdAt).toLocaleString(),
          icon: String(row.action).includes('security') ? 'lock' : 'history'
        })));
      },
      error: () => this.recentActivities.set([])
    });
  }

  renderChart(trends: any[]): void {
    if (!this.trendsChartRef) return;
    const ctx = this.trendsChartRef.nativeElement.getContext('2d');
    if (!ctx) return;

    if (this.trendsChart) {
      this.trendsChart.destroy();
    }

    const labels = trends.map(t => new Date(t.date).toLocaleDateString(undefined, { weekday: 'short' }));
    const data = trends.map(t => t.count);

    this.trendsChart = new Chart(ctx, {
      type: 'line',
      data: {
        labels,
        datasets: [{
          label: 'New Signups',
          data,
          borderColor: '#E8354A',
          backgroundColor: 'rgba(232, 53, 74, 0.08)',
          fill: true,
          tension: 0.4,
          borderWidth: 2,
          pointBackgroundColor: '#E8354A',
          pointBorderColor: '#FAFAFA'
        }]
      },
      options: {
        responsive: true,
        plugins: {
          legend: { display: false }
        },
        scales: {
          y: { 
            beginAtZero: true, 
            grid: { color: 'rgba(255,255,255,0.04)' },
            ticks: { color: '#A1A1AA' }
          },
          x: { 
            grid: { display: false },
            ticks: { color: '#A1A1AA' }
          }
        }
      }
    });
  }

  exportReport(): void {
    const rows = Object.entries(this.stats()).map(([metric, value]) => `${metric},${JSON.stringify(value)}`);
    const blob = new Blob([`metric,value\n${rows.join('\n')}\n`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `saferoam-dashboard-${new Date().toISOString().slice(0, 10)}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  resolveAlert(id: string): void {
    this.alertToResolveId.set(id);
    this.resolutionNote.set('');
    this.isResolveDialogOpen.set(true);
  }

  confirmResolve(): void {
    const id = this.alertToResolveId();
    if (!id) return;

    const note = this.resolutionNote() || 'Resolved by administrator';
    this.adminService.resolveAlert(id, note).subscribe({
      next: (res) => {
        if (res.success) {
          this.messageService.add({ severity: 'success', summary: 'Success', detail: 'Alert resolved successfully.' });
          this.isResolveDialogOpen.set(false);
          this.loadData();
        }
      },
      error: (err) => this.messageService.add({ severity: 'error', summary: 'Error', detail: err.error?.message || 'Failed to resolve alert' })
    });
  }

  verifyZone(id: string, status: 'verified' | 'rejected'): void {
    const msg = status === 'verified' ? 'Verify this report?' : 'Reject this report?';
    this.confirmationService.confirm({
      message: msg,
      header: 'Confirm Moderation',
      accept: () => {
        this.adminService.verifyZone(id, status).subscribe({
          next: (res) => {
            if (res.success) {
              this.messageService.add({ severity: 'success', summary: 'Success', detail: `Unsafe zone report ${status === 'verified' ? 'verified' : 'rejected'}.` });
              this.loadData();
            }
          },
          error: (err) => this.messageService.add({ severity: 'error', summary: 'Error', detail: err.error?.message || 'Failed to update zone' })
        });
      }
    });
  }
}
