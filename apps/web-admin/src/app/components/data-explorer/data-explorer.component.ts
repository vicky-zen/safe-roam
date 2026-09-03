import { Component, OnInit, signal, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AdminService } from '../../services/admin.service';
import { HeaderService } from '../../services/header.service';
import { MessageService } from 'primeng/api';
import { TableModule } from 'primeng/table';
import { SafeIconComponent } from '../ui/safe-icon/safe-icon.component';

interface ExplorerTemplate {
  name: string;
  table: string;
  filterField: string;
  filterOperator: 'equals' | 'contains';
  filterValue: string | boolean;
  columns: string[];
}

interface ExplorerEntity {
  name: string;
  label: string;
  columns: string[];
}

@Component({
  selector: 'app-data-explorer',
  standalone: true,
  imports: [CommonModule, FormsModule, TableModule, SafeIconComponent],
  templateUrl: './data-explorer.component.html',
  styleUrl: './data-explorer.component.scss'
})
export class DataExplorerComponent implements OnInit {
  private adminService = inject(AdminService);
  private headerService = inject(HeaderService);
  private messageService = inject(MessageService);

  isLoading = signal(false);
  metadataLoading = signal(true);
  metadataError = signal('');
  
  // Query fields
  targetTable = signal('');
  selectedColumns = signal<string[]>([]);
  filterField = signal('');
  filterOperator = signal('equals');
  filterValue = signal('');
  queryLimit = signal(10);

  entities = signal<ExplorerEntity[]>([]);
  columnsOptions = signal<Record<string, string[]>>({});
  operators = signal<Array<{ value: string; label: string }>>([]);
  limits = signal<number[]>([]);
  templates = signal<ExplorerTemplate[]>([]);

  queryResults = signal<any[]>([]);
  resultColumns = signal<string[]>([]);
  executionTimeMs = signal(0);

  ngOnInit(): void {
    this.headerService.reset();
    this.loadMetadata();
  }

  loadMetadata(): void {
    this.metadataLoading.set(true);
    this.metadataError.set('');
    this.adminService.getExplorerMetadata().subscribe({
      next: (response) => {
        const data = response.data;
        const entities = data?.entities ?? [];
        this.entities.set(entities);
        this.columnsOptions.set(Object.fromEntries(entities.map((entity: ExplorerEntity) => [entity.name, entity.columns])));
        this.operators.set(data?.operators ?? []);
        this.limits.set(data?.limits ?? []);
        this.templates.set(data?.templates ?? []);
        this.metadataLoading.set(false);

        const firstTemplate = this.templates()[0];
        if (firstTemplate) {
          this.applyTemplate(firstTemplate);
        } else if (entities[0]) {
          this.targetTable.set(entities[0].name);
          this.onTableChange();
        }
      },
      error: () => {
        this.metadataLoading.set(false);
        this.metadataError.set('The explorer schema could not be loaded from the API.');
      }
    });
  }

  onTableChange(): void {
    const table = this.targetTable();
    const cols = this.columnsOptions()[table] || [];
    this.selectedColumns.set(cols.slice(0, 4));
    this.filterField.set(cols[0] || '');
    this.filterValue.set('');
  }

  applyTemplate(tpl: ExplorerTemplate): void {
    this.targetTable.set(tpl.table);
    this.selectedColumns.set(tpl.columns);
    this.filterField.set(tpl.filterField);
    this.filterOperator.set(tpl.filterOperator);
    this.filterValue.set(String(tpl.filterValue));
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
      columns: this.selectedColumns(),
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
