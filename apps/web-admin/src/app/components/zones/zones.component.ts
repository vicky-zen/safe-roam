import { Component, OnInit, signal, computed, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { AdminService, UnsafeZone } from '../../services/admin.service';
import { HeaderService } from '../../services/header.service';
import { TableModule } from 'primeng/table';
import { ButtonModule } from 'primeng/button';
import { TagModule } from 'primeng/tag';
import { SkeletonModule } from 'primeng/skeleton';
import { ConfirmationService, MessageService } from 'primeng/api';
import { SafeIconComponent } from '../ui/safe-icon/safe-icon.component';

@Component({
  selector: 'app-zones',
  standalone: true,
  imports: [CommonModule, TableModule, ButtonModule, TagModule, SkeletonModule, SafeIconComponent],
  templateUrl: './zones.component.html',
  styleUrl: './zones.component.scss'
})
export class ZonesComponent implements OnInit {
  private headerService = inject(HeaderService);
  zones = signal<UnsafeZone[]>([]);
  isLoading = signal(false);

  loadingRows = Array(10).fill({ isSkeleton: true });
  displayZones = computed(() => {
    if (this.isLoading() && this.zones().length === 0) {
      return this.loadingRows;
    }
    return this.zones();
  });

  activeTab = signal<'pending' | 'verified' | 'rejected'>('pending');
  filteredZones = computed(() => {
    return this.displayZones().filter(z => z.isSkeleton || z.verificationStatus === this.activeTab());
  });

  pendingCount = computed(() => {
    return this.zones().filter(z => z.verificationStatus === 'pending').length;
  });

  constructor(
    private adminService: AdminService,
    private confirmationService: ConfirmationService,
    private messageService: MessageService
  ) {}

  ngOnInit(): void {
    this.headerService.actions.set([
      {
        label: 'Sync geofences',
        icon: 'refresh',
        action: () => this.loadZones(),
        ariaLabel: 'Refresh zones list'
      }
    ]);
    this.loadZones();
  }

  canVerifyZone(): boolean {
    return this.adminService.hasPermission('zones:verify');
  }

  canDeleteZone(): boolean {
    return this.adminService.hasPermission('zones:delete');
  }

  loadZones(): void {
    this.isLoading.set(true);
    this.adminService.getZones().subscribe({
      next: (res) => {
        this.isLoading.set(false);
        if (res.success) {
          this.zones.set(res.data);
        }
      },
      error: (err) => {
        this.isLoading.set(false);
        this.messageService.add({ severity: 'error', summary: 'Access error', detail: err?.error?.message || 'Unable to load zones.' });
      }
    });
  }

  verifyZone(id: string, status: 'verified' | 'rejected'): void {
    const actionText = status === 'verified' ? 'approve and verify' : 'reject';
    this.confirmationService.confirm({
      message: `Are you sure you want to ${actionText} this reported zone?`,
      header: 'Confirm Moderation',
      accept: () => {
        this.adminService.verifyZone(id, status).subscribe({
          next: (res) => {
            if (res.success) {
              this.messageService.add({ severity: 'success', summary: 'Success', detail: `Report marked as ${status}.` });
              this.loadZones();
            }
          },
          error: (err) => this.messageService.add({ severity: 'error', summary: 'Error', detail: err.error?.message || 'Moderation action failed' })
        });
      }
    });
  }

  deleteZone(id: string): void {
    this.confirmationService.confirm({
      message: 'Are you sure you want to delete/purge this unsafe zone report from the database? This is soft remove.',
      header: 'Confirm Deletion',
      accept: () => {
        this.adminService.deleteZone(id).subscribe({
          next: (res) => {
            if (res.success) {
              this.messageService.add({ severity: 'success', summary: 'Deleted', detail: 'Report permanently removed from safety indexes.' });
              this.loadZones();
            }
          },
          error: (err) => this.messageService.add({ severity: 'error', summary: 'Error', detail: err.error?.message || 'Failed to delete report' })
        });
      }
    });
  }
}
