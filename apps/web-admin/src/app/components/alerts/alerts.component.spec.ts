import { TestBed } from '@angular/core/testing';
import { MessageService } from 'primeng/api';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AlertsComponent } from './alerts.component';
import { AdminService, Alert } from '../../services/admin.service';
import { HeaderService } from '../../services/header.service';

const activeAlert: Alert = {
  id: 'alert-1',
  userId: 'user-1',
  sessionId: 'sess-1',
  alertType: 'manual_sos',
  triggerType: 'manual_sos',
  status: 'active',
  createdAt: '2026-12-26T10:00:00.000Z',
  lastLat: '12.9716',
  lastLng: '77.5946',
  resolvedAt: null,
  resolutionNote: null,
  user: { id: 'user-1', name: 'Test User', email: 'test@example.com', isSuspended: false },
};

function makeKeyEvent(key: string, target?: HTMLElement, extra: KeyboardEventInit = {}): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...extra });
  if (target) {
    Object.defineProperty(event, 'target', { value: target, enumerable: true });
  }
  return event;
}

describe('AlertsComponent keyboard shortcut scoping', () => {
  let component: AlertsComponent;
  let adminServiceStub: { hasPermission: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    adminServiceStub = {
      hasPermission: vi.fn().mockReturnValue(true),
    };

    TestBed.configureTestingModule({
      providers: [
        { provide: AdminService, useValue: adminServiceStub },
        { provide: MessageService, useValue: { add: vi.fn() } },
        HeaderService,
      ],
    });

    component = TestBed.runInInjectionContext(() => new AlertsComponent(adminServiceStub as unknown as AdminService, TestBed.inject(MessageService)));
    component.selectedAlert.set(activeAlert);
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('ignores "r" while typing in an input, textarea, select, or contenteditable element', () => {
    const input = document.createElement('input');
    const textarea = document.createElement('textarea');
    const select = document.createElement('select');
    const editable = document.createElement('div');
    editable.setAttribute('contenteditable', 'true');
    Object.defineProperty(editable, 'isContentEditable', { value: true });
    document.body.append(input, textarea, select, editable);

    for (const el of [input, textarea, select, editable]) {
      el.focus();
      component.handleKeydown(makeKeyEvent('r', el));
      expect(component.isResolveDialogOpen()).toBe(false);
    }
  });

  it('ignores "r" when the resolve dialog or another modal dialog is open', () => {
    component.isResolveDialogOpen.set(true);
    const spy = vi.spyOn(component, 'resolveAlert');
    component.handleKeydown(makeKeyEvent('r', document.body));
    expect(spy).not.toHaveBeenCalled();

    component.isResolveDialogOpen.set(false);
    const modal = document.createElement('div');
    modal.setAttribute('role', 'dialog');
    const innerBtn = document.createElement('button');
    modal.appendChild(innerBtn);
    document.body.appendChild(modal);

    component.handleKeydown(makeKeyEvent('r', innerBtn));
    expect(spy).not.toHaveBeenCalled();

    component.handleKeydown(makeKeyEvent('r', document.body));
    expect(spy).not.toHaveBeenCalled();
  });

  it('ignores modifier combinations like Ctrl+R or Cmd+R', () => {
    component.handleKeydown(makeKeyEvent('r', document.body, { ctrlKey: true }));
    component.handleKeydown(makeKeyEvent('r', document.body, { metaKey: true }));
    component.handleKeydown(makeKeyEvent('r', document.body, { altKey: true }));
    expect(component.isResolveDialogOpen()).toBe(false);
  });

  it('opens the resolve dialog when "r" is pressed outside inputs and dialogs on an active alert', () => {
    component.handleKeydown(makeKeyEvent('r', document.body));
    expect(component.isResolveDialogOpen()).toBe(true);
    expect(component.alertToResolveId()).toBe('alert-1');
  });

  it('does not open the resolve dialog for already resolved alerts or read-only operators', () => {
    component.selectedAlert.set({ ...activeAlert, status: 'resolved' });
    component.handleKeydown(makeKeyEvent('r', document.body));
    expect(component.isResolveDialogOpen()).toBe(false);

    component.selectedAlert.set(activeAlert);
    adminServiceStub.hasPermission.mockReturnValue(false);
    component.handleKeydown(makeKeyEvent('r', document.body));
    expect(component.isResolveDialogOpen()).toBe(false);
  });
});
