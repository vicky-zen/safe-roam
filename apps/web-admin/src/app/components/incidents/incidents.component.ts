import { Component, OnInit, signal, inject, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import {
  AdminIncident,
  AdminService,
  AdminUiOption,
  SupportTicket,
} from '../../services/admin.service';
import { MessageService } from 'primeng/api';
import { DialogModule } from 'primeng/dialog';
import { TableModule } from 'primeng/table';

function extractErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof HttpErrorResponse) {
    const body = err.error;
    if (body && typeof body === 'object') {
      if (typeof body.error?.message === 'string') return body.error.message;
      if (typeof body.message === 'string') return body.message;
      if (typeof body.error === 'string') return body.error;
    }
    if (err.status === 403) return 'Not available — your role does not have access.';
    if (err.status === 404) return 'Not available — endpoint or record was not found.';
    if (err.status === 409) return 'Conflict — record changed or transition is not allowed.';
  }
  return fallback;
}

@Component({
  selector: 'app-incidents',
  standalone: true,
  imports: [CommonModule, FormsModule, DialogModule, TableModule],
  templateUrl: './incidents.component.html',
  styleUrl: './incidents.component.scss',
})
export class IncidentsComponent implements OnInit {
  private adminService = inject(AdminService);
  private messageService = inject(MessageService);

  readonly pageSize = 20;

  isLoadingIncidents = signal(true);
  isLoadingTickets = signal(true);
  incidentsUnavailableReason = signal<string | null>(null);
  ticketsUnavailableReason = signal<string | null>(null);
  metadataError = signal<string | null>(null);

  incidents = signal<AdminIncident[]>([]);
  tickets = signal<SupportTicket[]>([]);
  incidentsTotal = signal(0);
  ticketsTotal = signal(0);
  incidentsNextCursor = signal<string | null>(null);
  ticketsNextCursor = signal<string | null>(null);

  incidentStatusOptions = signal<AdminUiOption[]>([]);
  incidentSeverityOptions = signal<AdminUiOption[]>([]);
  ticketStatusOptions = signal<AdminUiOption[]>([]);
  ticketPriorityOptions = signal<AdminUiOption[]>([]);

  // Filters
  incidentStatusFilter = signal('');
  incidentSeverityFilter = signal('');
  incidentResponderFilter = signal('');

  ticketStatusFilter = signal('');
  ticketPriorityFilter = signal('');
  ticketAssigneeFilter = signal('');

  readonly canWriteIncidents = computed(() => this.adminService.hasPermission('incidents:write'));
  readonly canWriteTickets = computed(() => this.adminService.hasPermission('support_tickets:write'));

  readonly activeP1Count = computed(() =>
    this.incidents().filter(
      (i) => i.severity === 'P1' && (i.status === 'open' || i.status === 'investigating' || i.status === 'mitigated')
    ).length
  );

  readonly openTicketCount = computed(() =>
    this.tickets().filter((t) => t.status !== 'resolved' && t.status !== 'closed').length
  );

  // Edit Incident Dialog
  selectedIncident = signal<AdminIncident | null>(null);
  isIncidentDialogOpen = signal(false);
  incidentStatus = signal('open');
  incidentSeverity = signal('P3');
  incidentRespondersText = signal('');
  incidentRootCause = signal('');
  incidentPostmortem = signal('');
  incidentTimelineEvent = signal('');

  // Create Incident Dialog
  isCreateIncidentDialogOpen = signal(false);
  newIncidentTitle = signal('');
  newIncidentDescription = signal('');
  newIncidentSeverity = signal('P2');
  newIncidentLinkedAlertId = signal('');
  newIncidentLinkedSessionId = signal('');
  newIncidentRespondersText = signal('');
  newIncidentTimelineEvent = signal('');

  // Edit Ticket Dialog
  selectedTicket = signal<SupportTicket | null>(null);
  isTicketDialogOpen = signal(false);
  ticketStatus = signal('open');
  ticketPriority = signal('medium');
  ticketAssignedTo = signal('');
  ticketNote = signal('');

  // Create Ticket Dialog
  isCreateTicketDialogOpen = signal(false);
  newTicketSubject = signal('');
  newTicketDescription = signal('');
  newTicketPriority = signal('medium');
  newTicketUserId = signal('');
  newTicketAssignedTo = signal('');

  ngOnInit(): void {
    this.loadMetadata();
    this.loadIncidents(false);
    this.loadTickets(false);
  }

