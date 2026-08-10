import { Component, OnInit, signal, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AdminService } from '../../services/admin.service';
import { HeaderService } from '../../services/header.service';
import { MessageService } from 'primeng/api';
import { TableModule } from 'primeng/table';

@Component({
  selector: 'app-data-explorer',
  standalone: true,
  imports: [CommonModule, FormsModule, TableModule],
  templateUrl: './data-explorer.component.html',
  styleUrl: './data-explorer.component.scss'
})
export class DataExplorerComponent implements OnInit {
  private adminService = inject(AdminService);
  private headerService = inject(HeaderService);
  private messageService = inject(MessageService);

  isLoading = signal(false);
  
  // Query fields
  targetTable = signal('User');
  selectedColumns = signal<string[]>(['id', 'name', 'email', 'createdAt']);
  filterField = signal('isSuspended');
  filterOperator = signal('equals');
  filterValue = signal('false');
  queryLimit = signal(10);

  columnsOptions = signal<Record<string, string[]>>({
    User: ['id', 'name', 'email', 'phone', 'isSuspended', 'createdAt'],
    TravelSession: ['id', 'userId', 'status', 'startedAt', 'endedAt', 'durationMinutes'],
    Alert: ['id', 'userId', 'sessionId', 'status', 'triggerType', 'createdAt'],
    Incident: ['id', 'severity', 'status', 'title', 'createdAt'],
    SupportTicket: ['id', 'subject', 'priority', 'status', 'createdAt'],
    AuditLog: ['id', 'adminUserId', 'action', 'target', 'createdAt']
  });

  // Query templates
  templates = signal([
    { name: 'All Suspended Citizens', table: 'User', filterField: 'isSuspended', filterOperator: 'equals', filterValue: 'true', columns: ['id', 'name', 'email', 'createdAt'] },
    { name: 'Critical P1 Incidents', table: 'Incident', filterField: 'severity', filterOperator: 'equals', filterValue: 'P1', columns: ['id', 'title', 'status', 'createdAt'] },
    { name: 'Open Support Tickets', table: 'SupportTicket', filterField: 'status', filterOperator: 'equals', filterValue: 'open', columns: ['id', 'subject', 'priority', 'status'] },
    { name: 'Active Alerts', table: 'Alert', filterField: 'status', filterOperator: 'equals', filterValue: 'active', columns: ['id', 'userId', 'sessionId', 'createdAt'] }
  ]);

  queryResults = signal<any[]>([]);
  resultColumns = signal<string[]>([]);
  executionTimeMs = signal(0);

  ngOnInit(): void {
    this.headerService.reset();
    // Load default template immediately
    this.applyTemplate(this.templates()[0]);
  }

  onTableChange(): void {
    const table = this.targetTable();
    const cols = this.columnsOptions()[table] || [];
    this.selectedColumns.set(cols.slice(0, 4));
    this.filterField.set(cols[0] || '');
    this.filterValue.set('');
  }

  applyTemplate(tpl: any): void {
    this.targetTable.set(tpl.table);
    this.selectedColumns.set(tpl.columns);
    this.filterField.set(tpl.filterField);
    this.filterOperator.set(tpl.filterOperator);
    this.filterValue.set(tpl.filterValue);
    this.runQuery();
  }

  runQuery(): void {
    this.isLoading.set(true);
    const start = performance.now();

    let rawVal: any = this.filterValue();
    if (rawVal === 'true') rawVal = true;
    else if (rawVal === 'false') rawVal = false;

    const payload = {
      entity: this.targetTable(),
      filters: this.filterField() ? [{
        field: this.filterField(),
        operator: this.filterOperator() as 'equals' | 'contains',
        value: rawVal
      }] : [],
      limit: Number(this.queryLimit())
    };

    this.adminService.executeExplorerQuery(payload).subscribe({
      next: (res) => {
        if (res.success) {
          this.queryResults.set(res.data || []);
          this.resultColumns.set(this.selectedColumns());
          this.executionTimeMs.set(Math.round(performance.now() - start));
        } else {
          this.messageService.add({ severity: 'error', summary: 'Query Failure', detail: res.error || 'Syntax exception' });
        }
        this.isLoading.set(false);
      },
      error: () => {
        this.messageService.add({ severity: 'error', summary: 'Query Failure', detail: 'Invalid filter mapping or SQL compilation error.' });
        this.isLoading.set(false);
      }
    });
  }

  toggleColumn(col: string): void {
    const current = this.selectedColumns();
    if (current.includes(col)) {
      if (current.length > 1) {
        this.selectedColumns.set(current.filter(c => c !== col));
      }
    } else {
      this.selectedColumns.set([...current, col]);
    }
  }

  exportCsv(): void {
    if (this.queryResults().length === 0) {
      this.messageService.add({ severity: 'warn', summary: 'Empty Result', detail: 'No query result set to export.' });
      return;
    }

    const headers = this.resultColumns().join(',');
    const rows = this.queryResults().map(row => 
      this.resultColumns().map(col => {
        const val = row[col];
        if (val === null || val === undefined) return '';
        const strVal = typeof val === 'object' ? JSON.stringify(val) : String(val);
        return `"${strVal.replace(/"/g, '""')}"`;
      }).join(',')
    );

    const csvContent = [headers, ...rows].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `saferoam_sigma_export_${this.targetTable()}_${Date.now()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    this.messageService.add({ severity: 'success', summary: 'Export Finished', detail: `${this.queryResults().length} rows written to CSV.` });
  }
}
