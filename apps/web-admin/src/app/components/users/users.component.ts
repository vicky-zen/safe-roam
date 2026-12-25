import { Component, OnInit, signal, computed, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AdminService, AdminUiOption, User, TravelSession, Alert, UnsafeZone } from '../../services/admin.service';
import { HeaderService } from '../../services/header.service';
import { TableModule, TableLazyLoadEvent } from 'primeng/table';
import { ButtonModule } from 'primeng/button';
import { TagModule } from 'primeng/tag';
import { InputTextModule } from 'primeng/inputtext';
import { DialogModule } from 'primeng/dialog';
import { SkeletonModule } from 'primeng/skeleton';
import { SelectModule } from 'primeng/select';
import { ConfirmationService, MessageService } from 'primeng/api';
import { SafeIconComponent } from '../ui/safe-icon/safe-icon.component';

type DetailTab = 'profile' | 'journeys' | 'alerts' | 'contacts' | 'zones' | 'evidence';

@Component({
  selector: 'app-users',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    TableModule,
    ButtonModule,
    TagModule,
    InputTextModule,
    DialogModule,
    SkeletonModule,
    SelectModule,
    SafeIconComponent
  ],
  templateUrl: './users.component.html',
  styleUrl: './users.component.scss'
})
export class UsersComponent implements OnInit {
  private headerService = inject(HeaderService);
  users = signal<User[]>([]);
  totalUsers = signal(0);
  page = signal(1);
  limit = signal(10);
  searchQuery = signal('');
  suspendedFilter = signal('all'); // 'all' | 'true' | 'false'
  filterOptions = signal<AdminUiOption[]>([]);
  isLoading = signal(false);

  // Visual-only loading rows; operational records always come from the API.
  loadingRows = Array(10).fill({ isSkeleton: true });
  displayUsers = computed(() => {
    if (this.isLoading() && this.users().length === 0) {
      return this.loadingRows;
    }
    return this.users();
  });

  // Custom Suspension Dialog states
  isSuspendDialogOpen = signal(false);
  suspendReason = signal('');
  userToSuspend = signal<User | null>(null);

  // Detail Modal States
  selectedUser = signal<User | null>(null);
  selectedUserStats = signal<any>(null);
  activeTab = signal<DetailTab>('profile');
  isModalOpen = signal(false);

  // Tab Data States
  userJourneys = signal<TravelSession[]>([]);
  userAlerts = signal<Alert[]>([]);
  userContacts = signal<any[]>([]);
  userZones = signal<UnsafeZone[]>([]);
  userEvidence = signal<any[]>([]);
  isLoadingTab = signal(false);

  // Override Edit Form
  editName = signal('');
  editEmail = signal('');
  editPhone = signal('');
  isEditMode = signal(false);

  protected readonly Math = Math;

  constructor(
    private adminService: AdminService,
    private confirmationService: ConfirmationService,
    private messageService: MessageService
  ) {}

  ngOnInit(): void {
    if (this.adminService.hasPermission('users:export')) {
      this.headerService.actions.set([
        {
          label: 'Export CSV',
          icon: 'download',
          action: () => this.exportUsers(),
          ariaLabel: 'Export citizen database records as CSV'
        }
      ]);
    } else {
      this.headerService.actions.set([]);
    }
    this.filterOptions.set([
      { value: 'all', label: 'All Accounts' },
      { value: 'false', label: 'Active' },
      { value: 'true', label: 'Suspended' },
    ]);
    this.loadUsers();
  }

  canUpdateUser(): boolean {
    return this.adminService.hasPermission('users:update');
  }

  canSuspendUser(): boolean {
    return this.adminService.hasPermission('users:suspend');
  }

  canDeleteUser(): boolean {
    return this.adminService.hasPermission('users:delete');
  }

  onLazyLoad(event: TableLazyLoadEvent): void {
    const first = event.first ?? 0;
    const rows = event.rows ?? 10;
    this.page.set(Math.floor(first / rows) + 1);
    this.limit.set(rows);
    this.loadUsers();
  }

