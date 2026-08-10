import { Component, OnInit, signal, inject, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AdminService } from '../../services/admin.service';
import { HeaderService } from '../../services/header.service';
import { MessageService, ConfirmationService } from 'primeng/api';
import { TableModule } from 'primeng/table';
import { ButtonModule } from 'primeng/button';
import { TagModule } from 'primeng/tag';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { InputTextareaModule } from 'primeng/inputtextarea';
import { MultiSelectModule } from 'primeng/multiselect';
import { DropdownModule } from 'primeng/dropdown';
import { InputSwitchModule } from 'primeng/inputswitch';
import { ToolbarModule } from 'primeng/toolbar';
import { TooltipModule } from 'primeng/tooltip';
import { SkeletonModule } from 'primeng/skeleton';
import { BadgeModule } from 'primeng/badge';
import { ConfirmDialogModule } from 'primeng/confirmdialog';

interface WebhookEvent {
  value: string;
  label: string;
  category: string;
  description: string;
}

@Component({
  selector: 'app-webhooks',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    TableModule,
    ButtonModule,
    TagModule,
    DialogModule,
    InputTextModule,
    InputTextareaModule,
    MultiSelectModule,
    DropdownModule,
    InputSwitchModule,
    ToolbarModule,
    TooltipModule,
    SkeletonModule,
    BadgeModule,
    ConfirmDialogModule,
  ],
  templateUrl: './webhooks.component.html',
  styleUrl: './webhooks.component.scss',
})
export class WebhooksComponent implements OnInit {
  private adminService = inject(AdminService);
  private headerService = inject(HeaderService);
  private messageService = inject(MessageService);
  private confirmationService = inject(ConfirmationService);

  // State
  isLoading = signal(true);
  webhooks = signal<any[]>([]);
  eventCatalog = signal<WebhookEvent[]>([]);
  stats = signal<any>(null);

  // Event categories for grouping
  eventCategories = computed(() => {
    const events = this.eventCatalog();
    const categories: Record<string, WebhookEvent[]> = {};
    events.forEach(e => {
      if (!categories[e.category]) categories[e.category] = [];
      categories[e.category].push(e);
    });
    return categories;
  });

  // Create dialog state
  isCreateDialogOpen = signal(false);
  createName = signal('');
  createUrl = signal('');
  createEvents = signal<string[]>([]);
  createMethod = signal('POST');
  createTimeout = signal(30);
  createRetries = signal(3);
  createSignPayload = signal(true);

  // Edit dialog state
  isEditDialogOpen = signal(false);
  selectedWebhook = signal<any>(null);
  editName = signal('');
  editUrl = signal('');
  editEvents = signal<string[]>([]);
  editActive = signal(true);
  editMethod = signal('POST');
  editTimeout = signal(30);
  editRetries = signal(3);
  editSignPayload = signal(true);

  // Detail/Toggle dialog state
  isDetailDialogOpen = signal(false);
  deliveryPage = signal(1);
  deliveries = signal<any[]>([]);
  deliveryTotal = signal(0);

  // Secret display
  newWebhookSecret = signal<string | null>(null);
  regeneratedSecret = signal<string | null>(null);

  methods = ['GET', 'POST', 'PUT', 'PATCH'];

  ngOnInit(): void {
    this.headerService.actions.set([
      {
        label: 'Create Webhook',
        icon: 'pi pi-plus',
        class: 'sr-btn-sm',
        action: () => this.openCreateDialog(),
        ariaLabel: 'Create new webhook',
      },
      {
        label: 'Refresh',
        icon: 'pi pi-refresh',
        class: 'sr-btn-sm',
        action: () => this.loadData(),
        ariaLabel: 'Refresh webhooks',
      },
    ]);
    this.loadData();
  }

  loadData(): void {
    this.isLoading.set(true);
    this.newWebhookSecret.set(null);

    this.adminService.getWebhookEvents().subscribe({
      next: (res) => {
        if (res.success) this.eventCatalog.set(res.data);
      },
    });

    this.adminService.getWebhookStats().subscribe({
      next: (res) => {
        if (res.success) this.stats.set(res.data);
      },
    });

    this.adminService.getWebhooks().subscribe({
      next: (res) => {
        if (res.success) this.webhooks.set(res.data);
        this.isLoading.set(false);
      },
      error: () => {
        this.messageService.add({
          severity: 'error',
          summary: 'Error',
          detail: 'Failed to load webhooks.',
        });
        this.isLoading.set(false);
      },
    });
  }

