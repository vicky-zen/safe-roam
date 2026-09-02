import { Component, OnInit, signal, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AdminService, AdminRole } from '../../services/admin.service';
import { HeaderService } from '../../services/header.service';
import { MessageService } from 'primeng/api';
import { TableModule } from 'primeng/table';
import { DialogModule } from 'primeng/dialog';
import { SafeIconComponent } from '../ui/safe-icon/safe-icon.component';

@Component({
  selector: 'app-governance',
  standalone: true,
  imports: [CommonModule, FormsModule, TableModule, DialogModule, SafeIconComponent],
  templateUrl: './governance.component.html',
  styleUrl: './governance.component.scss'
})
export class GovernanceComponent implements OnInit {
  private adminService = inject(AdminService);
  private headerService = inject(HeaderService);
  private messageService = inject(MessageService);

  isLoading = signal(true);
  rolesLoading = signal(true);
  grants = signal<any[]>([]);
  isRequestDialogOpen = signal(false);

  // New Request Form fields
  requestReason = signal('');
  requestDurationHours = signal(1);
  availableRoles = signal<AdminRole[]>([]);
  selectedRoleId = signal('');

  ngOnInit(): void {
    this.headerService.actions.set([
      {
        label: 'Request Role Elevation',
        icon: 'lock-open',
        class: 'sr-btn-sm',
        action: () => this.openRequestDialog(),
        ariaLabel: 'Request temporary access elevation'
      }
    ]);
    this.loadRoles();
    this.loadGrants();
  }

  loadRoles(): void {
    this.rolesLoading.set(true);
    this.adminService.getRoles().subscribe({
      next: (res) => {
        const roles = res.data ?? [];
        this.availableRoles.set(roles);
        if (!roles.some(role => role.id === this.selectedRoleId())) {
          this.selectedRoleId.set(roles[0]?.id ?? '');
        }
        this.rolesLoading.set(false);
      },
      error: () => {
        this.availableRoles.set([]);
        this.selectedRoleId.set('');
        this.rolesLoading.set(false);
        this.messageService.add({ severity: 'error', summary: 'Error', detail: 'Failed to retrieve available roles.' });
      }
    });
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

  roleName(item: any): string {
    return item.role?.name || this.availableRoles().find(role => role.id === item.roleId)?.name || 'Role unavailable';
  }

  submitRequest(): void {
    if (!this.selectedRoleId()) {
      this.messageService.add({ severity: 'warn', summary: 'Role unavailable', detail: 'No database role is available for this request.' });
      return;
    }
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
