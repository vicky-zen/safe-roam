import { Component, OnInit, signal, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AdminService } from '../../services/admin.service';
import { MessageService } from 'primeng/api';
import { TableModule } from 'primeng/table';
import { SafeIconComponent } from '../ui/safe-icon/safe-icon.component';

@Component({
  selector: 'app-security-ops',
  standalone: true,
  imports: [CommonModule, FormsModule, TableModule, SafeIconComponent],
  templateUrl: './security-ops.component.html',
  styleUrl: './security-ops.component.scss'
})
export class SecurityOpsComponent implements OnInit {
  private adminService = inject(AdminService);
  private messageService = inject(MessageService);

  isLoading = signal(true);
  events = signal<any[]>([]);
  threats = signal<any[]>([]);

  isInvestigating = (item: any) => item.status === 'under_investigation';

  ngOnInit(): void {
    this.loadSecurityData();
  }

  loadSecurityData(): void {
    this.isLoading.set(true);
    
    this.adminService.getSecurityEvents().subscribe({
      next: (res) => {
        if (res.success) {
          this.events.set(res.data);
        }
      }
    });

    this.adminService.getSecurityThreats().subscribe({
      next: (res) => {
        if (res.success) {
          this.threats.set(res.data);
        }
        this.isLoading.set(false);
      },
      error: () => {
        this.messageService.add({ severity: 'error', summary: 'Error', detail: 'Failed to retrieve security indicators.' });
        this.isLoading.set(false);
      }
    });
  }

  investigate(item: any): void {
    this.adminService.patchFraudCase(item.id, {
      status: 'under_investigation',
      resolutionNote: 'Escalated from Security Operations for investigation.'
    }).subscribe({
      next: () => {
        this.messageService.add({ severity: 'info', summary: 'Investigation opened', detail: 'The fraud case and audit trail were updated.' });
        this.loadSecurityData();
      },
      error: () => this.messageService.add({ severity: 'error', summary: 'Action failed', detail: 'The investigation state was not changed.' })
    });
  }

  reopen(item: any): void {
    this.adminService.patchFraudCase(item.id, { status: 'open' }).subscribe({
      next: () => {
        this.messageService.add({ severity: 'success', summary: 'Case reopened', detail: 'The fraud case returned to the review queue.' });
        this.loadSecurityData();
      },
      error: () => this.messageService.add({ severity: 'error', summary: 'Action failed', detail: 'The case state was not changed.' })
    });
  }
}
