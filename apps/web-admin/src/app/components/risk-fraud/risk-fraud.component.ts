import { Component, OnInit, signal, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { AdminService, AdminUiOption } from '../../services/admin.service';
import { MessageService } from 'primeng/api';
import { DialogModule } from 'primeng/dialog';
import { TableModule } from 'primeng/table';

@Component({
  selector: 'app-risk-fraud',
  standalone: true,
  imports: [CommonModule, RouterModule, FormsModule, DialogModule, TableModule],
  templateUrl: './risk-fraud.component.html',
  styleUrl: './risk-fraud.component.scss'
})
export class RiskFraudComponent implements OnInit {
  private adminService = inject(AdminService);
  private messageService = inject(MessageService);

  isLoading = signal(true);
  stats = signal<any>({ totalUsers: 0, alertsSeveritySummary: {}, fraudCasesCount: 0, openFraudCases: 0 });
  highRiskUsers = signal<any[]>([]);
  fraudCases = signal<any[]>([]);
  riskSummary = signal<any[]>([]);
  statusOptions = signal<AdminUiOption[]>([]);

  // Dialog state
  selectedCase = signal<any>(null);
  isUpdateDialogOpen = signal(false);
  newStatus = signal('under_investigation');
  resolutionNote = signal('');

  ngOnInit(): void {
    this.loadMetadata();
    this.loadData();
  }

  loadMetadata(): void {
    this.adminService.getUiMetadata().subscribe({
      next: (res) => this.statusOptions.set(res.data.fraudCaseStatuses ?? []),
      error: () => this.messageService.add({ severity: 'error', summary: 'Configuration Error', detail: 'Failed to load fraud workflow options.' })
    });
  }

  loadData(): void {
    this.isLoading.set(true);

    this.adminService.getRiskDashboard().subscribe({
      next: (res) => {
        if (res.success) this.stats.set(res.data);
      }
    });

    this.adminService.getRiskEntities().subscribe({
      next: (res) => {
        if (res.success) this.riskSummary.set(res.data);
      }
    });

    this.adminService.getHighRiskUsers().subscribe({
      next: (res) => {
        if (res.success) this.highRiskUsers.set(res.data);
      }
    });

    this.adminService.getFraudCases({}).subscribe({
      next: (res) => {
        if (res.success) {
          this.fraudCases.set(res.data);
        }
        this.isLoading.set(false);
      },
      error: () => {
        this.messageService.add({ severity: 'error', summary: 'Sync Error', detail: 'Failed to retrieve fraud incidents list' });
        this.isLoading.set(false);
      }
    });
  }

  openUpdateDialog(item: any): void {
    this.selectedCase.set(item);
    this.newStatus.set(item.status);
    this.resolutionNote.set(item.resolutionNote || '');
    this.isUpdateDialogOpen.set(true);
  }

  submitUpdate(): void {
    const item = this.selectedCase();
    if (!item) return;

    this.adminService.patchFraudCase(item.id, {
      status: this.newStatus(),
      resolutionNote: this.resolutionNote()
    }).subscribe({
      next: (res) => {
        if (res.success) {
          this.messageService.add({ severity: 'success', summary: 'Updated', detail: 'Fraud case resolved successfully.' });
          this.isUpdateDialogOpen.set(false);
          this.loadData();
        }
      },
      error: () => this.messageService.add({ severity: 'error', summary: 'Error', detail: 'Failed to update fraud case.' })
    });
  }
}
