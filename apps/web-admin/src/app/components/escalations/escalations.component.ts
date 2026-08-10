import { Component, OnInit, signal, computed, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { AdminService, EscalationLog } from '../../services/admin.service';
import { HeaderService } from '../../services/header.service';
import { TableModule } from 'primeng/table';
import { ButtonModule } from 'primeng/button';
import { TagModule } from 'primeng/tag';
import { SkeletonModule } from 'primeng/skeleton';
import { ConfirmationService, MessageService } from 'primeng/api';

@Component({
  selector: 'app-escalations',
  standalone: true,
  imports: [CommonModule, TableModule, ButtonModule, TagModule, SkeletonModule],
  templateUrl: './escalations.component.html',
  styleUrl: './escalations.component.scss'
})
export class EscalationsComponent implements OnInit {
  private headerService = inject(HeaderService);
  escalations = signal<EscalationLog[]>([]);
  isLoading = signal(false);

  dummyEscalations = Array(10).fill({ isSkeleton: true });
  displayEscalations = computed(() => {
    if (this.isLoading() && this.escalations().length === 0) {
      return this.dummyEscalations;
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
        icon: 'pi pi-refresh',
        action: () => this.loadEscalations(),
        ariaLabel: 'Sync response escalations feed'
      }
    ]);
    this.loadEscalations();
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
      error: () => this.isLoading.set(false)
    });
  }

  forceEscalate(id: string): void {
    this.confirmationService.confirm({
      message: 'Force-increase the escalation tier level for this traveling session? This will send additional alerts to priority contacts.',
      header: 'Confirm Escalation',
      icon: 'pi pi-exclamation-triangle',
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
      icon: 'pi pi-check-circle',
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
