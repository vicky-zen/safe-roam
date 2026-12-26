import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { SidebarService } from './sidebar.service';

describe('SidebarService', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('defaults to expanded when localStorage is empty and persists toggle/setCollapsed', () => {
    TestBed.configureTestingModule({});
    const service = TestBed.inject(SidebarService);
    TestBed.flushEffects();
    expect(service.isCollapsed()).toBe(false);
    expect(localStorage.getItem('sr_sidebar_collapsed')).toBe('false');

    service.toggle();
    TestBed.flushEffects();
    expect(service.isCollapsed()).toBe(true);
    expect(localStorage.getItem('sr_sidebar_collapsed')).toBe('true');

    service.setCollapsed(false);
    TestBed.flushEffects();
    expect(service.isCollapsed()).toBe(false);
    expect(localStorage.getItem('sr_sidebar_collapsed')).toBe('false');
  });

  it('hydrates collapsed state from localStorage', () => {
    localStorage.setItem('sr_sidebar_collapsed', 'true');
    TestBed.configureTestingModule({});
    const service = TestBed.inject(SidebarService);
    expect(service.isCollapsed()).toBe(true);
  });
});
