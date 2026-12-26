import { Component, OnInit, signal, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, RouterModule } from '@angular/router';
import { AdminService } from '../../services/admin.service';
import { HeaderService } from '../../services/header.service';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { TableModule } from 'primeng/table';
import { SafeIconComponent } from '../ui/safe-icon/safe-icon.component';

interface TimelineEvent {
  date: Date;
  type: string; // 'trip_started' | 'trip_ended' | 'alert_triggered' | 'fraud_detected' | 'ticket_created'
  label: string;
  description: string;
}

@Component({
  selector: 'app-user-intelligence',
  standalone: true,
  imports: [CommonModule, RouterModule, ButtonModule, TableModule, SafeIconComponent],
  templateUrl: './user-intelligence.component.html',
  styleUrl: './user-intelligence.component.scss'
})
export class UserIntelligenceComponent implements OnInit {
  private route = inject(ActivatedRoute);
  private adminService = inject(AdminService);
  private headerService = inject(HeaderService);
  private messageService = inject(MessageService);

  userId = signal<string>('');
  isLoading = signal(true);
  profile = signal<any>(null);
  riskScore = signal<number>(0);

  // Raw lists
  trips = signal<any[]>([]);
  alerts = signal<any[]>([]);
  fraudCases = signal<any[]>([]);
  tickets = signal<any[]>([]);

  // Computed timelines
  timeline = signal<TimelineEvent[]>([]);

  ngOnInit(): void {
    const id = this.route.snapshot.params['id'];
    if (id) {
      this.userId.set(id);
      this.loadUser360();
    }
  }

  loadUser360(): void {
    this.isLoading.set(true);
    this.adminService.getUserIntelligence(this.userId()).subscribe({
      next: (res) => {
        if (res.success) {
          const data = res.data;
          this.profile.set(data.profile);
          this.riskScore.set(data.riskScore);
          this.trips.set(data.trips || []);
          this.alerts.set(data.alerts || []);
          this.fraudCases.set(data.fraudCases || []);
          this.tickets.set(data.tickets || []);

          this.compileTimeline();
          this.updateHeader();
        }
        this.isLoading.set(false);
      },
      error: () => {
        this.messageService.add({ severity: 'error', summary: 'Error', detail: 'Failed to retrieve User 360 intelligence dossier' });
        this.isLoading.set(false);
      }
    });
  }

  compileTimeline(): void {
    const events: TimelineEvent[] = [];

    // Map Trips
    this.trips().forEach(t => {
      events.push({
        date: new Date(t.startedAt),
        type: 'trip_started',
        label: 'Travel Journey Initialized',
        description: `Mode: ${t.transportMode || 'unknown'}, Origin: [${t.originLat}, ${t.originLng}]`
      });
      if (t.endedAt) {
        events.push({
          date: new Date(t.endedAt),
          type: 'trip_ended',
          label: 'Travel Journey Completed',
          description: `Ended normally at expected location`
        });
      }
    });

    // Map Alerts
    this.alerts().forEach(a => {
      events.push({
        date: new Date(a.anomalyTriggeredAt || a.createdAt),
        type: 'alert_triggered',
        label: `Distress Anomaly Flagged (${a.severity.toUpperCase()})`,
        description: `Type: ${a.alertType}, Status: ${a.status}. Notes: ${a.resolutionNote || 'None'}`
      });
    });

    // Map Fraud Cases
    this.fraudCases().forEach(f => {
      events.push({
        date: new Date(f.createdAt),
        type: 'fraud_detected',
        label: `Fraud Shield Case Opened (${f.status.toUpperCase()})`,
        description: `Reason: ${f.reason}, resolution: ${f.resolutionNote || 'Pending audit'}`
      });
    });

    // Map Support Tickets
    this.tickets().forEach(t => {
      events.push({
        date: new Date(t.createdAt),
        type: 'ticket_created',
        label: `Support Ticket Opened [${t.priority.toUpperCase()}]`,
        description: `Subject: ${t.subject}, Status: ${t.status}`
      });
    });

    // Sort chronologically desc
    events.sort((a, b) => b.date.getTime() - a.date.getTime());
    this.timeline.set(events);
  }

  toggleSuspension(): void {
    const isSuspended = this.profile().isSuspended;
    this.adminService.suspendUser(this.userId(), !isSuspended, 'Administrative policy review').subscribe({
      next: (res) => {
        if (res.success) {
          this.messageService.add({
            severity: 'success',
            summary: 'Profile Updated',
            detail: `User status changed to ${!isSuspended ? 'Suspended' : 'Active'}`
          });
          this.loadUser360();
        }
      },
      error: () => this.messageService.add({ severity: 'error', summary: 'Error', detail: 'Failed to update user suspension state' })
    });
  }

  updateHeader(): void {
    const p = this.profile();
    if (!p) return;
    this.headerService.actions.set([
      {
        label: p.isSuspended ? 'Reactivate Profile' : 'Suspend Profile',
        icon: p.isSuspended ? 'check' : 'ban',
        class: p.isSuspended ? 'sr-btn-success sr-btn-sm' : 'sr-btn-outline sr-btn-sm',
        action: () => this.toggleSuspension(),
        ariaLabel: p.isSuspended ? 'Reactivate citizen profile' : 'Suspend citizen profile'
      }
    ]);
  }
}
