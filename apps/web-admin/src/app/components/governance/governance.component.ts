import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import {
  AccessGrant,
  AdminGrantableRoleOption,
  AdminRole,
  AdminService,
  AdminUiOption,
} from '../../services/admin.service';
import { HeaderService } from '../../services/header.service';
import { MessageService } from 'primeng/api';
import { TableModule } from 'primeng/table';
import { DialogModule } from 'primeng/dialog';
import { SafeIconComponent } from '../ui/safe-icon/safe-icon.component';

type DecisionAction = 'approved' | 'rejected' | 'revoked';

@Component({
  selector: 'app-governance',
  standalone: true,
  imports: [CommonModule, FormsModule, TableModule, DialogModule, SafeIconComponent],
  templateUrl: './governance.component.html',
  styleUrl: './governance.component.scss',
})
export class GovernanceComponent implements OnInit {
  private adminService = inject(AdminService);
  private headerService = inject(HeaderService);
  private messageService = inject(MessageService);

  isLoading = signal(true);
  isLoadingMore = signal(false);
  isSubmitting = signal(false);
  rolesLoading = signal(true);
  loadError = signal<string | null>(null);

  grants = signal<AccessGrant[]>([]);
  nextCursor = signal<string | null>(null);
  totalCount = signal<number>(0);

  // Filters
  statusFilter = signal('');
  roleFilter = signal('');

  // Metadata / Roles
  statusOptions = signal<AdminUiOption[]>([]);
  durationOptions = signal<AdminUiOption<number>[]>([]);
  grantableRoleOptions = signal<AdminGrantableRoleOption[]>([]);
  availableRoles = signal<AdminRole[]>([]);

  // Request dialog state
  isRequestDialogOpen = signal(false);
  selectedTargetRole = signal('');
  requestDurationHours = signal<number>(0);
  requestTargetAdminId = signal('');
  requestReason = signal('');
  requestUseRecovery = signal(false);
  requestMfaCode = signal('');

  // Decision dialog state (approve / reject / revoke / withdraw)
  isDecisionDialogOpen = signal(false);
  decisionGrant = signal<AccessGrant | null>(null);
  decisionAction = signal<DecisionAction>('approved');
  decisionIsWithdraw = signal(false);
  decisionNote = signal('');
  decisionUseRecovery = signal(false);
  decisionMfaCode = signal('');

  // Timeline dialog state
  isEventsDialogOpen = signal(false);
  selectedGrantForEvents = signal<AccessGrant | null>(null);

  readonly currentAdmin = computed(() => this.adminService.admin());
  readonly isSuperAdmin = computed(() => this.adminService.admin()?.role === 'super_admin');
  readonly canRequest = computed(() => this.adminService.hasPermission('governance:request'));
  readonly canApprove = computed(() => this.adminService.hasPermission('governance:approve'));
  readonly canRevoke = computed(() => this.adminService.hasPermission('governance:revoke'));

  readonly roleChoices = computed<AdminGrantableRoleOption[]>(() => {
    const fromMeta = this.grantableRoleOptions();
    if (fromMeta.length > 0) return fromMeta;
    return this.availableRoles()
      .filter((r) => r.grantable)
      .map((r) => ({
        value: r.id,
        label: r.name,
        requiredApprovals: r.id === 'safety_operator' ? 2 : 1,
      }));
  });

  ngOnInit(): void {
    this.syncHeaderActions();
    this.loadMetadata();
    this.loadRoles();
    this.loadGrants();
  }

  private syncHeaderActions(): void {
    if (this.canRequest()) {
      this.headerService.actions.set([
        {
          label: 'Request Role Elevation',
          icon: 'lock-open',
          class: 'sr-btn-sm',
          action: () => this.openRequestDialog(),
          ariaLabel: 'Request temporary access elevation',
        },
      ]);
    } else {
      this.headerService.actions.set([]);
    }
  }

  private extractErrorMessage(err: unknown, fallback: string): string {
    if (err instanceof HttpErrorResponse) {
      if (err.status === 404) return 'Not available';
      return err.error?.message || err.error?.error || fallback;
    }
    return fallback;
  }

  loadMetadata(): void {
    this.adminService.getUiMetadata().subscribe({
      next: (res) => {
        this.statusOptions.set(res.data.accessGrantStatuses ?? []);
        const durations = res.data.accessGrantDurations ?? [];
        this.durationOptions.set(durations);
        this.requestDurationHours.set(durations[0]?.value ?? 0);

        const grantable = res.data.grantableRoles ?? [];
        this.grantableRoleOptions.set(grantable);
        if (grantable.length > 0 && !this.selectedTargetRole()) {
          this.selectedTargetRole.set(grantable[0]!.value);
        }
      },
      error: () => {
        this.messageService.add({
          severity: 'error',
          summary: 'Configuration Error',
          detail: 'Failed to load governance metadata.',
        });
      },
    });
  }