  // ── Create Dialog ─────────────────────────────────────────────
  openCreateDialog(): void {
    this.createName.set('');
    this.createUrl.set('');
    this.createEvents.set([]);
    this.createMethod.set('POST');
    this.createTimeout.set(30);
    this.createRetries.set(3);
    this.createSignPayload.set(true);
    this.isCreateDialogOpen.set(true);
  }

  createWebhook(): void {
    if (!this.createName().trim()) {
      this.messageService.add({
        severity: 'warn',
        summary: 'Validation',
        detail: 'Webhook name is required.',
      });
      return;
    }
    if (!this.createUrl().trim()) {
      this.messageService.add({
        severity: 'warn',
        summary: 'Validation',
        detail: 'Webhook URL is required.',
      });
      return;
    }
    if (this.createEvents().length === 0) {
      this.messageService.add({
        severity: 'warn',
        summary: 'Validation',
        detail: 'Select at least one event.',
      });
      return;
    }

    this.adminService
      .createWebhook({
        name: this.createName().trim(),
        url: this.createUrl().trim(),
        events: this.createEvents(),
        method: this.createMethod(),
        timeoutSeconds: this.createTimeout(),
        maxRetries: this.createRetries(),
        signPayload: this.createSignPayload(),
      })
      .subscribe({
        next: (res) => {
          if (res.success) {
            this.newWebhookSecret.set(res.data.secret);
            this.messageService.add({
              severity: 'success',
              summary: 'Created',
              detail: 'Webhook created successfully. Copy the secret below!',
            });
            this.isCreateDialogOpen.set(false);
            this.loadData();
          }
        },
        error: (err) => {
          this.messageService.add({
            severity: 'error',
            summary: 'Error',
            detail: err.error?.message || 'Failed to create webhook.',
          });
        },
      });
  }

  // ── Edit Dialog ────────────────────────────────────────────────
  openEditDialog(webhook: any): void {
    this.selectedWebhook.set(webhook);
    this.editName.set(webhook.name);
    this.editUrl.set(webhook.url);
    this.editEvents.set(webhook.events || []);
    this.editActive.set(webhook.isActive);
    this.editMethod.set(webhook.method || 'POST');
    this.editTimeout.set(webhook.timeoutSeconds || 30);
    this.editRetries.set(webhook.maxRetries || 3);
    this.editSignPayload.set(webhook.signPayload ?? true);
    this.isEditDialogOpen.set(true);
  }

  saveWebhook(): void {
    const webhook = this.selectedWebhook();
    if (!webhook) return;

    this.adminService
      .updateWebhook(webhook.id, {
        name: this.editName().trim(),
        url: this.editUrl().trim(),
        events: this.editEvents(),
        method: this.editMethod(),
        timeoutSeconds: this.editTimeout(),
        maxRetries: this.editRetries(),
        signPayload: this.editSignPayload(),
      })
      .subscribe({
        next: (res) => {
          if (res.success) {
            this.messageService.add({
              severity: 'success',
              summary: 'Updated',
              detail: 'Webhook updated successfully.',
            });
            this.isEditDialogOpen.set(false);
            this.loadData();
          }
        },
        error: (err) => {
          this.messageService.add({
            severity: 'error',
            summary: 'Error',
            detail: err.error?.message || 'Failed to update webhook.',
          });
        },
      });
  }

  // ── Detail Dialog (Delivery History) ───────────────────────────
  openDetailDialog(webhook: any): void {
    this.selectedWebhook.set(webhook);
    this.deliveryPage.set(1);
    this.loadDeliveries(webhook.id);
    this.isDetailDialogOpen.set(true);
  }

  loadDeliveries(webhookId: string): void {
    this.adminService
      .getWebhookDeliveries(webhookId, { page: this.deliveryPage(), limit: 20 })
      .subscribe({
        next: (res) => {
          if (res.success) {
            this.deliveries.set(res.data);
            this.deliveryTotal.set(res.meta?.total || 0);
          }
        },
      });
  }

