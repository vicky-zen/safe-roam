import { Component, OnInit, signal, inject, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AdminService, AdminUiOption } from '../../services/admin.service';
import { MessageService } from 'primeng/api';
import { DialogModule } from 'primeng/dialog';
import { TableModule } from 'primeng/table';

@Component({
  selector: 'app-incidents',
  standalone: true,
  imports: [CommonModule, FormsModule, DialogModule, TableModule],
  templateUrl: './incidents.component.html',
  styleUrl: './incidents.component.scss'
})
export class IncidentsComponent implements OnInit {
  private adminService = inject(AdminService);
  private messageService = inject(MessageService);

  isLoading = signal(true);
  incidents = signal<any[]>([]);
  tickets = signal<any[]>([]);
  incidentStatusOptions = signal<AdminUiOption[]>([]);
  ticketStatusOptions = signal<AdminUiOption[]>([]);

  activeP1Count = computed(() => {
    return this.incidents().filter(i => i.severity === 'P1' && (i.status === 'open' || i.status === 'investigating')).length;
  });

  hasP1 = (i: any) => i.severity === 'P1';

  // Modals state
  selectedIncident = signal<any>(null);
  isIncidentDialogOpen = signal(false);
  incidentStatus = signal('open');
  incidentRootCause = signal('');
  incidentPostmortem = signal('');
  incidentTimelineEvent = signal('');

  selectedTicket = signal<any>(null);
  isTicketDialogOpen = signal(false);
  ticketStatus = signal('open');
  ticketNote = signal('');

  ngOnInit(): void {
    this.loadMetadata();
    this.loadData();
  }

  loadMetadata(): void {
    this.adminService.getUiMetadata().subscribe({
      next: (res) => {
        this.incidentStatusOptions.set(res.data.incidentStatuses);
        this.ticketStatusOptions.set(res.data.supportTicketStatuses);
      },
      error: () => this.messageService.add({ severity: 'error', summary: 'Configuration Error', detail: 'Failed to load incident workflow options.' })
    });
  }

  loadData(): void {
    this.isLoading.set(true);

    this.adminService.getIncidents({}).subscribe({
      next: (res) => {
        if (res.success) this.incidents.set(res.data);
      }
    });

    this.adminService.getSupportTickets({}).subscribe({
      next: (res) => {
        if (res.success) this.tickets.set(res.data);
        this.isLoading.set(false);
      },
      error: () => {
        this.messageService.add({ severity: 'error', summary: 'Error', detail: 'Failed to synchronize incidents streams' });
        this.isLoading.set(false);
      }
    });
  }

  openIncidentDialog(item: any): void {
    this.selectedIncident.set(item);
    this.incidentStatus.set(item.status);
    this.incidentRootCause.set(item.rootCause || '');
    this.incidentPostmortem.set(item.postmortem || '');
    this.incidentTimelineEvent.set('');
    this.isIncidentDialogOpen.set(true);
  }

  submitIncidentUpdate(): void {
    const item = this.selectedIncident();
    if (!item) return;

    this.adminService.patchIncident(item.id, {
      status: this.incidentStatus(),
      rootCause: this.incidentRootCause(),
      postmortem: this.incidentPostmortem(),
      timelineEvent: this.incidentTimelineEvent() || undefined
    }).subscribe({
      next: (res) => {
        if (res.success) {
          this.messageService.add({ severity: 'success', summary: 'Updated', detail: 'Incident updated successfully.' });
          this.isIncidentDialogOpen.set(false);
          this.loadData();
        }
      },
      error: () => this.messageService.add({ severity: 'error', summary: 'Error', detail: 'Failed to patch incident dossier.' })
    });
  }

  openTicketDialog(item: any): void {
    this.selectedTicket.set(item);
    this.ticketStatus.set(item.status);
    this.ticketNote.set(item.resolutionNote || '');
    this.isTicketDialogOpen.set(true);
  }

  submitTicketUpdate(): void {
    const item = this.selectedTicket();
    if (!item) return;

    this.adminService.patchSupportTicket(item.id, {
      status: this.ticketStatus(),
      resolutionNote: this.ticketNote()
    }).subscribe({
      next: (res) => {
        if (res.success) {
          this.messageService.add({ severity: 'success', summary: 'Resolved', detail: 'Support ticket cleared.' });
          this.isTicketDialogOpen.set(false);
          this.loadData();
        }
      },
      error: () => this.messageService.add({ severity: 'error', summary: 'Error', detail: 'Failed to update support ticket.' })
    });
  }
}