  loadRoles(): void {
    this.rolesLoading.set(true);
    this.adminService.getRoles().subscribe({
      next: (res) => {
        const roles = res.data ?? [];
        this.availableRoles.set(roles);
        if (!this.selectedTargetRole()) {
          const firstGrantable = roles.find((r) => r.grantable);
          if (firstGrantable) this.selectedTargetRole.set(firstGrantable.id);
        }
        this.rolesLoading.set(false);
      },
      error: () => {
        this.availableRoles.set([]);
        this.rolesLoading.set(false);
      },
    });
  }

  loadGrants(append = false): void {
    if (append) {
      const cursor = this.nextCursor();
      if (!cursor) return;
      this.isLoadingMore.set(true);
    } else {
      this.isLoading.set(true);
      this.loadError.set(null);
    }

    this.adminService
      .getAccessGrants({
        limit: 25,
        cursor: append ? this.nextCursor() ?? undefined : undefined,
        status: this.statusFilter() || undefined,
        targetRole: this.roleFilter() || undefined,
      })
      .subscribe({
        next: (res) => {
          const rows = res.data ?? [];
          if (append) {
            this.grants.update((prev) => [...prev, ...rows]);
            this.isLoadingMore.set(false);
          } else {
            this.grants.set(rows);
            this.isLoading.set(false);
          }
          this.nextCursor.set(res.meta?.nextCursor ?? null);
          this.totalCount.set(res.meta?.total ?? rows.length);
        },
        error: (err) => {
          const msg = this.extractErrorMessage(err, 'Failed to retrieve access grants.');
          if (!append) {
            this.grants.set([]);
            this.nextCursor.set(null);
            this.totalCount.set(0);
            this.loadError.set(
              err instanceof HttpErrorResponse && err.status === 404
                ? 'Governance grants endpoint is not available.'
                : err instanceof HttpErrorResponse && err.status === 403
                  ? 'Not available: you do not have permission to view governance grants.'
                  : msg
            );
            this.isLoading.set(false);
          } else {
            this.isLoadingMore.set(false);
            this.messageService.add({ severity: 'error', summary: 'Error', detail: msg });
          }
        },
      });
  }

  applyFilters(): void {
    this.nextCursor.set(null);
    this.loadGrants(false);
  }

  roleName(item: AccessGrant): string {
    return (
      item.role?.name ||
      this.availableRoles().find((r) => r.id === item.targetRole)?.name ||
      item.targetRole
    );
  }

  approvalCount(item: AccessGrant): number {
    return (item.approvedBy ? 1 : 0) + (item.secondApprovedBy ? 1 : 0);
  }

  statusLabel(status: string): string {
    return status.replace(/_/g, ' ').toUpperCase();
  }

  expiryLabel(item: AccessGrant): string {
    if (item.status === 'pending' || item.status === 'pending_second_approval') {
      return 'Request expires';
    }
    if (item.status === 'approved') {
      return 'Active until';
    }
    return 'Expired / Ended';
  }

  canApproveItem(item: AccessGrant): boolean {
    if (!this.canApprove()) return false;
    if (item.status !== 'pending' && item.status !== 'pending_second_approval') return false;
    const me = this.currentAdmin()?.id;
    if (!me) return false;
    if (me === item.requesterId || me === item.targetAdminId) return false;
    if (item.status === 'pending_second_approval' && me === item.approvedBy) return false;
    return true;
  }

  canRejectItem(item: AccessGrant): boolean {
    if (!this.canApprove()) return false;
    if (item.status !== 'pending' && item.status !== 'pending_second_approval') return false;
    const me = this.currentAdmin()?.id;
    if (!me) return false;
    return me !== item.requesterId && me !== item.targetAdminId;
  }

  canRevokeItem(item: AccessGrant): boolean {
    if (
      item.status !== 'pending' &&
      item.status !== 'pending_second_approval' &&
      item.status !== 'approved'
    ) {
      return false;
    }
    return this.canRevoke();
  }

  canWithdrawItem(item: AccessGrant): boolean {
    if (item.status !== 'pending' && item.status !== 'pending_second_approval') return false;
    const me = this.currentAdmin()?.id;
    return Boolean(me && me === item.requesterId && !this.canRevoke());
  }

  openRequestDialog(): void {
    this.requestReason.set('');
    this.requestTargetAdminId.set('');
    this.requestMfaCode.set('');
    this.requestUseRecovery.set(false);
    this.requestDurationHours.set(this.durationOptions()[0]?.value ?? 0);
    const roles = this.roleChoices();
    if (roles.length > 0 && !roles.some((r) => r.value === this.selectedTargetRole())) {
      this.selectedTargetRole.set(roles[0]!.value);
    }
    this.isRequestDialogOpen.set(true);
  }

