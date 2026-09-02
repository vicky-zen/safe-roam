import { Component, OnInit, signal, computed, inject } from '@angular/core';
import { AdminService } from '../../services/admin.service';
import { HeaderService } from '../../services/header.service';
import { ChartModule } from 'primeng/chart';
import { CardModule } from 'primeng/card';
import { ButtonModule } from 'primeng/button';
import { SafeIconComponent } from '../ui/safe-icon/safe-icon.component';

interface DataPoint {
  date: string;
  count: number;
}

interface BreakdownPoint {
  type?: string;
  category?: string;
  count: number;
}

@Component({
  selector: 'app-analytics',
  standalone: true,
  imports: [ChartModule, CardModule, ButtonModule, SafeIconComponent],
  templateUrl: './analytics.component.html',
  styleUrl: './analytics.component.scss'
})
export class AnalyticsComponent implements OnInit {
  private headerService = inject(HeaderService);
  signups = signal<DataPoint[]>([]);
  journeys = signal<DataPoint[]>([]);
  alerts = signal<DataPoint[]>([]);
  zones = signal<DataPoint[]>([]);
  alertBreakdown = signal<BreakdownPoint[]>([]);
  zoneBreakdown = signal<BreakdownPoint[]>([]);
  
  isLoading = signal(true);
  errorMessage = signal<string | null>(null);

  totalSignups = computed(() => this.signups().reduce((sum, p) => sum + p.count, 0));
  totalJourneys = computed(() => this.journeys().reduce((sum, p) => sum + p.count, 0));
  totalAlerts = computed(() => this.alerts().reduce((sum, p) => sum + p.count, 0));
  totalZones = computed(() => this.zones().reduce((sum, p) => sum + p.count, 0));

  signupChartData = computed(() => this.buildLineChart(this.signups(), 'New Registrations', '#5E8A69'));
  journeyChartData = computed(() => this.buildLineChart(this.journeys(), 'Travel Sessions', '#242826'));
  alertsChartData = computed(() => this.buildBarChart(this.alerts(), 'SOS Signals', '#B03A3A'));
  zonesChartData = computed(() => this.buildBarChart(this.zones(), 'Danger Zones', '#D88663'));

  alertBreakdownChartData = computed(() => this.buildDoughnutChart(
    this.alertBreakdown().map(b => ({ label: this.formatLabel(b.type || ''), count: b.count })),
    ['#B03A3A', '#D88663', '#5E8A69', '#242826', '#EEDC82', '#9c3333', '#C7A27C']
  ));

  zoneBreakdownChartData = computed(() => this.buildDoughnutChart(
    this.zoneBreakdown().map(b => ({ label: this.formatLabel(b.category || ''), count: b.count })),
    ['#D88663', '#5E8A69', '#EEDC82', '#242826', '#C7A27C', '#B03A3A']
  ));

  chartOptions = {
    plugins: { legend: { display: false } },
    responsive: true,
    maintainAspectRatio: false
  };

  doughnutOptions = {
    plugins: {
      legend: {
        display: true,
        position: 'right',
        labels: {
          color: '#242826',
          font: { family: 'Satoshi', size: 11, weight: 'bold' }
        }
      }
    },
    responsive: true,
    maintainAspectRatio: false
  };

  constructor(private adminService: AdminService) {}

  ngOnInit(): void {
    this.headerService.actions.set([
      {
        label: 'Refresh Insights',
        icon: 'refresh',
        action: () => this.loadAnalytics(),
        ariaLabel: 'Refresh database analytics data'
      }
    ]);
    this.loadAnalytics();
  }

  loadAnalytics(): void {
    this.isLoading.set(true);
    this.adminService.getAnalytics().subscribe({
      next: (res) => {
        this.isLoading.set(false);
        if (res.success) {
          const d = res.data;
          this.signups.set(this.mapRawData(d.signups));
          this.journeys.set(this.mapRawData(d.journeys));
          this.alerts.set(this.mapRawData(d.alerts));
          this.zones.set(this.mapRawData(d.zones));
          this.alertBreakdown.set(this.mapBreakdownData(d.alertBreakdown));
          this.zoneBreakdown.set(this.mapBreakdownData(d.zoneBreakdown));
        }
      },
      error: (err) => {
        this.isLoading.set(false);
        this.errorMessage.set(err.error?.message || 'Failed to retrieve analytics.');
      }
    });
  }

  private mapRawData(raw: any[]): DataPoint[] {
    if (!raw || !Array.isArray(raw)) return [];
    return raw.map(item => ({
      date: new Date(item.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
      count: parseInt(item.count, 10) || 0
    }));
  }

  private mapBreakdownData(raw: any[]): BreakdownPoint[] {
    if (!raw || !Array.isArray(raw)) return [];
    return raw.map(item => ({
      type: item.type,
      category: item.category,
      count: parseInt(item.count, 10) || 0
    }));
  }

  private formatLabel(val: string): string {
    if (!val) return 'Unknown';
    return val.split('_').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
  }

  private buildLineChart(data: DataPoint[], label: string, color: string) {
    return {
      labels: data.map(d => d.date),
      datasets: [
        {
          label: label,
          data: data.map(d => d.count),
          fill: false,
          borderColor: color,
          tension: 0.4
        }
      ]
    };
  }

  private buildBarChart(data: DataPoint[], label: string, color: string) {
    return {
      labels: data.map(d => d.date),
      datasets: [
        {
          label: label,
          backgroundColor: color,
          data: data.map(d => d.count)
        }
      ]
    };
  }

  private buildDoughnutChart(data: { label: string; count: number }[], colors: string[]) {
    return {
      labels: data.map(d => d.label),
      datasets: [
        {
          data: data.map(d => d.count),
          backgroundColor: colors.slice(0, data.length),
          borderWidth: 0
        }
      ]
    };
  }
}
