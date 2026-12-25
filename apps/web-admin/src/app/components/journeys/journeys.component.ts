import { Component, OnInit, signal, computed, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { AdminService, TravelSession } from '../../services/admin.service';
import { HeaderService } from '../../services/header.service';
import { TableModule, TableLazyLoadEvent } from 'primeng/table';
import { ButtonModule } from 'primeng/button';
import { TagModule } from 'primeng/tag';
import { SkeletonModule } from 'primeng/skeleton';
import { ConfirmationService, MessageService } from 'primeng/api';
import { SafeIconComponent } from '../ui/safe-icon/safe-icon.component';

@Component({
  selector: 'app-journeys',
  standalone: true,
  imports: [CommonModule, TableModule, ButtonModule, TagModule, SkeletonModule, SafeIconComponent],
  templateUrl: './journeys.component.html',
  styleUrl: './journeys.component.scss'
})
export class JourneysComponent implements OnInit {
  private headerService = inject(HeaderService);
  journeys = signal<TravelSession[]>([]);
  totalJourneys = signal(0);
  page = signal(1);
  limit = signal(10);
  isLoading = signal(false);

  loadingRows = Array(10).fill({ isSkeleton: true });
  displayJourneys = computed(() => {
    if (this.isLoading() && this.journeys().length === 0) {
      return this.loadingRows;
    }
    return this.journeys();
  });

  activeJourneys = computed(() => this.displayJourneys().filter(j => j.isSkeleton || j.status === 'active' || j.status === 'sos'));
  historicJourneys = computed(() => this.displayJourneys().filter(j => j.isSkeleton || (j.status !== 'active' && j.status !== 'sos')));

  constructor(
    private adminService: AdminService,
    private confirmationService: ConfirmationService,
    private messageService: MessageService
  ) {}

  ngOnInit(): void {
    this.headerService.actions.set([
      {
        label: 'Refresh Guards',
        icon: 'refresh',
        action: () => this.loadJourneys(),
        ariaLabel: 'Refresh travel sessions telemetry'
      }
    ]);
  }

  onLazyLoad(event: TableLazyLoadEvent): void {
    const first = event.first ?? 0;
    const rows = event.rows ?? 10;
    this.page.set(Math.floor(first / rows) + 1);
    this.limit.set(rows);
    this.loadJourneys();
  }

  canEndJourney(): boolean {
    return this.adminService.hasPermission('journeys:end');
  }

  loadJourneys(): void {
    this.isLoading.set(true);
    this.adminService.getJourneys({ page: this.page(), limit: this.limit() }).subscribe({
      next: (res) => {
        this.isLoading.set(false);
        if (res.success) {
          this.journeys.set(res.data);
          this.totalJourneys.set(res.meta.total);
        }
      },
      error: (err) => {
        this.isLoading.set(false);
        this.messageService.add({ severity: 'error', summary: 'Access error', detail: err?.error?.message || 'Unable to load journeys.' });
      }
    });
  }

  forceEnd(id: string): void {
    this.confirmationService.confirm({
      message: 'Force-close this journey session? Any active timers will stop immediately.',
      header: 'Confirm Termination',
      accept: () => {
        this.adminService.endJourney(id).subscribe({
          next: (res) => {
            if (res.success) {
              this.messageService.add({ severity: 'success', summary: 'Terminated', detail: 'Journey session terminated.' });
              this.loadJourneys();
            }
          },
          error: (err) => this.messageService.add({ severity: 'error', summary: 'Error', detail: err.error?.message || 'Failed to terminate session' })
        });
      }
    });
  }

}
