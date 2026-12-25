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
  nextCursor = signal<string | null>(null);
  hasMore = signal(false);
  private currentCursor: string | null = null;
  private cursorStack: Array<string | null> = [];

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
        action: () => this.refreshFromStart(),
        ariaLabel: 'Refresh compliance logs'
      }
    ]);
    this.loadLogs();
  }

  onLazyLoad(event: TableLazyLoadEvent): void {
    const rows = event.rows ?? 10;
    if (rows !== this.limit()) {
      this.limit.set(rows);
      this.refreshFromStart();
    }
  }

  refreshFromStart(): void {
    this.page.set(1);
    this.currentCursor = null;
    this.cursorStack = [];
    this.loadLogs();
  }

  nextPage(): void {
    const cursor = this.nextCursor();
    if (this.hasMore() && cursor) {
      this.cursorStack.push(this.currentCursor);
      this.currentCursor = cursor;
      this.page.set(this.page() + 1);
      this.loadLogs();
      return;
    }
    if (this.page() * this.limit() < this.totalLogs()) {
      this.page.set(this.page() + 1);
      this.loadLogs();
    }
  }

  prevPage(): void {
    if (this.page() <= 1) return;
    if (this.cursorStack.length > 0) {
      this.currentCursor = this.cursorStack.pop() ?? null;
    } else {
      this.currentCursor = null;
    }
    this.page.set(this.page() - 1);
    this.loadLogs();
  }

  loadLogs(): void {
    this.isLoading.set(true);
    const params: { page?: number; limit: number; cursor?: string } = this.currentCursor
      ? { limit: this.limit(), cursor: this.currentCursor }
      : { page: this.page(), limit: this.limit() };
    this.adminService.getAuditLogs(params).subscribe({
      next: (res) => {
        this.isLoading.set(false);
        if (res.success) {
          this.logs.set(res.data);
          this.totalLogs.set(res.meta.total ?? res.data.length);
          this.nextCursor.set(res.meta.nextCursor ?? null);
          this.hasMore.set(Boolean(res.meta.hasMore));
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
