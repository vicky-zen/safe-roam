import { Component, HostListener, OnInit, signal, computed, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AdminService, Alert } from '../../services/admin.service';
import { HeaderService } from '../../services/header.service';
import { TableModule, TableLazyLoadEvent } from 'primeng/table';
import { ButtonModule } from 'primeng/button';
import { TagModule } from 'primeng/tag';
import { SkeletonModule } from 'primeng/skeleton';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { MessageService } from 'primeng/api';
import { SafeIconComponent } from '../ui/safe-icon/safe-icon.component';

@Component({
  selector: 'app-alerts',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    TableModule,
    ButtonModule,
    TagModule,
    SkeletonModule,
    DialogModule,
    InputTextModule,
    SafeIconComponent
  ],
  templateUrl: './alerts.component.html',
  styleUrl: './alerts.component.scss'
})
export class AlertsComponent implements OnInit {
  private headerService = inject(HeaderService);
  alerts = signal<Alert[]>([]);
  totalAlerts = signal(0);
  page = signal(1);
  limit = signal(10);
  isLoading = signal(false);

  // Redesign: Selected alert for incident control pane
  selectedAlert = signal<Alert | null>(null);

  // Computed data feed for PrimeNG table loading skeletons
  loadingRows = Array(10).fill({ isSkeleton: true });
  displayAlerts = computed(() => {
    if (this.isLoading() && this.alerts().length === 0) {
      return this.loadingRows;
    }
    return this.alerts();
  });

  // Custom Resolution Dialog states
  isResolveDialogOpen = signal(false);
  resolutionNote = signal('');
  alertToResolveId = signal<string | null>(null);

  constructor(
    private adminService: AdminService,
    private messageService: MessageService
  ) {}

  ngOnInit(): void {
    this.headerService.actions.set([
      {
        label: 'Sync alerts',
        icon: 'refresh',
        action: () => this.loadAlerts(),
        ariaLabel: 'Sync alerts feed'
      }
    ]);
  }

  onLazyLoad(event: TableLazyLoadEvent): void {
    const first = event.first ?? 0;
    const rows = event.rows ?? 10;
    this.page.set(Math.floor(first / rows) + 1);
    this.limit.set(rows);
    this.loadAlerts();
  }

  canResolveAlert(): boolean {
    return this.adminService.hasPermission('alerts:resolve');
  }

  loadAlerts(): void {
    this.isLoading.set(true);
    this.adminService.getAlerts({ page: this.page(), limit: this.limit() }).subscribe({
      next: (res) => {
        this.isLoading.set(false);
        if (res.success) {
          this.alerts.set(res.data);
          this.totalAlerts.set(res.meta.total);

          // Redesign: auto select first alert if none is selected
          if (res.data.length > 0) {
            const currentSelected = this.selectedAlert();
            const stillExists = currentSelected ? res.data.find((a: any) => a.id === currentSelected.id) : null;
            if (!stillExists) {
              this.selectedAlert.set(res.data[0]);
            } else {
              this.selectedAlert.set(stillExists);
            }
          } else {
            this.selectedAlert.set(null);
          }
        }
      },
      error: (err) => {
        this.isLoading.set(false);
        this.messageService.add({ severity: 'error', summary: 'Access error', detail: err?.error?.message || 'Unable to load alerts.' });
      }
    });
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
          this.messageService.add({ severity: 'success', summary: 'Resolved', detail: 'Distress event marked as resolved.' });
          this.isResolveDialogOpen.set(false);
          
          // Redesign: update local selectedAlert state if resolved
          const currentSelected = this.selectedAlert();
          if (currentSelected && currentSelected.id === id) {
            this.selectedAlert.set({
              ...currentSelected,
              status: 'resolved',
              resolvedAt: new Date().toISOString(),
              resolutionNote: note
            });
          }
          this.loadAlerts();
        }
      },
      error: (err) => this.messageService.add({ severity: 'error', summary: 'Error', detail: err.error?.message || 'Failed to resolve distress alert' })
    });
  }

  @HostListener('window:keydown', ['$event'])
  handleKeydown(event: KeyboardEvent): void {
    if (event.key.toLowerCase() !== 'r') return;
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    if (this.isResolveDialogOpen()) return;
    if (!this.canResolveAlert()) return;

    const target = event.target as HTMLElement | null;
    if (this.isInteractiveOrDialogContext(target)) return;

    const activeEl = typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null;
    if (activeEl && activeEl !== target && this.isInteractiveOrDialogContext(activeEl)) return;

    if (typeof document !== 'undefined' && document.querySelector('[role="dialog"], .p-dialog')) {
      return;
    }

    const active = this.selectedAlert();
    if (active?.status === 'active') {
      event.preventDefault();
      this.resolveAlert(active.id);
    }
  }

  private isInteractiveOrDialogContext(el: HTMLElement | null): boolean {
    if (!el) return false;
    const tag = el.tagName?.toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    if (el.isContentEditable) return true;
    if (typeof el.closest === 'function') {
      if (el.closest('input, textarea, select, [contenteditable="true"], [role="dialog"], .p-dialog')) {
        return true;
      }
    }
    return false;
  }

}
