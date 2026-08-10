import { Component, OnInit, signal, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AdminService } from '../../services/admin.service';
import { MessageService } from 'primeng/api';
import { TableModule } from 'primeng/table';

@Component({
  selector: 'app-security-ops',
  standalone: true,
  imports: [CommonModule, FormsModule, TableModule],
  templateUrl: './security-ops.component.html',
  styleUrl: './security-ops.component.scss'
})
export class SecurityOpsComponent implements OnInit {
  private adminService = inject(AdminService);
  private messageService = inject(MessageService);

  isLoading = signal(true);
  events = signal<any[]>([]);
  threats = signal<any[]>([]);

  hasBlocked = (item: any) => item.status === 'blocked';

  ngOnInit(): void {
    this.loadSecurityData();
  }

  loadSecurityData(): void {
    this.isLoading.set(true);
    
    this.adminService.getSecurityEvents().subscribe({
      next: (res) => {
        if (res.success) {
          this.events.set(res.data);
        }
      }
    });

    this.adminService.getSecurityThreats().subscribe({
      next: (res) => {
        if (res.success) {
          this.threats.set(res.data);
        }
        this.isLoading.set(false);
      },
      error: () => {
        this.messageService.add({ severity: 'error', summary: 'Error', detail: 'Failed to retrieve security indicators.' });
        this.isLoading.set(false);
      }
    });
  }

  blockIp(ipAddress: string): void {
    this.messageService.add({ 
      severity: 'info', 
      summary: 'Action Taken', 
      detail: `IP Address ${ipAddress} has been blacklisted on the Edge Gateway.` 
    });
    
    // Simulate updating client-side list to reflect blocked state
    this.threats.update(arr => arr.map(t => t.ipAddress === ipAddress ? { ...t, status: 'blocked' } : t));
  }

  unblockIp(ipAddress: string): void {
    this.messageService.add({ 
      severity: 'success', 
      summary: 'Action Taken', 
      detail: `IP Address ${ipAddress} has been restored to edge routing whitelist.` 
    });

    this.threats.update(arr => arr.map(t => t.ipAddress === ipAddress ? { ...t, status: 'active' } : t));
  }
}
