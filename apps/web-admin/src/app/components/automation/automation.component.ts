import { Component, OnInit, signal, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AdminService, AdminUiOption } from '../../services/admin.service';
import { HeaderService } from '../../services/header.service';
import { MessageService } from 'primeng/api';
import { TableModule } from 'primeng/table';
import { DialogModule } from 'primeng/dialog';

@Component({
  selector: 'app-automation',
  standalone: true,
  imports: [CommonModule, FormsModule, TableModule, DialogModule],
  templateUrl: './automation.component.html',
  styleUrl: './automation.component.scss'
})
export class AutomationComponent implements OnInit {
  private adminService = inject(AdminService);
  private headerService = inject(HeaderService);
  private messageService = inject(MessageService);

  isLoading = signal(true);
  rules = signal<any[]>([]);
  isCreateDialogOpen = signal(false);
  triggerOptions = signal<AdminUiOption[]>([]);
  conditionOptions = signal<AdminUiOption[]>([]);
  actionOptions = signal<AdminUiOption[]>([]);

  // Form fields
  ruleName = signal('');
  triggerType = signal('');
  
  // Rule conditions form helpers
  condKey = signal('');
  condValue = signal('critical');

  // Rule actions form helpers
  actionType = signal('');
  actionRecipient = signal('');

  ngOnInit(): void {
    this.headerService.actions.set([
      {
        label: 'Create Rule',
        icon: 'bolt',
        class: 'sr-btn-sm',
        action: () => this.openCreateDialog(),
        ariaLabel: 'Create new automation rule'
      }
    ]);
    this.loadMetadata();
    this.loadRules();
  }

  loadMetadata(): void {
    this.adminService.getUiMetadata().subscribe({
      next: (res) => {
        const options = res.data.automation;
        if (!options) {
          this.messageService.add({ severity: 'warn', summary: 'Not Available', detail: 'Automation options are not available yet.' });
          return;
        }
        this.triggerOptions.set(options.triggers);
        this.conditionOptions.set(options.conditionFields);
        this.actionOptions.set(options.actions);
        this.triggerType.set(options.triggers[0]?.value ?? '');
        this.condKey.set(options.conditionFields[0]?.value ?? '');
        this.actionType.set(options.actions[0]?.value ?? '');
      },
      error: () => this.messageService.add({ severity: 'error', summary: 'Configuration Error', detail: 'Failed to load automation options.' })
    });
  }

  loadRules(): void {
    this.isLoading.set(true);
    this.adminService.getAutomations({}).subscribe({
      next: (res) => {
        if (res.success) {
          this.rules.set(res.data);
        }
        this.isLoading.set(false);
      },
      error: () => {
        this.messageService.add({ severity: 'error', summary: 'Error', detail: 'Failed to retrieve automation rules.' });
        this.isLoading.set(false);
      }
    });
  }

  openCreateDialog(): void {
    this.ruleName.set('');
    this.triggerType.set(this.triggerOptions()[0]?.value ?? '');
    this.condKey.set(this.conditionOptions()[0]?.value ?? '');
    this.condValue.set('critical');
    this.actionType.set(this.actionOptions()[0]?.value ?? '');
    this.actionRecipient.set('');
    this.isCreateDialogOpen.set(true);
  }

  createRule(): void {
    if (!this.ruleName().trim() || !this.triggerType() || !this.condKey() || !this.actionType()) {
      this.messageService.add({ severity: 'warn', summary: 'Warning', detail: 'Rule name is required.' });
      return;
    }

    const payload = {
      name: this.ruleName().trim(),
      triggerType: this.triggerType(),
      conditions: {
        [this.condKey()]: this.condValue()
      },
      actions: [
        {
          type: this.actionType(),
          params: this.actionRecipient() ? { recipient: this.actionRecipient() } : {}
        }
      ],
      isActive: true
    };

    this.adminService.createAutomation(payload).subscribe({
      next: (res) => {
        if (res.success) {
          this.messageService.add({ severity: 'success', summary: 'Created', detail: 'Automation rule created successfully.' });
          this.isCreateDialogOpen.set(false);
          this.loadRules();
        }
      },
      error: () => {
        this.messageService.add({ severity: 'error', summary: 'Error', detail: 'Failed to create automation rule.' });
      }
    });
  }

  toggleRule(rule: any): void {
    this.adminService.patchAutomation(rule.id, { isActive: !rule.isActive }).subscribe({
      next: (res) => {
        if (res.success) {
          this.messageService.add({ severity: 'success', summary: 'Updated', detail: `Rule status updated.` });
          this.loadRules();
        }
      },
      error: () => {
        this.messageService.add({ severity: 'error', summary: 'Error', detail: 'Failed to toggle automation rule.' });
      }
    });
  }
}
