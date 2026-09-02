import { Component, OnInit, signal, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AdminService } from '../../services/admin.service';
import { HeaderService } from '../../services/header.service';
import { MessageService } from 'primeng/api';
import { TableModule } from 'primeng/table';
import { DialogModule } from 'primeng/dialog';
import { SafeIconComponent } from '../ui/safe-icon/safe-icon.component';

@Component({
  selector: 'app-feature-flags',
  standalone: true,
  imports: [CommonModule, FormsModule, TableModule, DialogModule, SafeIconComponent],
  templateUrl: './feature-flags.component.html',
  styleUrl: './feature-flags.component.scss'
})
export class FeatureFlagsComponent implements OnInit {
  private adminService = inject(AdminService);
  private headerService = inject(HeaderService);
  private messageService = inject(MessageService);

  isLoading = signal(true);
  flags = signal<any[]>([]);
  isCreateDialogOpen = signal(false);

  // Form fields
  newFlagKey = signal('');
  newFlagDesc = signal('');
  newFlagEnabled = signal(false);
  newFlagRollout = signal(0);
  newFlagCountries = signal('');

  // Editing state
  selectedFlag = signal<any>(null);
  isEditDialogOpen = signal(false);
  editFlagEnabled = signal(false);
  editFlagRollout = signal(0);
  editFlagCountries = signal('');

  ngOnInit(): void {
    this.headerService.actions.set([
      {
        label: 'Create Flag',
        icon: 'plus',
        class: 'sr-btn-sm',
        action: () => this.openCreateDialog(),
        ariaLabel: 'Create new feature flag'
      }
    ]);
    this.loadFlags();
  }

  loadFlags(): void {
    this.isLoading.set(true);
    this.adminService.getFeatureFlags({}).subscribe({
      next: (res) => {
        if (res.success) {
          this.flags.set(res.data);
        }
        this.isLoading.set(false);
      },
      error: () => {
        this.messageService.add({ severity: 'error', summary: 'Error', detail: 'Failed to load feature flags.' });
        this.isLoading.set(false);
      }
    });
  }

  openCreateDialog(): void {
    this.newFlagKey.set('');
    this.newFlagDesc.set('');
    this.newFlagEnabled.set(false);
    this.newFlagRollout.set(0);
    this.newFlagCountries.set('');
    this.isCreateDialogOpen.set(true);
  }

  createFlag(): void {
    if (!this.newFlagKey().trim()) {
      this.messageService.add({ severity: 'warn', summary: 'Warning', detail: 'Feature key is required.' });
      return;
    }

    const payload = {
      key: this.newFlagKey().trim(),
      description: this.newFlagDesc(),
      isEnabled: this.newFlagEnabled(),
      percentageRollout: Number(this.newFlagRollout()),
      targetedCountries: this.newFlagCountries()
        ? this.newFlagCountries().split(',').map(s => s.trim().toUpperCase())
        : []
    };

    this.adminService.createFeatureFlag(payload).subscribe({
      next: (res) => {
        if (res.success) {
          this.messageService.add({ severity: 'success', summary: 'Success', detail: 'Feature flag created successfully.' });
          this.isCreateDialogOpen.set(false);
          this.loadFlags();
        }
      },
      error: () => {
        this.messageService.add({ severity: 'error', summary: 'Error', detail: 'Failed to create feature flag.' });
      }
    });
  }

  openEditDialog(flag: any): void {
    this.selectedFlag.set(flag);
    this.editFlagEnabled.set(flag.isEnabled);
    this.editFlagRollout.set(flag.percentageRollout);
    this.editFlagCountries.set(flag.targetedCountries ? flag.targetedCountries.join(', ') : '');
    this.isEditDialogOpen.set(true);
  }

  saveEdit(): void {
    const flag = this.selectedFlag();
    if (!flag) return;

    const payload = {
      isEnabled: this.editFlagEnabled(),
      percentageRollout: Number(this.editFlagRollout()),
      targetedCountries: this.editFlagCountries()
        ? this.editFlagCountries().split(',').map(s => s.trim().toUpperCase())
        : []
    };

    this.adminService.patchFeatureFlag(flag.id, payload).subscribe({
      next: (res) => {
        if (res.success) {
          this.messageService.add({ severity: 'success', summary: 'Updated', detail: 'Feature flag updated.' });
          this.isEditDialogOpen.set(false);
          this.loadFlags();
        }
      },
      error: () => {
        this.messageService.add({ severity: 'error', summary: 'Error', detail: 'Failed to update feature flag.' });
      }
    });
  }

  toggleFlagQuick(flag: any): void {
    this.adminService.patchFeatureFlag(flag.id, { isEnabled: !flag.isEnabled }).subscribe({
      next: (res) => {
        if (res.success) {
          this.messageService.add({ severity: 'success', summary: 'Toggled', detail: `${flag.key} state modified.` });
          this.loadFlags();
        }
      },
      error: () => {
        this.messageService.add({ severity: 'error', summary: 'Error', detail: 'Failed to toggle feature flag.' });
      }
    });
  }
}
