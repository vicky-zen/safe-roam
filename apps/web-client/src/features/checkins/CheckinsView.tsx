import { useState } from 'react';
import { Check } from 'lucide-react';
import { api } from '../../lib/api';
import { validateCheckinForm, type FieldErrors } from '../../lib/validation';
import { useResource } from '../../hooks/useResources';
import { LABEL_CLASS, inputClass, FieldError, BTN_PRIMARY, BTN_SECONDARY, message, StatusTag, ResourceState } from '../../lib/ui';
import type { Contact, Checkin } from '../../types/app';

export function Checkins({ setNotice }: { setNotice: (value: string) => void }) {
  const checkins = useResource<Checkin[]>('/checkins?limit=50', []);
  const contacts = useResource<Contact[]>('/contacts', []);
  const initialDeadline = () => {
    const future = new Date(Date.now() + 60 * 60_000);
    future.setMinutes(future.getMinutes() - future.getTimezoneOffset());
    return future.toISOString().slice(0, 16);
  };
  const [deadline, setDeadline] = useState(initialDeadline);
  const [note, setNote] = useState('');
  const [contactIds, setContactIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<FieldErrors<'deadline' | 'note' | 'contacts'>>({});

  async function create(event: React.FormEvent) {
    event.preventDefault();
    setActionError('');
    const errs = validateCheckinForm({ deadline, note, contactIds });
    if (Object.keys(errs).length > 0) {
      setFieldErrors(errs);
      return;
    }
    setFieldErrors({});
    setBusy(true);
    try {
      await api('/checkins', {
        method: 'POST',
        body: JSON.stringify({
          deadline: new Date(deadline).toISOString(),
          message: note.trim() || null,
          contactIds,
        }),
      });
      setNote('');
      setDeadline(initialDeadline());
      setNotice('Safety check-in scheduled.');
      await checkins.reload();
    } catch (reason) {
      setActionError(message(reason));
    } finally {
      setBusy(false);
    }
  }

  async function act(id: string, action: 'confirm' | 'cancel') {
    setActionError('');
    try {
      await api(`/checkins/${id}/${action}`, { method: 'POST' });
      setNotice(action === 'confirm' ? 'Check-in confirmed safely.' : 'Check-in cancelled.');
      await checkins.reload();
    } catch (reason) {
      setActionError(message(reason));
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      <section className="space-y-3.5 lg:col-span-7">
        {checkins.loading ? (
          <ResourceState kind="loading" title="Loading check-ins" detail="Retrieving your safety schedule." />
        ) : checkins.error ? (
          <ResourceState
            kind="error"
            title="Check-ins unavailable"
            detail={checkins.error}
            onRetry={() => void checkins.reload()}
          />
        ) : checkins.data.length ? (
          checkins.data.map((item) => (
            <article key={item.id} className="space-y-3 rounded-2xl border border-[#E8E3DC] bg-white p-5 dark:border-[#252A36] dark:bg-[#14171F]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <StatusTag
                  tone={item.status === 'confirmed' ? 'emerald' : item.status === 'pending' ? 'amber' : 'neutral'}
                  label={item.status}
                />
                <span className="font-mono text-xs text-[#5C6270] dark:text-[#949BA8] tabular">
                  Due {new Date(item.deadline).toLocaleString()}
                </span>
              </div>
              <h3 className="text-base font-bold text-[#111318] dark:text-[#F5F3EF]">
                {item.message || 'Scheduled safety check-in'}
              </h3>
              {(item.status === 'pending' || item.status === 'reminded') && (
                <div className="flex flex-wrap gap-2 pt-1">
                  <button type="button" className={BTN_PRIMARY} onClick={() => void act(item.id, 'confirm')}>
                    <Check className="h-4 w-4" /> I’m safe
                  </button>
                  <button type="button" className={BTN_SECONDARY} onClick={() => void act(item.id, 'cancel')}>
                    Cancel
                  </button>
                </div>
              )}
            </article>
          ))
        ) : (
          <ResourceState
            kind="empty"
            title="No scheduled check-ins"
            detail="Set an expected arrival deadline and SafeRoam will remind you 15 minutes beforehand."
          />
        )}
      </section>

      <form
        className="h-fit space-y-4 rounded-3xl border border-[#E8E3DC] bg-white p-5 sm:p-6 dark:border-[#252A36] dark:bg-[#14171F] lg:col-span-5"
        onSubmit={create}
        noValidate
      >
        <div>
          <h2 className="text-base font-extrabold text-[#111318] dark:text-[#F5F3EF]">Schedule a check-in</h2>
          <p className="mt-0.5 text-xs text-[#5C6270] dark:text-[#949BA8]">
            If you miss the deadline, selected contacts are alerted.
          </p>
        </div>
        <label className={LABEL_CLASS}>
          Arrival deadline
          <input
            type="datetime-local"
            aria-invalid={Boolean(fieldErrors.deadline)}
            value={deadline}
            onChange={(e) => {
              setDeadline(e.target.value);
              setFieldErrors((cur) => ({ ...cur, deadline: undefined }));
            }}
            className={inputClass(fieldErrors.deadline, 'font-mono')}
          />
          <FieldError message={fieldErrors.deadline} />
        </label>
        <label className={LABEL_CLASS}>
          Context note
          <textarea
            rows={3}
            maxLength={500}
            aria-invalid={Boolean(fieldErrors.note)}
            value={note}
            onChange={(e) => {
              setNote(e.target.value);
              setFieldErrors((cur) => ({ ...cur, note: undefined }));
            }}
            placeholder="Where you expect to be or what contacts should know."
            className={inputClass(fieldErrors.note)}
          />
          <FieldError message={fieldErrors.note} />
        </label>
        <div>
          <fieldset
            className={`space-y-2 rounded-2xl border p-3.5 ${
              fieldErrors.contacts
                ? 'border-[#D92D4B] bg-[#FFF9FA] dark:border-[#F04462] dark:bg-[#23141A]'
                : 'border-[#EFECE7] bg-[#FAF9F7] dark:border-[#252A36] dark:bg-[#1C202B]'
            }`}
          >
            <legend className="px-1 text-xs font-semibold text-[#4C5260] dark:text-[#C6C1B8]">Notify if missed</legend>
            {contacts.data.length ? (
              contacts.data.map((contact) => (
                <label key={contact.id} className="flex cursor-pointer items-center gap-2.5 text-sm text-[#111318] dark:text-[#F5F3EF]">
                  <input
                    type="checkbox"
                    checked={contactIds.includes(contact.id)}
                    onChange={(e) => {
                      setContactIds((cur) =>
                        e.target.checked ? [...cur, contact.id] : cur.filter((id) => id !== contact.id)
                      );
                      setFieldErrors((cur) => ({ ...cur, contacts: undefined }));
                    }}
                    className="h-4 w-4 accent-[#111318] dark:accent-[#F04462]"
                  />
                  <span>{contact.contactName}</span>
                </label>
              ))
            ) : (
              <p className="text-xs text-[#5C6270] dark:text-[#949BA8]">Add a trusted contact first.</p>
            )}
          </fieldset>
          <FieldError message={fieldErrors.contacts} />
        </div>
        {actionError && (
          <div
            className="rounded-xl border border-[#FECDD3] bg-[#FFF1F2] px-3.5 py-2.5 text-xs font-medium text-[#9F1239] dark:border-[#F04462]/30 dark:bg-[#F04462]/15 dark:text-[#FDA4AF]"
            role="alert"
          >
            {actionError}
          </div>
        )}
        <button className={`${BTN_PRIMARY} w-full`} disabled={busy || contacts.data.length === 0}>
          {busy ? 'Scheduling…' : 'Schedule safety check-in'}
        </button>
      </form>
    </div>
  );
}

export default Checkins;