  loadUsers(): void {
    this.isLoading.set(true);
    const filter = this.suspendedFilter() === 'all' ? undefined : this.suspendedFilter();
    
    this.adminService.getUsers({
      page: this.page(),
      limit: this.limit(),
      search: this.searchQuery() || undefined,
      suspended: filter
    }).subscribe({
      next: (res) => {
        this.isLoading.set(false);
        if (res.success) {
          this.users.set(res.data);
          this.totalUsers.set(res.meta.total);

          // Auto select first user on load
          if (res.data.length > 0) {
            const currentSelected = this.selectedUser();
            const stillExists = currentSelected ? res.data.find((u: User) => u.id === currentSelected.id) : null;
            if (!stillExists) {
              this.openDetails(res.data[0]);
            } else {
              this.selectedUser.set(stillExists);
            }
          } else {
            this.selectedUser.set(null);
          }
        }
      },
      error: () => this.isLoading.set(false)
    });
  }

  onSearch(): void {
    this.page.set(1);
    this.loadUsers();
  }

  onFilterChange(event: any): void {
    this.suspendedFilter.set(event.target.value);
    this.page.set(1);
    this.loadUsers();
  }

  changePage(newPage: number): void {
    this.page.set(newPage);
    this.loadUsers();
  }

  exportUsers(): void {
    this.adminService.exportUsers().subscribe({
      next: (csvText) => {
        const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const downloadAnchor = document.createElement('a');
        downloadAnchor.setAttribute('href', url);
        downloadAnchor.setAttribute('download', `saferoam_users_export_${new Date().toISOString().slice(0, 10)}.csv`);
        document.body.appendChild(downloadAnchor);
        downloadAnchor.click();
        downloadAnchor.remove();
        URL.revokeObjectURL(url);
      },
      error: (err) =>
        this.messageService.add({
          severity: 'error',
          summary: 'Export failed',
          detail: err?.error?.message || 'Unable to export users for your role.',
        })
    });
  }

  openDetails(user: User): void {
    this.selectedUser.set(user);
    this.isModalOpen.set(true);
    this.activeTab.set('profile');
    this.isEditMode.set(false);
    this.editName.set(user.name);
    this.editEmail.set(user.email);
    this.editPhone.set(user.phone);

    this.isLoadingTab.set(true);
    this.adminService.getUserDetails(user.id).subscribe({
      next: (res) => {
        this.isLoadingTab.set(false);
        if (res.success) {
          this.selectedUserStats.set(res.data.stats);
        }
      },
      error: () => this.isLoadingTab.set(false)
    });
  }

  closeDetails(): void {
    this.isModalOpen.set(false);
    this.selectedUser.set(null);
    this.selectedUserStats.set(null);
  }

  switchTab(tab: DetailTab): void {
    this.activeTab.set(tab);
    const user = this.selectedUser();
    if (!user) return;

    this.isLoadingTab.set(true);
    switch (tab) {
      case 'journeys':
        this.adminService.getUserJourneys(user.id).subscribe({
          next: (res) => { this.userJourneys.set(res.data ?? []); this.isLoadingTab.set(false); },
          error: (err) => {
            this.isLoadingTab.set(false);
            this.messageService.add({ severity: 'error', summary: 'Access denied', detail: err?.error?.message || 'Unable to load journeys.' });
          }
        });
        break;
      case 'alerts':
        this.adminService.getUserAlerts(user.id).subscribe({
          next: (res) => { this.userAlerts.set(res.data ?? []); this.isLoadingTab.set(false); },
          error: (err) => {
            this.isLoadingTab.set(false);
            this.messageService.add({ severity: 'error', summary: 'Access denied', detail: err?.error?.message || 'Unable to load alerts.' });
          }
        });
        break;
      case 'contacts':
        this.adminService.getUserContacts(user.id).subscribe({
          next: (res) => { this.userContacts.set(res.data ?? []); this.isLoadingTab.set(false); },
          error: (err) => {
            this.isLoadingTab.set(false);
            this.messageService.add({ severity: 'error', summary: 'Access denied', detail: err?.error?.message || 'Unable to load contacts.' });
          }
        });
        break;
      case 'zones':
        this.adminService.getUserZoneReports(user.id).subscribe({
          next: (res) => { this.userZones.set(res.data ?? []); this.isLoadingTab.set(false); },
          error: (err) => {
            this.isLoadingTab.set(false);
            this.messageService.add({ severity: 'error', summary: 'Access denied', detail: err?.error?.message || 'Unable to load zone reports.' });
          }
        });
        break;
      case 'evidence':
        this.adminService.getUserEvidence(user.id).subscribe({
          next: (res) => { this.userEvidence.set(res.data ?? []); this.isLoadingTab.set(false); },
          error: (err) => {
            this.isLoadingTab.set(false);
            this.messageService.add({ severity: 'error', summary: 'Access denied', detail: err?.error?.message || 'Unable to load evidence metadata.' });
          }
        });
        break;
      default:
        this.isLoadingTab.set(false);
    }
  }

