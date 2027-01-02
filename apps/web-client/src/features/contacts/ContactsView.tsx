import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, BellRing, Pencil, Plus, Trash2 } from 'lucide-react';
import { api } from '../../lib/api';
import { cacheEmergencyContacts } from '../../lib/pingQueue';
import { validateContactForm, type FieldErrors } from '../../lib/validation';
import { useResource } from '../../hooks/useResources';
import { BTN_SECONDARY, ResourceState, message } from '../../lib/ui';
import { useOnlineStatus } from '../../components/pwa/usePWA';
import { ActionSheet } from '../../components/ui/ActionSheet';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { ContextMenu } from '../../components/ui/ContextMenu';
import { InputField } from '../../components/ui/FormField';
import { PullToRefresh } from '../../components/ui/PullToRefresh';
import { SectionHeader } from '../../components/ui/SectionHeader';
import { SwipeRow } from '../../components/ui/SwipeRow';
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
      <section className="space-y-4 lg:col-span-7" aria-label="Escalation priority list">
        <SectionHeader
          title="Escalation order"
          description="Contact #1 is notified first, then each person below in order."
        />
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
                <Card variant="inset" padding="sm" className="flex items-start gap-2.5 text-xs text-sr-ink-secondary">
                  <BellRing className="mt-0.5 h-4 w-4 shrink-0 text-sr-brand-text" aria-hidden="true" />
                  <p className="[overflow-wrap:anywhere]">
                    Use <strong className="font-bold text-sr-ink">Up</strong> and <strong className="font-bold text-sr-ink">Down</strong> to reorder priority, or open the menu to edit or remove a contact.
                  </p>
                </Card>

                <ol className="space-y-3">
                  {resource.data.map((contact, idx) => {
                    const isFirst = idx === 0;
                    const isEditing = editingId === contact.id;
                    return (
                      <li
                        key={contact.id}
                        style={idx < 9 ? ({ '--sr-stagger-index': idx } as React.CSSProperties) : undefined}
                        className={`overflow-hidden rounded-[14px] border bg-sr-surface ${
                          isFirst ? 'border-sr-brand' : 'border-sr-border-card'
                        } ${idx < 9 ? 'sr-stagger-item' : ''}`}
                      >
                        <SwipeRow
                          disabled={isEditing}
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
                          <div className="p-4 sm:p-5">
                            {isEditing ? (
                              <form className="space-y-3.5" onSubmit={(e) => void saveEdit(e, contact.id)} noValidate>
                                <InputField
                                  label="Full name"
                                  autoComplete="name"
                                  error={editErrors.name}
                                  value={editName}
                                  onChange={(e) => {
                                    setEditName(e.target.value);
                                    setEditErrors((cur) => ({ ...cur, name: undefined }));
                                  }}
                                />
                                <div className="grid gap-3 sm:grid-cols-2">
                                  <InputField
                                    label="Mobile number"
                                    type="tel"
                                    inputMode="tel"
                                    autoComplete="tel"
                                    error={editErrors.phone}
                                    value={editPhone}
                                    onChange={(e) => {
                                      setEditPhone(e.target.value);
                                      setEditErrors((cur) => ({ ...cur, phone: undefined }));
                                    }}
                                  />
                                  <InputField
                                    label="Email (optional)"
                                    type="email"
                                    inputMode="email"
                                    autoComplete="email"
                                    error={editErrors.email}
                                    value={editEmail}
                                    onChange={(e) => {
                                      setEditEmail(e.target.value);
                                      setEditErrors((cur) => ({ ...cur, email: undefined }));
                                    }}
                                  />
                                </div>
                                <div className="flex flex-wrap gap-2 pt-1">
                                  <Button type="submit" variant="primary" loading={busy}>
                                    Save changes
                                  </Button>
                                  <Button
                                    type="button"
                                    variant="secondary"
                                    disabled={busy}
                                    onClick={() => {
                                      setEditingId(null);
                                      setEditErrors({});
                                    }}
                                  >
                                    Cancel
                                  </Button>
                                </div>
                              </form>
                            ) : (
                              <div className="flex flex-col gap-3.5 sm:flex-row sm:items-center sm:justify-between">
                                <div className="flex min-w-0 items-center gap-3.5">
                                  <span
                                    className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] font-mono text-sm font-bold tabular ${
                                      isFirst
                                        ? 'bg-sr-brand text-sr-brand-ink'
                                        : 'border border-sr-border-subtle bg-sr-inset text-sr-ink'
                                    }`}
                                    aria-hidden="true"
                                  >
                                    #{idx + 1}
                                  </span>
                                  <div className="min-w-0 space-y-0.5">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <h3 className="text-base font-bold leading-snug text-sr-ink [overflow-wrap:anywhere]">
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
                                    {contact.contactPhone && (
                                      <p className="font-mono text-xs leading-snug text-sr-ink-secondary tabular [overflow-wrap:anywhere]">
                                        {contact.contactPhone}
                                      </p>
                                    )}
                                    {contact.contactEmail && (
                                      <p className="text-xs leading-snug text-sr-ink-muted [overflow-wrap:anywhere]">
                                        {contact.contactEmail}
                                      </p>
                                    )}
                                    {!contact.contactPhone && !contact.contactEmail && (
                                      <p className="text-xs leading-snug text-sr-ink-muted">No phone or email</p>
                                    )}
                                  </div>
                                </div>

                                <div className="flex flex-wrap items-center gap-2">
                                  <button
                                    type="button"
                                    aria-label={`Move ${contact.contactName} up in priority`}
                                    disabled={busy || idx === 0}
                                    onClick={() => void move(idx, -1)}
                                    className={`${BTN_SECONDARY} min-h-[44px] min-w-[44px] px-3`}
                                  >
                                    <ArrowUp className="h-4 w-4 shrink-0" aria-hidden="true" />
                                    <span className="sr-only sm:not-sr-only">Up</span>
                                  </button>
                                  <button
                                    type="button"
                                    aria-label={`Move ${contact.contactName} down in priority`}
                                    disabled={busy || idx === resource.data.length - 1}
                                    onClick={() => void move(idx, 1)}
                                    className={`${BTN_SECONDARY} min-h-[44px] min-w-[44px] px-3`}
                                  >
                                    <ArrowDown className="h-4 w-4 shrink-0" aria-hidden="true" />
                                    <span className="sr-only sm:not-sr-only">Down</span>
                                  </button>
                                  <ContextMenu
                                    ariaLabel={`Actions for ${contact.contactName}`}
                                    disabled={busy}
                                    items={[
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

      <div className="lg:col-span-5">
        <Card padding="lg" className="h-fit">
          <form className="space-y-4" onSubmit={add} noValidate>
            <SectionHeader
              as="h2"
              title="Add a trusted person"
              description="New contacts join the end of your escalation order. Move anyone up to notify them first."
            />
            <InputField
              label="Full name"
              autoComplete="name"
              placeholder="e.g. Meera Rao"
              error={addErrors.name}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setAddErrors((cur) => ({ ...cur, name: undefined }));
              }}
            />
            <InputField
              label="Mobile number"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              error={addErrors.phone}
              value={phone}
              onChange={(e) => {
                setPhone(e.target.value);
                setAddErrors((cur) => ({ ...cur, phone: undefined }));
              }}
            />
            <InputField
              label="Email (optional)"
              type="email"
              inputMode="email"
              autoComplete="email"
              placeholder="name@example.com"
              error={addErrors.email}
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                setAddErrors((cur) => ({ ...cur, email: undefined }));
              }}
            />
            <Button
              type="submit"
              variant="primary"
              size="lg"
              fullWidth
              loading={busy}
              icon={<Plus className="h-4 w-4" />}
            >
              {busy ? 'Saving…' : 'Add to trusted circle'}
            </Button>
          </form>
        </Card>
      </div>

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
