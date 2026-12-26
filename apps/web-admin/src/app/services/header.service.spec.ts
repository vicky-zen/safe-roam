import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { HeaderService } from './header.service';

describe('HeaderService', () => {
  it('initializes with default values and resets cleanly', () => {
    TestBed.configureTestingModule({});
    const service = TestBed.inject(HeaderService);

    expect(service.title()).toBe('');
    expect(service.showProfile()).toBe(true);
    expect(service.showBreadcrumb()).toBe(true);
    expect(service.actions()).toEqual([]);

    service.title.set('Incidents');
    service.description.set('Manage incidents');
    service.badgeText.set('P1');
    service.badgeClass.set('badge-danger');
    service.showProfile.set(false);
    service.showBreadcrumb.set(false);
    service.actions.set([{ label: 'New', action: () => undefined }]);

    service.reset();

    expect(service.title()).toBe('');
    expect(service.description()).toBe('');
    expect(service.badgeText()).toBe('');
    expect(service.badgeClass()).toBe('');
    expect(service.showProfile()).toBe(true);
    expect(service.showBreadcrumb()).toBe(true);
    expect(service.actions()).toEqual([]);
  });
});
