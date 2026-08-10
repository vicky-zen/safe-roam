import { Component, OnInit, signal, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AdminService } from '../../services/admin.service';
import { HeaderService } from '../../services/header.service';
import { MessageService } from 'primeng/api';
import { TableModule } from 'primeng/table';
import { DialogModule } from 'primeng/dialog';

@Component({
  selector: 'app-governance',
  standalone: true,
  imports: [CommonModule, FormsModule, TableModule, DialogModule],
  templateUrl: './governance.component.html',
  styleUrl: './governance.component.scss'
})
export class GovernanceComponent implements OnInit {
  private adminService = inject(AdminService);
  private headerService = inject(HeaderService);
  private messageService = inject(MessageService);

  isLoading = signal(true);
  grants = signal<any[]>([]);
  isRequestDialogOpen = signal(false);

  // New Request Form fields
  requestReason = signal('');
  requestDurationHours = signal(1);
  // Defaulting roles/permissions for mock dropdown selections
  availableRoles = signal([
    { id: '1', name: 'Super Admin' },
    { id: '2', name: 'Compliance Officer' },
    { id: '3', name: 'Support Lead' }
  ]);
  selectedRoleId = signal('2');

  ngOnInit(): void {
    this.headerService.actions.set([
      {
        label: 'Request Role Elevation',
        icon: 'pi pi-shield',
        class: 'sr-btn-sm',
        action: () => this.openRequestDialog(),
        ariaLabel: 'Request temporary access elevation'
      }
    ]);
    this.loadGrants();
  }

  loadGrants(): void {
    this.isLoading.set(true);
    this.adminService.getAccessGrants({}).subscribe({
      next: (res) => {
        if (res.success) {
          this.grants.set(res.data);
        }
        this.isLoading.set(false);
      },
      error: () => {
        this.messageService.add({ severity: 'error', summary: 'Error', detail: 'Failed to retrieve access grants.' });
        this.isLoading.set(false);
      }
    });
  }

  openRequestDialog(): void {
    this.requestReason.set('');
    this.requestDurationHours.set(2);
    this.isRequestDialogOpen.set(true);
  }

  submitRequest(): void {
    if (!this.requestReason().trim()) {
      this.messageService.add({ severity: 'warn', summary: 'Warning', detail: 'Please specify a reason.' });
      return;
    }

    const expiresAt = new Date();
    expiresAt.setHours(expiresAt.getHours() + Number(this.requestDurationHours()));

    const payload = {
      roleId: this.selectedRoleId(),
      reason: this.requestReason(),
      expiresAt: expiresAt.toISOString()
    };

    this.adminService.createAccessGrant(payload).subscribe({
      next: (res) => {
        if (res.success) {
          this.messageService.add({ severity: 'success', summary: 'Submitted', detail: 'Elevation request submitted successfully.' });
          this.isRequestDialogOpen.set(false);
          this.loadGrants();
        }
      },
      error: () => {
        this.messageService.add({ severity: 'error', summary: 'Error', detail: 'Failed to submit privilege request.' });
      }
    });
  }

  approveGrant(id: string): void {
    this.adminService.patchAccessGrant(id, { status: 'approved' }).subscribe({
      next: (res) => {
        if (res.success) {
          this.messageService.add({ severity: 'success', summary: 'Approved', detail: 'Privileges granted.' });
          this.loadGrants();
        }
      },
      error: () => {
        this.messageService.add({ severity: 'error', summary: 'Error', detail: 'Failed to approve privilege request.' });
      }
    });
  }

  rejectGrant(id: string): void {
    this.adminService.patchAccessGrant(id, { status: 'rejected' }).subscribe({
      next: (res) => {
        if (res.success) {
          this.messageService.add({ severity: 'info', summary: 'Rejected', detail: 'Privilege request denied.' });
          this.loadGrants();
        }
      },
      error: () => {
        this.messageService.add({ severity: 'error', summary: 'Error', detail: 'Failed to reject privilege request.' });
      }
    });
  }
}
