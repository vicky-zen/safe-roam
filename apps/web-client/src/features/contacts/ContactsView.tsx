import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, BellRing, Pencil, Plus, Trash2 } from 'lucide-react';
import { api } from '../../lib/api';
import { cacheEmergencyContacts } from '../../lib/pingQueue';
import { validateContactForm, type FieldErrors } from '../../lib/validation';
import { useResource } from '../../hooks/useResources';
import {
  BTN_PRIMARY,
  BTN_SECONDARY,
  FieldError,
  LABEL_CLASS,
  ResourceState,
  inputClass,
  message,
} from '../../lib/ui';
import { useOnlineStatus } from '../../components/pwa/usePWA';
import { ActionSheet } from '../../components/ui/ActionSheet';
import { SwipeRow } from '../../components/ui/SwipeRow';
import { ContextMenu } from '../../components/ui/ContextMenu';
import { PullToRefresh } from '../../components/ui/PullToRefresh';
import type { Contact } from '../../types/app';
import illEmptyContacts from '../../assets/ill-empty-contacts.svg';

export function Contacts({ setNotice }: { setNotice: (value: string) => void }) {
  const { isOnline } = useOnlineStatus();
  const resource = useResource<Contact[]>('/contacts', []);
  useEffect(() => {
    if (resource.data.length > 0) {
      cacheEmergencyContacts(resource.data);
    }
  }, [resource.data]);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('+91');
  const [email, setEmail] = useState('');
  const [addErrors, setAddErrors] = useState<FieldErrors<'name' | 'phone' | 'email'>>({});
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editErrors, setEditErrors] = useState<FieldErrors<'name' | 'phone' | 'email'>>({});
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function add(event: React.FormEvent) {
    event.preventDefault();
    const errs = validateContactForm({ name, phone, email, requirePhone: true });
    if (Object.keys(errs).length > 0) {
      setAddErrors(errs);
      return;
    }
    setAddErrors({});
    setBusy(true);
    try {
      await api('/contacts', {
        method: 'POST',
        body: JSON.stringify({
          contactName: name.trim(),
          contactPhone: phone.trim() || null,
          contactEmail: email.trim() || null,
          priorityLevel: resource.data.length + 1,
          notifyVia: ['fcm', 'sms'],
        }),
      });
      setName('');
      setPhone('+91');
      setEmail('');
      setNotice('Trusted contact added to your circle.');
      await resource.reload();
    } catch (reason) {
      setNotice(message(reason));
    } finally {
      setBusy(false);
    }
  }

  function startEdit(contact: Contact) {
    setEditingId(contact.id);
    setEditName(contact.contactName);
    setEditPhone(contact.contactPhone ?? '');
    setEditEmail(contact.contactEmail ?? '');
    setEditErrors({});
    setConfirmDeleteId(null);
  }

  async function saveEdit(event: React.FormEvent, contactId: string) {
    event.preventDefault();
    const errs = validateContactForm({ name: editName, phone: editPhone, email: editEmail, requirePhone: false });
    if (Object.keys(errs).length > 0) {
      setEditErrors(errs);
      return;
    }
    setEditErrors({});
    setBusy(true);
    try {
      await api(`/contacts/${contactId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          contactName: editName.trim(),
          contactPhone: editPhone.trim() || null,
          contactEmail: editEmail.trim() || null,
        }),
      });
      setEditingId(null);
      setNotice('Contact details updated.');
      await resource.reload();
    } catch (reason) {
      setNotice(message(reason));
    } finally {
      setBusy(false);
    }
  }

  async function remove(contactId: string) {
    setBusy(true);
    try {
      await api(`/contacts/${contactId}`, { method: 'DELETE' });
      setConfirmDeleteId(null);
      setNotice('Contact removed from your circle.');
      await resource.reload();
    } catch (reason) {
      setNotice(message(reason));
    } finally {
      setBusy(false);
    }
  }

  async function move(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= resource.data.length) return;
    const reordered = [...resource.data];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(target, 0, moved!);
    setBusy(true);
    try {
      await api('/contacts/reorder', {
        method: 'PUT',
        body: JSON.stringify({ orderedContactIds: reordered.map((c) => c.id) }),
      });
      setNotice(`Moved ${moved?.contactName ?? 'contact'} to #${target + 1}${target === 0 ? ' (notified first)' : ''}.`);
      await resource.reload();
    } catch (reason) {
      setNotice(message(reason));
    } finally {
      setBusy(false);
    }
  }

  const contactToDelete = confirmDeleteId
    ? resource.data.find((c) => c.id === confirmDeleteId) ?? null
    : null;

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      <section className="space-y-3.5 lg:col-span-7" aria-label="Escalation priority list">
        <PullToRefresh onRefresh={() => resource.reload()}>
        <div className="space-y-3.5">
        {resource.loading ? (
          <ResourceState kind="loading" title="Loading trusted circle" detail="Retrieving your emergency contacts." />
        ) : resource.error && !resource.data.length ? (
          <ResourceState
            kind={isOnline ? 'error' : 'offline'}
            title={isOnline ? 'Contacts unavailable' : 'You are offline'}
            detail={
              isOnline
                ? resource.error
                : 'Cannot load your trusted circle while offline. Reconnect to view or edit contacts.'
            }
            onRetry={() => void resource.reload()}
          />
        ) : resource.data.length ? (
          <>
            <div className="flex items-start gap-2.5 rounded-xl border border-sr-border-card bg-sr-inset px-4 py-3 text-xs text-sr-ink-secondary">
              <BellRing className="mt-0.5 h-4 w-4 shrink-0 text-sr-brand-text" aria-hidden="true" />
              <p>
                <strong className="font-bold text-sr-ink">Escalation order:</strong> contact #1 is notified first, then each person below in order. Use the Up and Down buttons (or Tab + Enter) to reorder.
              </p>
            </div>
            <ol className="space-y-3.5">
              {resource.data.map((contact, idx) => {
                const isFirst = idx === 0;
                return (
                  <li
                    key={contact.id}
                    style={idx < 9 ? ({ '--sr-stagger-index': idx } as React.CSSProperties) : undefined}
                    className={`overflow-hidden rounded-2xl border bg-sr-surface ${
                      isFirst ? 'border-sr-brand' : 'border-sr-border-card'
                    } ${idx < 9 ? 'sr-stagger-item' : ''}`}
                  >
                    <SwipeRow
                      disabled={editingId === contact.id}
                      actions={[
                        {
                          label: 'Edit',
                          ariaLabel: `Edit ${contact.contactName}`,
                          onAction: () => startEdit(contact),
                        },
                        {
                          label: 'Remove',
                          ariaLabel: `Remove ${contact.contactName}`,
                          onAction: () => setConfirmDeleteId(contact.id),
                        },
                      ]}
                    >
                    <div className="p-5">
                    {editingId === contact.id ? (
                      <form className="space-y-3" onSubmit={(e) => void saveEdit(e, contact.id)} noValidate>
                        <label className={LABEL_CLASS}>
                          Name
                          <input
                            className={inputClass(editErrors.name)}
                            autoComplete="name"
                            aria-invalid={Boolean(editErrors.name)}
                            value={editName}
                            onChange={(e) => {
                              setEditName(e.target.value);
                              setEditErrors((cur) => ({ ...cur, name: undefined }));
                            }}
                          />
                          <FieldError message={editErrors.name} />
                        </label>
                        <div className="grid gap-3 sm:grid-cols-2">
                          <label className={LABEL_CLASS}>
                            Mobile number
                            <input
                              className={inputClass(editErrors.phone)}
                              type="tel"
                              inputMode="tel"
                              autoComplete="tel"
                              aria-invalid={Boolean(editErrors.phone)}
                              value={editPhone}
                              onChange={(e) => {
                                setEditPhone(e.target.value);
                                setEditErrors((cur) => ({ ...cur, phone: undefined }));
                              }}
                            />
                            <FieldError message={editErrors.phone} />
                          </label>
                          <label className={LABEL_CLASS}>
                            Email (optional)
                            <input
                              className={inputClass(editErrors.email)}
                              type="email"
                              inputMode="email"
                              autoComplete="email"
                              aria-invalid={Boolean(editErrors.email)}
                              value={editEmail}
                              onChange={(e) => {
                                setEditEmail(e.target.value);
                                setEditErrors((cur) => ({ ...cur, email: undefined }));
                              }}
                            />
                            <FieldError message={editErrors.email} />
                          </label>
                        </div>
                        <div className="flex flex-wrap gap-2 pt-1">
                          <button className={BTN_PRIMARY} type="submit" disabled={busy}>
                            Save changes
                          </button>
                          <button
                            className={BTN_SECONDARY}
                            type="button"
                            onClick={() => {
                              setEditingId(null);
                              setEditErrors({});
                            }}
                          >
                            Cancel
                          </button>
                        </div>
                      </form>
                    ) : (
                      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                        <div className="flex min-w-0 items-center gap-3.5">
                          <span
                            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl font-mono text-sm font-bold tabular ${
                              isFirst
                                ? 'bg-sr-brand text-sr-brand-ink'
                                : 'border border-sr-border-control bg-sr-inset text-sr-ink'
                            }`}
                            aria-hidden="true"
                          >
                            #{idx + 1}
                          </span>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="break-words text-base font-bold leading-snug text-sr-ink">
                                {contact.contactName}
                              </h3>
                              {isFirst ? (
                                <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-sr-brand-text bg-sr-brand-soft px-2.5 py-0.5 text-xs font-bold text-sr-brand-soft-ink">
                                  <BellRing className="h-3 w-3 shrink-0" aria-hidden="true" />
                                  <span>Notified first</span>
                                </span>
                              ) : (
                                <span className="shrink-0 text-xs font-semibold text-sr-ink-muted tabular">
                                  Priority #{idx + 1}
                                </span>
                              )}
                            </div>
                            <p className="mt-0.5 font-mono text-xs leading-snug text-sr-ink-secondary tabular [overflow-wrap:anywhere]">
                              {contact.contactPhone ?? contact.contactEmail ?? 'No phone or email'}
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            aria-label={`Move ${contact.contactName} up in priority`}
                            disabled={busy || idx === 0}
                            onClick={() => void move(idx, -1)}
                            className={`${BTN_SECONDARY} min-w-[44px] px-3`}
                          >
                            <ArrowUp className="h-4 w-4 shrink-0" aria-hidden="true" />
                            <span className="sr-only sm:not-sr-only">Up</span>
                          </button>
                          <button
                            type="button"
                            aria-label={`Move ${contact.contactName} down in priority`}
                            disabled={busy || idx === resource.data.length - 1}
                            onClick={() => void move(idx, 1)}
                            className={`${BTN_SECONDARY} min-w-[44px] px-3`}
                          >
                            <ArrowDown className="h-4 w-4 shrink-0" aria-hidden="true" />
                            <span className="sr-only sm:not-sr-only">Down</span>
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => startEdit(contact)}
                            className={BTN_SECONDARY}
                          >
                            <Pencil className="h-4 w-4 shrink-0" aria-hidden="true" /> Edit
                          </button>
                          <button
                            type="button"
                            aria-label={`Remove ${contact.contactName}`}
                            disabled={busy}
                            onClick={() => setConfirmDeleteId(contact.id)}
                            className={`${BTN_SECONDARY} min-w-[44px] px-3`}
                          >
                            <Trash2 className="h-4 w-4 shrink-0 text-sr-ink-secondary" aria-hidden="true" />
                          </button>
                          <ContextMenu
                            ariaLabel={`More actions for ${contact.contactName}`}
                            disabled={busy}
                            items={[
                              {
                                label: 'Move up',
                                icon: ArrowUp,
                                disabled: idx === 0,
                                onSelect: () => void move(idx, -1),
                              },
                              {
                                label: 'Move down',
                                icon: ArrowDown,
                                disabled: idx === resource.data.length - 1,
                                onSelect: () => void move(idx, 1),
                              },
                              {
                                label: 'Edit contact',
                                icon: Pencil,
                                onSelect: () => startEdit(contact),
                              },
                              {
                                label: 'Remove contact',
                                icon: Trash2,
                                onSelect: () => setConfirmDeleteId(contact.id),
                              },
                            ]}
                          />
                        </div>
                      </div>
                    )}
                    </div>
                    </SwipeRow>
                  </li>
                );
              })}
            </ol>
          </>
        ) : (
          <ResourceState
            kind="empty"
            illustrationSrc={illEmptyContacts}
            title="No trusted contacts yet"
            detail="Add family or close friends who can respond quickly in an emergency."
          />
        )}
        </div>
        </PullToRefresh>
      </section>

      <form
        className="h-fit space-y-4 rounded-2xl border border-sr-border-card bg-sr-surface p-5 sm:p-6 lg:col-span-5"
        onSubmit={add}
        noValidate
      >
        <div>
          <h2 className="text-base font-bold text-sr-ink">Add a trusted person</h2>
          <p className="mt-0.5 text-xs text-sr-ink-muted">
            New contacts join the end of your escalation order. Move anyone up to notify them first.
          </p>
        </div>
        <label className={LABEL_CLASS}>
          Full name
          <input
            className={inputClass(addErrors.name)}
            autoComplete="name"
            aria-invalid={Boolean(addErrors.name)}
            placeholder="e.g. Meera Rao"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setAddErrors((cur) => ({ ...cur, name: undefined }));
            }}
          />
          <FieldError message={addErrors.name} />
        </label>
        <label className={LABEL_CLASS}>
          Mobile number
          <input
            className={inputClass(addErrors.phone)}
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            aria-invalid={Boolean(addErrors.phone)}
            value={phone}
            onChange={(e) => {
              setPhone(e.target.value);
              setAddErrors((cur) => ({ ...cur, phone: undefined }));
            }}
          />
          <FieldError message={addErrors.phone} />
        </label>
        <label className={LABEL_CLASS}>
          Email (optional)
          <input
            className={inputClass(addErrors.email)}
            type="email"
            inputMode="email"
            autoComplete="email"
            aria-invalid={Boolean(addErrors.email)}
            placeholder="name@example.com"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              setAddErrors((cur) => ({ ...cur, email: undefined }));
            }}
          />
          <FieldError message={addErrors.email} />
        </label>
        <button type="submit" className={`${BTN_PRIMARY} w-full`} disabled={busy}>
          <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
          {busy ? 'Saving…' : 'Add to trusted circle'}
        </button>
      </form>

      <ActionSheet
        open={contactToDelete !== null}
        title={`Remove ${contactToDelete?.contactName ?? 'contact'}?`}
        message="They will no longer receive journey updates or emergency alerts from your trusted circle."
        confirmLabel="Remove contact"
        cancelLabel="Keep contact"
        busy={busy}
        onConfirm={() => {
          if (contactToDelete) void remove(contactToDelete.id);
        }}
        onCancel={() => setConfirmDeleteId(null)}
      />
    </div>
  );
}

export default Contacts;