  changeDeliveryPage(dir: number): void {
    const newPage = this.deliveryPage() + dir;
    if (newPage < 1) return;
    this.deliveryPage.set(newPage);
    this.loadDeliveries(this.selectedWebhook().id);
  }

  // ── Toggle ─────────────────────────────────────────────────────
  toggleWebhook(webhook: any): void {
    this.adminService.toggleWebhook(webhook.id).subscribe({
      next: (res) => {
        if (res.success) {
          this.messageService.add({
            severity: 'success',
            summary: 'Toggled',
            detail: `Webhook ${res.data.isActive ? 'enabled' : 'disabled'}.`,
          });
          this.loadData();
        }
      },
      error: () => {
        this.messageService.add({
          severity: 'error',
          summary: 'Error',
          detail: 'Failed to toggle webhook.',
        });
      },
    });
  }

  // ── Test ────────────────────────────────────────────────────────
  testWebhook(webhook: any): void {
    this.adminService.testWebhook(webhook.id).subscribe({
      next: (res) => {
        if (res.success) {
          if (res.data.success) {
            this.messageService.add({
              severity: 'success',
              summary: 'Test Successful',
              detail: `Webhook responded in ${res.data.responseTime}ms (HTTP ${res.data.status})`,
            });
          } else {
            this.messageService.add({
              severity: 'warn',
              summary: 'Test Failed',
              detail: res.data.error || `HTTP ${res.data.status || 'unknown'}`,
            });
          }
        }
      },
      error: (err) => {
        this.messageService.add({
          severity: 'error',
          summary: 'Error',
          detail: err.error?.message || 'Test failed.',
        });
      },
    });
  }

  // ── Regenerate Secret ──────────────────────────────────────────
  regenerateSecret(webhook: any): void {
    this.confirmationService.confirm({
      message: 'Regenerate the webhook secret? The old secret will stop working immediately.',
      header: 'Confirm Secret Regeneration',
      icon: 'pi pi-exclamation-triangle',
      accept: () => {
        this.adminService.regenerateWebhookSecret(webhook.id).subscribe({
          next: (res) => {
            if (res.success) {
              this.regeneratedSecret.set(res.data.secret);
              this.messageService.add({
                severity: 'success',
                summary: 'Secret Regenerated',
                detail: 'Copy the new secret now — it will not be shown again.',
              });
            }
          },
        });
      },
    });
  }

  // ── Delete ─────────────────────────────────────────────────────
  deleteWebhook(webhook: any): void {
    this.confirmationService.confirm({
      message: `Delete webhook "${webhook.name}"? This cannot be undone.`,
      header: 'Confirm Deletion',
      icon: 'pi pi-exclamation-triangle',
      acceptButtonStyleClass: 'sr-btn sr-btn-danger',
      accept: () => {
        this.adminService.deleteWebhook(webhook.id).subscribe({
          next: (res) => {
            if (res.success) {
              this.messageService.add({
                severity: 'success',
                summary: 'Deleted',
                detail: 'Webhook removed.',
              });
              this.loadData();
            }
          },
          error: (err) => {
            this.messageService.add({
              severity: 'error',
              summary: 'Error',
              detail: err.error?.message || 'Failed to delete webhook.',
            });
          },
        });
      },
    });
  }

  // ── Helpers ─────────────────────────────────────────────────────
  getEventLabel(value: string): string {
    const event = this.eventCatalog().find(e => e.value === value);
    return event ? event.label : value;
  }

  getSuccessRate(webhook: any): number {
    const total = webhook.successCount + webhook.failureCount;
    if (total === 0) return 100;
    return Math.round((webhook.successCount / total) * 100);
  }

  getStatusSeverity(isActive: boolean): string {
    return isActive ? 'success' : 'secondary';
  }

  getStatusLabel(isActive: boolean): string {
    return isActive ? 'Active' : 'Disabled';
  }

  copyToClipboard(text: string): void {
    navigator.clipboard.writeText(text).then(() => {
      this.messageService.add({
        severity: 'info',
        summary: 'Copied',
        detail: 'Secret copied to clipboard.',
        life: 2000,
      });
    });
  }

  closeCreateDialog(): void {
    this.isCreateDialogOpen.set(false);
    this.newWebhookSecret.set(null);
  }

  closeDetailDialog(): void {
    this.isDetailDialogOpen.set(false);
    this.regeneratedSecret.set(null);
  }
}