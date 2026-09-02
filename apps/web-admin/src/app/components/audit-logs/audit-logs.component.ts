import { Component, OnInit, signal, computed, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { AdminService } from '../../services/admin.service';
import { HeaderService } from '../../services/header.service';
import { TableModule, TableLazyLoadEvent } from 'primeng/table';
import { ButtonModule } from 'primeng/button';
import { SkeletonModule } from 'primeng/skeleton';
import { SafeIconComponent } from '../ui/safe-icon/safe-icon.component';

@Component({
  selector: 'app-audit-logs',
  standalone: true,
  imports: [CommonModule, TableModule, ButtonModule, SkeletonModule, SafeIconComponent],
  templateUrl: './audit-logs.component.html',
  styleUrl: './audit-logs.component.scss'
})
export class AuditLogsComponent implements OnInit {
  private headerService = inject(HeaderService);
  logs = signal<any[]>([]);
  totalLogs = signal(0);
  page = signal(1);
  limit = signal(10);
  isLoading = signal(false);

  loadingRows = Array(10).fill({ isSkeleton: true });
  displayLogs = computed(() => {
    if (this.isLoading() && this.logs().length === 0) {
      return this.loadingRows;
    }
    return this.logs();
  });

  protected readonly Math = Math;

  constructor(private adminService: AdminService) {}

  ngOnInit(): void {
    this.headerService.actions.set([
      {
        label: 'Sync Log Stream',
        icon: 'refresh',
        action: () => this.loadLogs(),
        ariaLabel: 'Refresh compliance logs'
      }
    ]);
    this.loadLogs();
  }

  onLazyLoad(event: TableLazyLoadEvent): void {
    const first = event.first ?? 0;
    const rows = event.rows ?? 10;
    this.page.set(Math.floor(first / rows) + 1);
    this.limit.set(rows);
    this.loadLogs();
  }

  loadLogs(): void {
    this.isLoading.set(true);
    this.adminService.getAuditLogs({
      page: this.page(),
      limit: this.limit()
    }).subscribe({
      next: (res) => {
        this.isLoading.set(false);
        if (res.success) {
          this.logs.set(res.data);
          this.totalLogs.set(res.meta.total);
        }
      },
      error: () => this.isLoading.set(false)
    });
  }

  formatAction(action: string): string {
    if (!action) return 'Unknown Action';
    return action
      .split('.')
      .map(part => part.split('_').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' '))
      .join(': ');
  }

  formatDiff(diff: any): string {
    if (!diff) return '';
    try {
      return JSON.stringify(diff, null, 2);
    } catch {
      return String(diff);
    }
  }
}
