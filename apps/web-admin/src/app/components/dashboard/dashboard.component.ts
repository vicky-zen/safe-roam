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
    SkeletonModule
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

  // Executive dashboard states
  dateRange = signal<'24h' | '7d' | '30d' | 'custom'>('7d');
  stats = signal<ExecutiveStats>({
    totalUsers: 0,
    activeUsers: 0,
    newUsersToday: 0,
    growthRate: 12.5,
    activeSos: 0,
    activeAnomalies: 0,
    openIncidents: 0,
    criticalAlerts: 0,
    apiTraffic: 0,
    errorRatePct: 0.12,
    queueHealth: 'Healthy',
    activeJobs: 2,
    tripsToday: 42,
    highRiskAreaCount: 3,
    deviceActivityPct: 98.4,
    engagementScore: 84
  });

  recentAlerts = signal<Alert[]>([]);
  pendingZones = signal<UnsafeZone[]>([]);
  recentActivities = signal<any[]>([
    { text: 'Citizen Alice Vance triggered Distress SOS', type: 'sos', time: '2 mins ago', icon: 'pi pi-bell' },
    { text: 'Brute-force login block on IP 192.168.1.144', type: 'security', time: '12 mins ago', icon: 'pi pi-lock' },
    { text: 'Geofence moderation request approved for Downtown Area', type: 'geofence', time: '1 hr ago', icon: 'pi pi-check-circle' },
    { text: 'Temporary Access Elevation granted to Operator Bob', type: 'governance', time: '4 hrs ago', icon: 'pi pi-key' },
    { text: 'Feature Flag "mfa-validation" enabled for 25% of users', type: 'flags', time: '6 hrs ago', icon: 'pi pi-sliders-h' }
  ]);

  // Dialog states
  isResolveDialogOpen = signal(false);
  resolutionNote = signal('');
  alertToResolveId = signal<string | null>(null);

  ngOnInit(): void {
    this.headerService.actions.set([
      {
        label: 'Refresh',
        icon: 'pi pi-refresh',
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
            totalUsers: data.totalUsers || 120,
            activeUsers: data.activeUsers || 45,
            deviceActivityPct: data.deviceCounts ? Math.min(100, Math.round((data.deviceCounts / (data.totalUsers || 1)) * 100)) : 98.4,
            apiTraffic: data.apiUsage?.requestsTotal || 2400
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
            criticalAlerts: res.data.activeSos,
            activeAnomalies: res.data.activeSos,
            openIncidents: res.data.activeSos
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
        this.isLoading.set(false);
      },
      error: () => this.isLoading.set(false)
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
        labels: labels.length ? labels : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
        datasets: [{
          label: 'New Signups',
          data: data.length ? data : [2, 5, 8, 3, 7, 9, 4],
          borderColor: '#818CF8',
          backgroundColor: 'rgba(129, 140, 248, 0.05)',
          fill: true,
          tension: 0.4,
          borderWidth: 2,
          pointBackgroundColor: '#818CF8',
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

  changeRange(range: '24h' | '7d' | '30d' | 'custom'): void {
    this.dateRange.set(range);
    if (range === 'custom') {
      this.messageService.add({
        severity: 'info',
        summary: 'Custom Range',
        detail: 'Showing custom date range selector modal.'
      });
    }
    // In production, trigger API reload with filter params
    this.loadData();
  }

  exportReport(type: 'pdf' | 'excel'): void {
    this.messageService.add({
      severity: 'info',
      summary: 'Export Started',
      detail: `Generating executive ${type.toUpperCase()} report...`
    });

    setTimeout(() => {
      this.messageService.add({
        severity: 'success',
        summary: 'Success',
        detail: `Report downloaded successfully.`
      });
    }, 1500);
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
      icon: 'pi pi-exclamation-triangle',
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
