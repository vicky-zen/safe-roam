import { useState } from 'react';
import { Check, CircleAlert } from 'lucide-react';
import { api } from '../../lib/api';
import { validateCheckinForm, type FieldErrors } from '../../lib/validation';
import { useResource } from '../../hooks/useResources';
import {
  BTN_PRIMARY,
  BTN_SECONDARY,
  FieldError,
  LABEL_CLASS,
  ResourceState,
  StatusTag,
  inputClass,
  message,
} from '../../lib/ui';
import { useOnlineStatus } from '../../components/pwa/usePWA';
import { PullToRefresh } from '../../components/ui/PullToRefresh';
import type { Checkin, Contact } from '../../types/app';
import illEmptyJourneys from '../../assets/ill-empty-journeys.svg';

function formatCheckinStatus(status: string): string {
  switch (status) {
    case 'confirmed':
      return 'Confirmed safe';
    case 'pending':
      return 'Pending';
    case 'reminded':
      return 'Reminder sent';
    case 'missed':
      return 'Missed';
    case 'cancelled':
      return 'Cancelled';
    default:
      return status.replace(/_/g, ' ');
  }
}

export function Checkins({ setNotice }: { setNotice: (value: string) => void }) {
  const { isOnline } = useOnlineStatus();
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
      <section className="space-y-3.5 lg:col-span-7" aria-label="Scheduled check-ins">
        <PullToRefresh onRefresh={() => checkins.reload()}>
        <div className="space-y-3.5">
        {checkins.loading ? (
          <ResourceState kind="loading" title="Loading check-ins" detail="Retrieving your safety schedule." />
        ) : checkins.error && !checkins.data.length ? (
          <ResourceState
            kind={isOnline ? 'error' : 'offline'}
            title={isOnline ? 'Check-ins unavailable' : 'You are offline'}
            detail={
              isOnline
                ? checkins.error
                : 'Cannot load scheduled check-ins while offline. Reconnect to view or update your schedule.'
            }
            onRetry={() => void checkins.reload()}
          />
        ) : checkins.data.length ? (
          checkins.data.map((item) => (
            <article key={item.id} className="space-y-3 rounded-2xl border border-sr-border-card bg-sr-surface p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <StatusTag
                  tone={
                    item.status === 'confirmed'
                      ? 'emerald'
                      : item.status === 'pending' || item.status === 'reminded'
                      ? 'amber'
                      : 'neutral'
                  }
                  label={formatCheckinStatus(item.status)}
                />
                <span className="font-mono text-xs text-sr-ink-secondary tabular">
                  Due {new Date(item.deadline).toLocaleString()}
                </span>
              </div>
              <h3 className="text-base font-bold text-sr-ink">
                {item.message || 'Scheduled safety check-in'}
              </h3>
              {(item.status === 'pending' || item.status === 'reminded') && (
                <div className="flex flex-wrap gap-2 pt-1">
                  <button type="button" className={BTN_PRIMARY} onClick={() => void act(item.id, 'confirm')}>
                    <Check className="h-4 w-4 shrink-0" aria-hidden="true" /> I’m safe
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
            illustrationSrc={illEmptyJourneys}
            title="No scheduled check-ins"
            detail="Set an expected arrival deadline and SafeRoam will remind you 15 minutes beforehand."
          />
        )}
        </div>
        </PullToRefresh>
      </section>

      <form
        className="h-fit space-y-4 rounded-2xl border border-sr-border-card bg-sr-surface p-5 sm:p-6 lg:col-span-5"
        onSubmit={create}
        noValidate
      >
        <div>
          <h2 className="text-base font-bold text-sr-ink">Schedule a check-in</h2>
          <p className="mt-0.5 text-xs text-sr-ink-muted">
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
            className={`space-y-1 rounded-xl border-[1.5px] p-3.5 ${
              fieldErrors.contacts
                ? 'border-sr-emergency-ring bg-sr-emergency-soft'
                : 'border-sr-border-control bg-sr-inset'
            }`}
          >
            <legend className="px-1 text-xs font-bold text-sr-ink">Notify if missed</legend>
            {contacts.data.length ? (
              contacts.data.map((contact) => (
                <label
                  key={contact.id}
                  className="flex min-h-[44px] cursor-pointer items-center gap-3 py-1 text-sm text-sr-ink"
                >
                  <input
                    type="checkbox"
                    checked={contactIds.includes(contact.id)}
                    onChange={(e) => {
                      setContactIds((cur) =>
                        e.target.checked ? [...cur, contact.id] : cur.filter((id) => id !== contact.id)
                      );
                      setFieldErrors((cur) => ({ ...cur, contacts: undefined }));
                    }}
                    className="h-5 w-5 shrink-0 accent-sr-brand"
                  />
                  <span>{contact.contactName}</span>
                </label>
              ))
            ) : (
              <p className="py-1 text-xs text-sr-ink-muted">Add a trusted contact first.</p>
            )}
          </fieldset>
          <FieldError message={fieldErrors.contacts} />
        </div>
        {actionError && (
          <div
            className="flex items-start gap-2.5 rounded-[10px] border-[1.5px] border-sr-emergency-ring bg-sr-emergency-soft px-3.5 py-2.5 text-xs font-bold text-sr-emergency-soft-ink"
            role="alert"
          >
            <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{actionError}</span>
          </div>
        )}
        <button type="submit" className={`${BTN_PRIMARY} w-full`} disabled={busy || contacts.data.length === 0}>
          {busy ? 'Scheduling…' : 'Schedule safety check-in'}
        </button>
      </form>
    </div>
  );
}

export default Checkins;
