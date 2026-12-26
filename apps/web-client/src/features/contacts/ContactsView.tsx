import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from 'lucide-react';
import { api } from '../../lib/api';
import { cacheEmergencyContacts } from '../../lib/pingQueue';
import { validateContactForm, type FieldErrors } from '../../lib/validation';
import { useResource } from '../../hooks/useResources';
import { LABEL_CLASS, inputClass, FieldError, BTN_PRIMARY, BTN_BRAND, BTN_SECONDARY, message, ResourceState } from '../../lib/ui';
import type { Contact } from '../../types/app';

export function Contacts({ setNotice }: { setNotice: (value: string) => void }) {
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
      setNotice('Escalation priority order saved.');
      await resource.reload();
    } catch (reason) {
      setNotice(message(reason));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      <section className="space-y-3.5 lg:col-span-7">
        {resource.loading ? (
          <ResourceState kind="loading" title="Loading trusted circle" detail="Retrieving your emergency contacts." />
        ) : resource.error ? (
          <ResourceState
            kind="error"
            title="Contacts unavailable"
            detail={resource.error}
            onRetry={() => void resource.reload()}
          />
        ) : resource.data.length ? (
          resource.data.map((contact, idx) => (
            <article key={contact.id} className="rounded-2xl border border-[#E8E3DC] bg-white p-5 dark:border-[#252A36] dark:bg-[#14171F]">
              {editingId === contact.id ? (
                <form className="space-y-3" onSubmit={(e) => void saveEdit(e, contact.id)} noValidate>
                  <label className={LABEL_CLASS}>
                    Name
                    <input
                      className={inputClass(editErrors.name)}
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
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#111318] text-sm font-bold text-white dark:bg-[#F5F3EF] dark:text-[#111318]">
                      {contact.contactName[0]?.toUpperCase()}
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <h3 className="truncate text-sm font-bold text-[#111318] dark:text-[#F5F3EF]">{contact.contactName}</h3>
                        <span className="shrink-0 font-mono text-[11px] font-semibold text-[#D92D4B] dark:text-[#F04462] tabular">
                          P{contact.priorityLevel}
                        </span>
                      </div>
                      <p className="mt-0.5 truncate font-mono text-xs text-[#5C6270] dark:text-[#949BA8] tabular">
                        {contact.contactPhone ?? contact.contactEmail ?? 'No route'}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      aria-label="Move priority up"
                      disabled={busy || idx === 0}
                      onClick={() => void move(idx, -1)}
                      className={BTN_SECONDARY}
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label="Move priority down"
                      disabled={busy || idx === resource.data.length - 1}
                      onClick={() => void move(idx, 1)}
                      className={BTN_SECONDARY}
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                    <button type="button" disabled={busy} onClick={() => startEdit(contact)} className={BTN_SECONDARY}>
                      <Pencil className="h-3.5 w-3.5" /> Edit
                    </button>
                    {confirmDeleteId === contact.id ? (
                      <>
                        <button type="button" disabled={busy} onClick={() => void remove(contact.id)} className={BTN_BRAND}>
                          Confirm
                        </button>
                        <button type="button" onClick={() => setConfirmDeleteId(null)} className={BTN_SECONDARY}>
                          Keep
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        aria-label="Remove contact"
                        disabled={busy}
                        onClick={() => setConfirmDeleteId(contact.id)}
                        className={BTN_SECONDARY}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-[#D92D4B] dark:text-[#F04462]" />
                      </button>
                    )}
                  </div>
                </div>
              )}
            </article>
          ))
        ) : (
          <ResourceState
            kind="empty"
            title="No trusted contacts yet"
            detail="Add family or close friends who can respond quickly in an emergency."
          />
        )}
      </section>

      <form
        className="h-fit space-y-4 rounded-3xl border border-[#E8E3DC] bg-white p-5 sm:p-6 dark:border-[#252A36] dark:bg-[#14171F] lg:col-span-5"
        onSubmit={add}
        noValidate
      >
        <div>
          <h2 className="text-base font-extrabold text-[#111318] dark:text-[#F5F3EF]">Add a trusted person</h2>
          <p className="mt-0.5 text-xs text-[#5C6270] dark:text-[#949BA8]">
            Contacts are notified in order of escalation priority.
          </p>
        </div>
        <label className={LABEL_CLASS}>
          Full name
          <input
            className={inputClass(addErrors.name)}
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
        <button className={`${BTN_PRIMARY} w-full`} disabled={busy}>
          <Plus className="h-4 w-4" /> {busy ? 'Saving…' : 'Add to trusted circle'}
        </button>
      </form>
    </div>
  );
}

export default Contacts;