  loadMetadata(): void {
    this.metadataError.set(null);
    this.adminService.getUiMetadata().subscribe({
      next: (res) => {
        this.incidentStatusOptions.set(res.data.incidentStatuses ?? []);
        this.incidentSeverityOptions.set(res.data.incidentSeverities ?? []);
        this.ticketStatusOptions.set(res.data.supportTicketStatuses ?? []);
        this.ticketPriorityOptions.set(res.data.supportTicketPriorities ?? []);
      },
      error: (err) => {
        const msg = extractErrorMessage(err, 'Failed to load incident workflow options.');
        this.metadataError.set(msg);
        this.messageService.add({ severity: 'error', summary: 'Configuration Error', detail: msg });
      },
    });
  }

  loadIncidents(append: boolean): void {
    this.isLoadingIncidents.set(true);
    if (!append) {
      this.incidentsUnavailableReason.set(null);
    }
    this.adminService
      .getIncidents({
        limit: this.pageSize,
        cursor: append ? (this.incidentsNextCursor() ?? undefined) : undefined,
        status: this.incidentStatusFilter() || undefined,
        severity: this.incidentSeverityFilter() || undefined,
        responder: this.incidentResponderFilter().trim() || undefined,
      })
      .subscribe({
        next: (res) => {
          this.incidents.set(append ? [...this.incidents(), ...(res.data ?? [])] : (res.data ?? []));
          this.incidentsTotal.set(Number(res.meta?.total ?? this.incidents().length));
          this.incidentsNextCursor.set(res.meta?.hasMore ? (res.meta.nextCursor ?? null) : null);
          this.incidentsUnavailableReason.set(null);
          this.isLoadingIncidents.set(false);
        },
        error: (err) => {
          const msg = extractErrorMessage(err, 'Not available — failed to load safety incidents.');
          if (!append) {
            this.incidents.set([]);
            this.incidentsTotal.set(0);
            this.incidentsNextCursor.set(null);
            this.incidentsUnavailableReason.set(msg);
          }
          this.messageService.add({ severity: 'error', summary: 'Incidents Unavailable', detail: msg });
          this.isLoadingIncidents.set(false);
        },
      });
  }

  loadTickets(append: boolean): void {
    this.isLoadingTickets.set(true);
    if (!append) {
      this.ticketsUnavailableReason.set(null);
    }
    this.adminService
      .getSupportTickets({
        limit: this.pageSize,
        cursor: append ? (this.ticketsNextCursor() ?? undefined) : undefined,
        status: this.ticketStatusFilter() || undefined,
        priority: this.ticketPriorityFilter() || undefined,
        assignedTo: this.ticketAssigneeFilter().trim() || undefined,
      })
      .subscribe({
        next: (res) => {
          this.tickets.set(append ? [...this.tickets(), ...(res.data ?? [])] : (res.data ?? []));
          this.ticketsTotal.set(Number(res.meta?.total ?? this.tickets().length));
          this.ticketsNextCursor.set(res.meta?.hasMore ? (res.meta.nextCursor ?? null) : null);
          this.ticketsUnavailableReason.set(null);
          this.isLoadingTickets.set(false);
        },
        error: (err) => {
          const msg = extractErrorMessage(err, 'Not available — failed to load support tickets.');
          if (!append) {
            this.tickets.set([]);
            this.ticketsTotal.set(0);
            this.ticketsNextCursor.set(null);
            this.ticketsUnavailableReason.set(msg);
          }
          this.messageService.add({ severity: 'error', summary: 'Tickets Unavailable', detail: msg });
          this.isLoadingTickets.set(false);
        },
      });
  }

  formatResponders(item: AdminIncident): string {
    if (item.responderDetails && item.responderDetails.length > 0) {
      return item.responderDetails.map((r) => r.name).join(', ');
    }
    return item.responders?.length ? item.responders.join(', ') : 'None';
  }

  private parseIdList(raw: string): string[] {
    return raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }

  // ── Incident Create & Edit ─────────────────────────────────
  openCreateIncidentDialog(): void {
    this.newIncidentTitle.set('');
    this.newIncidentDescription.set('');
    this.newIncidentSeverity.set('P2');
    this.newIncidentLinkedAlertId.set('');
    this.newIncidentLinkedSessionId.set('');
    this.newIncidentRespondersText.set('');
    this.newIncidentTimelineEvent.set('');
    this.isCreateIncidentDialogOpen.set(true);
  }