  toggleSuspension(user: User): void {
    const isSuspending = !user.isSuspended;
    
    if (isSuspending) {
      this.userToSuspend.set(user);
      this.suspendReason.set('');
      this.isSuspendDialogOpen.set(true);
    } else {
      this.confirmationService.confirm({
        message: 'Unsuspend this user?',
        header: 'Confirm Unsuspend',
        accept: () => {
          this.adminService.suspendUser(user.id, false, '').subscribe({
            next: (res) => {
              if (res.success) {
                this.messageService.add({ severity: 'success', summary: 'Success', detail: res.message });
                this.loadUsers();
                if (this.selectedUser()?.id === user.id) {
                  this.selectedUser.set(res.data);
                }
              }
            },
            error: (err) => this.messageService.add({ severity: 'error', summary: 'Error', detail: err.error?.message || 'Action failed' })
          });
        }
      });
    }
  }

  confirmSuspension(): void {
    const user = this.userToSuspend();
    if (!user) return;

    const reason = this.suspendReason() || 'Suspended by administrator';
    this.adminService.suspendUser(user.id, true, reason).subscribe({
      next: (res) => {
        if (res.success) {
          this.messageService.add({ severity: 'success', summary: 'Suspended', detail: res.message });
          this.isSuspendDialogOpen.set(false);
          this.loadUsers();
          if (this.selectedUser()?.id === user.id) {
            this.selectedUser.set(res.data);
          }
        }
      },
      error: (err) => this.messageService.add({ severity: 'error', summary: 'Error', detail: err.error?.message || 'Action failed' })
    });
  }

  deleteUser(user: User): void {
    this.confirmationService.confirm({
      message: `Are you absolutely sure you want to delete ${user.name}? This is soft delete and preserves system records.`,
      header: 'Confirm Delete',
      accept: () => {
        this.adminService.deleteUser(user.id).subscribe({
          next: (res) => {
            if (res.success) {
              this.messageService.add({ severity: 'success', summary: 'Deleted', detail: 'User soft deleted.' });
              this.closeDetails();
              this.loadUsers();
            }
          },
          error: (err) => this.messageService.add({ severity: 'error', summary: 'Error', detail: err.error?.message || 'Delete failed' })
        });
      }
    });
  }

  saveProfileOverride(): void {
    const user = this.selectedUser();
    if (!user) return;

    this.adminService.updateUser(user.id, {
      name: this.editName(),
      email: this.editEmail(),
      phone: this.editPhone()
    }).subscribe({
      next: (res) => {
        if (res.success) {
          this.messageService.add({ severity: 'success', summary: 'Success', detail: 'User override saved.' });
          this.selectedUser.set(res.data);
          this.isEditMode.set(false);
          this.loadUsers();
        }
      },
      error: (err) => this.messageService.add({ severity: 'error', summary: 'Error', detail: err.error?.message || 'Update failed' })
    });
  }
}