  submitRequest(): void {
    const role = this.selectedTargetRole().trim();
    const duration = Number(this.requestDurationHours());
    const reason = this.requestReason().trim();
    const mfaCode = this.requestMfaCode().trim();

    if (!role) {
      this.messageService.add({
        severity: 'warn',
        summary: 'Role required',
        detail: 'Select a grantable target role.',
      });
      return;
    }
    if (!duration) {
      this.messageService.add({
        severity: 'warn',
        summary: 'Duration required',
        detail: 'Select a valid grant duration.',
      });
      return;
    }
    if (reason.length < 10) {
      this.messageService.add({
        severity: 'warn',
        summary: 'Reason too short',
        detail: 'Provide a justification of at least 10 characters.',
      });
      return;
    }
    if (!mfaCode) {
      this.messageService.add({
        severity: 'warn',
        summary: 'Fresh MFA required',
        detail: 'Enter a fresh authenticator code or recovery code to submit this request.',
      });
      return;
    }

    const payload: Parameters<AdminService['createAccessGrant']>[0] = {
      targetRole: role,
      durationHours: duration,
      reason,
      ...(this.requestUseRecovery() ? { recoveryCode: mfaCode } : { totpCode: mfaCode }),
    };
    const targetOverride = this.requestTargetAdminId().trim();
    if (this.isSuperAdmin() && targetOverride) {
      payload.targetAdminId = targetOverride;
    }

    this.isSubmitting.set(true);
    this.adminService.createAccessGrant(payload).subscribe({
      next: (res) => {
        this.isSubmitting.set(false);
        const notifyNote = res.data?.notificationStatus
          ? ` Notification: ${res.data.notificationStatus}.`
          : '';
        this.messageService.add({
          severity: 'success',
          summary: 'Request submitted',
          detail: `Elevation request created.${notifyNote}`,
        });
        this.isRequestDialogOpen.set(false);
        this.requestMfaCode.set('');
        this.loadGrants(false);
      },
      error: (err) => {
        this.isSubmitting.set(false);
        this.messageService.add({
          severity: 'error',
          summary: 'Request denied',
          detail: this.extractErrorMessage(err, 'Failed to submit privilege request.'),
        });
      },
    });
  }

  openDecisionDialog(item: AccessGrant, action: DecisionAction, isWithdraw = false): void {
    this.decisionGrant.set(item);
    this.decisionAction.set(action);
    this.decisionIsWithdraw.set(isWithdraw);
    this.decisionNote.set('');
    this.decisionUseRecovery.set(false);
    this.decisionMfaCode.set('');
    this.isDecisionDialogOpen.set(true);
  }

  decisionDialogHeader(): string {
    const action = this.decisionAction();
    if (this.decisionIsWithdraw()) return 'Withdraw Pending Grant Request';
    if (action === 'approved') {
      const grant = this.decisionGrant();
      if (grant?.status === 'pending_second_approval') return 'Record Second Approval (2/2)';
      if (grant && grant.requiredApprovals > 1) return 'Record First Approval (1/2)';
      return 'Approve Access Grant';
    }
    if (action === 'rejected') return 'Reject Access Grant';
    return 'Revoke Access Grant';
  }

  submitDecision(): void {
    const grant = this.decisionGrant();
    const mfaCode = this.decisionMfaCode().trim();
    if (!grant) return;
    if (!mfaCode) {
      this.messageService.add({
        severity: 'warn',
        summary: 'Fresh MFA required',
        detail: 'Enter a fresh authenticator code or recovery code to confirm this action.',
      });
      return;
    }

    const payload: Parameters<AdminService['patchAccessGrant']>[1] = {
      version: grant.version,
      status: this.decisionAction(),
      ...(this.decisionNote().trim() ? { decisionNote: this.decisionNote().trim() } : {}),
      ...(this.decisionUseRecovery() ? { recoveryCode: mfaCode } : { totpCode: mfaCode }),
    };

    this.isSubmitting.set(true);
    this.adminService.patchAccessGrant(grant.id, payload).subscribe({
      next: (res) => {
        this.isSubmitting.set(false);
        const updated = res.data;
        const extras: string[] = [];
        if (updated?.sessionsRevoked) extras.push('Active target sessions revoked');
        if (updated?.notificationStatus) extras.push(`Notification: ${updated.notificationStatus}`);
        this.messageService.add({
          severity: this.decisionAction() === 'approved' ? 'success' : 'info',
          summary: `Grant ${updated?.status ?? this.decisionAction()}`,
          detail: extras.length > 0 ? extras.join('. ') : 'Grant updated.',
        });
        this.isDecisionDialogOpen.set(false);
        this.decisionMfaCode.set('');
        this.loadGrants(false);
      },
      error: (err) => {
        this.isSubmitting.set(false);
        this.messageService.add({
          severity: 'error',
          summary: 'Action failed',
          detail: this.extractErrorMessage(err, 'Failed to update access grant.'),
        });
      },
    });
  }

  openEventsDialog(item: AccessGrant): void {
    this.selectedGrantForEvents.set(item);
    this.isEventsDialogOpen.set(true);
  }
}