  submitCreateIncident(): void {
    const title = this.newIncidentTitle().trim();
    if (!title) {
      this.messageService.add({ severity: 'warn', summary: 'Validation', detail: 'Incident title is required.' });
      return;
    }
    const responders = this.parseIdList(this.newIncidentRespondersText());
    this.adminService
      .createIncident({
        title,
        description: this.newIncidentDescription().trim() || undefined,
        severity: this.newIncidentSeverity(),
        linkedAlertId: this.newIncidentLinkedAlertId().trim() || undefined,
        linkedSessionId: this.newIncidentLinkedSessionId().trim() || undefined,
        responders: responders.length > 0 ? responders : undefined,
        timelineEvent: this.newIncidentTimelineEvent().trim() || undefined,
      })
      .subscribe({
        next: () => {
          this.messageService.add({ severity: 'success', summary: 'Created', detail: 'Safety incident logged.' });
          this.isCreateIncidentDialogOpen.set(false);
          this.loadIncidents(false);
        },
        error: (err) => {
          this.messageService.add({
            severity: 'error',
            summary: 'Create Failed',
            detail: extractErrorMessage(err, 'Failed to create incident.'),
          });
        },
      });
  }

  openIncidentDialog(item: AdminIncident): void {
    this.selectedIncident.set(item);
    this.incidentStatus.set(item.status);
    this.incidentSeverity.set(item.severity);
    this.incidentRespondersText.set((item.responders ?? []).join(', '));
    this.incidentRootCause.set(item.rootCause || '');
    this.incidentPostmortem.set(item.postmortem || '');
    this.incidentTimelineEvent.set('');
    this.isIncidentDialogOpen.set(true);
  }

  submitIncidentUpdate(): void {
    const item = this.selectedIncident();
    if (!item) return;

    this.adminService
      .patchIncident(item.id, {
        version: item.version,
        status: this.incidentStatus(),
        severity: this.incidentSeverity(),
        responders: this.parseIdList(this.incidentRespondersText()),
        rootCause: this.incidentRootCause().trim() || null,
        postmortem: this.incidentPostmortem().trim() || null,
        timelineEvent: this.incidentTimelineEvent().trim() || undefined,
      })
      .subscribe({
        next: () => {
          this.messageService.add({ severity: 'success', summary: 'Updated', detail: 'Incident updated successfully.' });
          this.isIncidentDialogOpen.set(false);
          this.loadIncidents(false);
        },
        error: (err) => {
          this.messageService.add({
            severity: 'error',
            summary: 'Update Rejected',
            detail: extractErrorMessage(err, 'Failed to update incident.'),
          });
        },
      });
  }

  // ── Ticket Create & Edit ───────────────────────────────────
  openCreateTicketDialog(): void {
    this.newTicketSubject.set('');
    this.newTicketDescription.set('');
    this.newTicketPriority.set('medium');
    this.newTicketUserId.set('');
    this.newTicketAssignedTo.set('');
    this.isCreateTicketDialogOpen.set(true);
  }

  submitCreateTicket(): void {
    const subject = this.newTicketSubject().trim();
    if (!subject) {
      this.messageService.add({ severity: 'warn', summary: 'Validation', detail: 'Ticket subject is required.' });
      return;
    }
    this.adminService
      .createSupportTicket({
        subject,
        description: this.newTicketDescription().trim() || undefined,
        priority: this.newTicketPriority(),
        userId: this.newTicketUserId().trim() || undefined,
        assignedTo: this.newTicketAssignedTo().trim() || undefined,
      })
      .subscribe({
        next: () => {
          this.messageService.add({ severity: 'success', summary: 'Created', detail: 'Support ticket created.' });
          this.isCreateTicketDialogOpen.set(false);
          this.loadTickets(false);
        },
        error: (err) => {
          this.messageService.add({
            severity: 'error',
            summary: 'Create Failed',
            detail: extractErrorMessage(err, 'Failed to create support ticket.'),
          });
        },
      });
  }

  openTicketDialog(item: SupportTicket): void {
    this.selectedTicket.set(item);
    this.ticketStatus.set(item.status);
    this.ticketPriority.set(item.priority);
    this.ticketAssignedTo.set(item.assignedTo || '');
    this.ticketNote.set(item.resolutionNote || '');
    this.isTicketDialogOpen.set(true);
  }

  submitTicketUpdate(): void {
    const item = this.selectedTicket();
    if (!item) return;

    this.adminService
      .patchSupportTicket(item.id, {
        version: item.version,
        status: this.ticketStatus(),
        priority: this.ticketPriority(),
        assignedTo: this.ticketAssignedTo().trim() || null,
        resolutionNote: this.ticketNote().trim() || null,
      })
      .subscribe({
        next: () => {
          this.messageService.add({ severity: 'success', summary: 'Updated', detail: 'Support ticket updated.' });
          this.isTicketDialogOpen.set(false);
          this.loadTickets(false);
        },
        error: (err) => {
          this.messageService.add({
            severity: 'error',
            summary: 'Update Rejected',
            detail: extractErrorMessage(err, 'Failed to update support ticket.'),
          });
        },
      });
  }
}
