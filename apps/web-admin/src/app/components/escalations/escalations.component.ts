import { Component, OnInit, signal, computed, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { AdminService, EscalationLog } from '../../services/admin.service';
import { HeaderService } from '../../services/header.service';
import { TableModule } from 'primeng/table';
import { ButtonModule } from 'primeng/button';
import { TagModule } from 'primeng/tag';
import { SkeletonModule } from 'primeng/skeleton';
import { ConfirmationService, MessageService } from 'primeng/api';
import { SafeIconComponent } from '../ui/safe-icon/safe-icon.component';

@Component({
  selector: 'app-escalations',
  standalone: true,
  imports: [CommonModule, TableModule, ButtonModule, TagModule, SkeletonModule, SafeIconComponent],
  templateUrl: './escalations.component.html',
  styleUrl: './escalations.component.scss'
})
export class EscalationsComponent implements OnInit {
  private headerService = inject(HeaderService);
  escalations = signal<EscalationLog[]>([]);
  isLoading = signal(false);

  loadingRows = Array(10).fill({ isSkeleton: true });
  displayEscalations = computed(() => {
    if (this.isLoading() && this.escalations().length === 0) {
      return this.loadingRows;
    }
    return this.escalations();
  });

  constructor(
    private adminService: AdminService,
    private confirmationService: ConfirmationService,
    private messageService: MessageService
  ) {}

  ngOnInit(): void {
    this.headerService.actions.set([
      {
        label: 'Refresh pathway matrix',
        icon: 'refresh',
        action: () => this.loadEscalations(),
        ariaLabel: 'Sync response escalations feed'
      }
    ]);
    this.loadEscalations();
  }

  canEscalate(): boolean {
    return this.adminService.hasPermission('escalations:escalate');
  }

  canResolveEscalation(): boolean {
    return this.adminService.hasPermission('escalations:resolve');
  }

  loadEscalations(): void {
    this.isLoading.set(true);
    this.adminService.getActiveEscalations().subscribe({
      next: (res) => {
        this.isLoading.set(false);
        if (res.success) {
          this.escalations.set(res.data);
        }
      },
      error: (err) => {
        this.isLoading.set(false);
        this.messageService.add({ severity: 'error', summary: 'Access error', detail: err?.error?.message || 'Unable to load escalations.' });
      }
    });
  }

  forceEscalate(id: string): void {
    this.confirmationService.confirm({
      message: 'Force-increase the escalation tier level for this traveling session? This will send additional alerts to priority contacts.',
      header: 'Confirm Escalation',
      accept: () => {
        this.adminService.forceEscalate(id).subscribe({
          next: (res) => {
            if (res.success) {
              this.messageService.add({ severity: 'success', summary: 'Success', detail: 'Escalation tier level increased successfully.' });
              this.loadEscalations();
            }
          },
          error: (err) => this.messageService.add({ severity: 'error', summary: 'Error', detail: err.error?.message || 'Failed to force escalate' })
        });
      }
    });
  }

  resolveEscalation(id: string): void {
    this.confirmationService.confirm({
      message: 'Mark parent alarm for this escalation chain as resolved? This terminates current SOS event and stops further notifications.',
      header: 'Confirm Resolution',
      accept: () => {
        this.adminService.resolveEscalation(id).subscribe({
          next: (res) => {
            if (res.success) {
              this.messageService.add({ severity: 'success', summary: 'Resolved', detail: 'Distress and escalation resolved.' });
              this.loadEscalations();
            }
          },
          error: (err) => this.messageService.add({ severity: 'error', summary: 'Error', detail: err.error?.message || 'Failed to resolve' })
        });
      }
    });
  }
}
