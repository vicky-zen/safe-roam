import { useEffect, useState } from 'react';
import { Check, CircleAlert, Clock } from 'lucide-react';
import { api } from '../../lib/api';
import { validateCheckinForm, type FieldErrors } from '../../lib/validation';
import { useResource } from '../../hooks/useResources';
import {
  FieldError,
  ResourceState,
  StatusTag,
  message,
} from '../../lib/ui';
import { useOnlineStatus } from '../../components/pwa/usePWA';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { InputField, TextareaField } from '../../components/ui/FormField';
import { PullToRefresh } from '../../components/ui/PullToRefresh';
import { SectionHeader } from '../../components/ui/SectionHeader';
import type { Checkin, Contact } from '../../types/app';
import illEmptyJourneys from '../../assets/ill-empty-journeys.svg';

const TIME_PRESETS = [
  { minutes: 15, label: '+15 min' },
  { minutes: 30, label: '+30 min' },
  { minutes: 60, label: '+1 hour' },
  { minutes: 120, label: '+2 hours' },
] as const;

function formatLocalDatetimeInput(targetMs: number): string {
  const future = new Date(targetMs);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${future.getFullYear()}-${pad(future.getMonth() + 1)}-${pad(future.getDate())}T${pad(future.getHours())}:${pad(future.getMinutes())}`;
}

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

function formatRemainingTime(deadlineIso: string, nowMs: number): { label: string; isPastDue: boolean } {
  const targetMs = Date.parse(deadlineIso);
  if (!Number.isFinite(targetMs)) return { label: 'Deadline set', isPastDue: false };
  const diffMin = Math.round((targetMs - nowMs) / 60_000);
  if (diffMin < 0) {
    const overdue = Math.abs(diffMin);
    if (overdue < 60) return { label: `Past due by ${overdue} min`, isPastDue: true };
    const hrs = Math.floor(overdue / 60);
    const mins = overdue % 60;
    return {
      label: mins > 0 ? `Past due by ${hrs} hr ${mins} min` : `Past due by ${hrs} hr`,
      isPastDue: true,
    };
  }
  if (diffMin === 0) return { label: 'Due now', isPastDue: false };
  if (diffMin < 60) return { label: `Due in ${diffMin} min`, isPastDue: false };
  const hrs = Math.floor(diffMin / 60);
  const mins = diffMin % 60;
  return {
    label: mins > 0 ? `Due in ${hrs} hr ${mins} min` : `Due in ${hrs} hr`,
    isPastDue: false,
  };
}

export function Checkins({ setNotice }: { setNotice: (value: string) => void }) {
  const { isOnline } = useOnlineStatus();
  const checkins = useResource<Checkin[]>('/checkins?limit=50', []);
  const contacts = useResource<Contact[]>('/contacts', []);
  const [deadline, setDeadline] = useState(() => formatLocalDatetimeInput(Date.now() + 60 * 60_000));
  const [selectedPreset, setSelectedPreset] = useState<number | null>(60);
  const [note, setNote] = useState('');
  const [contactIds, setContactIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<FieldErrors<'deadline' | 'note' | 'contacts'>>({});
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  function applyPreset(minutes: number) {
    setSelectedPreset(minutes);
    setDeadline(formatLocalDatetimeInput(Date.now() + minutes * 60_000));
    setFieldErrors((cur) => ({ ...cur, deadline: undefined }));
  }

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
      setSelectedPreset(60);
      setDeadline(formatLocalDatetimeInput(Date.now() + 60 * 60_000));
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
    setBusyId(id);
    try {
      await api(`/checkins/${id}/${action}`, { method: 'POST' });
      setNotice(action === 'confirm' ? 'Check-in confirmed safely.' : 'Check-in cancelled.');
      await checkins.reload();
    } catch (reason) {
      setActionError(message(reason));
    } finally {
      setBusyId(null);
    }
  }

  const activeCheckins = checkins.data
    .filter((item) => item.status === 'pending' || item.status === 'reminded')
    .sort((a, b) => Date.parse(a.deadline) - Date.parse(b.deadline));
  const pastCheckins = checkins.data.filter(
    (item) => item.status !== 'pending' && item.status !== 'reminded'
  );

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      <section className="min-w-0 space-y-5 lg:col-span-7" aria-label="Scheduled check-ins">
        <PullToRefresh onRefresh={() => checkins.reload()}>
          <div className="space-y-5">
            {checkins.loading ? (
              <ResourceState
                kind="loading"
                title="Loading check-ins"
                detail="Retrieving your safety schedule."
              />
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
              <>
                {activeCheckins.length > 0 && (
                  <div className="space-y-3">
                    <SectionHeader
                      eyebrow="Upcoming"
                      title="Needs confirmation"
                      description="Tap I’m safe before the deadline to prevent escalating to your trusted circle."
                    />
                    {activeCheckins.map((item) => {
                      const remaining = formatRemainingTime(item.deadline, nowMs);
                      return (
                        <Card
                          key={item.id}
                          as="article"
                          padding="md"
                          className={`space-y-3.5 ${
                            remaining.isPastDue || item.status === 'reminded'
                              ? 'border-[1.5px] border-sr-warning'
                              : 'border border-sr-border-card'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <StatusTag
                              tone="amber"
                              label={formatCheckinStatus(item.status)}
                            />
                            <span
                              className={`inline-flex items-center gap-1.5 text-xs font-bold tabular ${
                                remaining.isPastDue
                                  ? 'text-sr-warning-soft-ink'
                                  : 'text-sr-ink'
                              }`}
                            >
                              <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                              <span>{remaining.label}</span>
                            </span>
                          </div>

                          <div className="space-y-1">
                            <h3 className="text-base font-bold text-sr-ink [overflow-wrap:anywhere]">
                              {item.message || 'Scheduled safety check-in'}
                            </h3>
                            <p className="font-mono text-xs text-sr-ink-muted tabular [overflow-wrap:anywhere]">
                              Due {new Date(item.deadline).toLocaleString()}
                            </p>
                          </div>

                          <div className="flex flex-wrap gap-2.5 pt-1">
                            <Button
                              variant="primary"
                              disabled={busyId === item.id}
                              icon={<Check className="h-4 w-4" aria-hidden="true" />}
                              onClick={() => void act(item.id, 'confirm')}
                            >
                              I’m safe
                            </Button>
                            <Button
                              variant="secondary"
                              disabled={busyId === item.id}
                              onClick={() => void act(item.id, 'cancel')}
                            >
                              Cancel
                            </Button>
                          </div>
                        </Card>
                      );
                    })}
                  </div>
                )}

                {pastCheckins.length > 0 && (
                  <div className="space-y-3">
                    <SectionHeader
                      eyebrow="Archive"
                      title="Previous check-ins"
                    />
                    {pastCheckins.map((item) => (
                      <Card key={item.id} as="article" padding="md" className="space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <StatusTag
                            tone={item.status === 'confirmed' ? 'emerald' : 'neutral'}
                            label={formatCheckinStatus(item.status)}
                          />
                          <span className="font-mono text-xs text-sr-ink-muted tabular [overflow-wrap:anywhere]">
                            Due {new Date(item.deadline).toLocaleString()}
                          </span>
                        </div>
                        <h3 className="text-base font-bold text-sr-ink [overflow-wrap:anywhere]">
                          {item.message || 'Scheduled safety check-in'}
                        </h3>
                      </Card>
                    ))}
                  </div>
                )}
              </>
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

      <aside className="min-w-0 lg:col-span-5">
        <Card as="div" padding="lg" className="h-fit min-w-0 max-w-full">
          <form className="min-w-0 space-y-4" onSubmit={create} noValidate>
          <SectionHeader
            as="h2"
            title="Schedule a check-in"
            description="If you miss the deadline, selected contacts are alerted."
          />

          <div className="space-y-2">
            <span className="block text-xs font-bold text-sr-ink-muted">
              Quick time presets
            </span>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-2">
              {TIME_PRESETS.map((preset) => {
                const active = selectedPreset === preset.minutes;
                return (
                  <button
                    key={preset.minutes}
                    type="button"
                    aria-pressed={active}
                    onClick={() => applyPreset(preset.minutes)}
                    className={`sr-press min-h-[44px] rounded-[10px] border-[1.5px] px-3 py-2 text-sm font-bold transition-colors ${
                      active
                        ? 'border-sr-brand-text bg-sr-brand-soft text-sr-brand-soft-ink'
                        : 'border-sr-border-control bg-sr-surface text-sr-ink-secondary hover:bg-sr-inset'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>

          <InputField
            label="Arrival deadline"
            type="datetime-local"
            value={deadline}
            error={fieldErrors.deadline}
            onChange={(e) => {
              setSelectedPreset(null);
              setDeadline(e.target.value);
              setFieldErrors((cur) => ({ ...cur, deadline: undefined }));
            }}
            wrapperClassName="min-w-0 max-w-full"
            className="min-w-0 max-w-full font-mono"
          />

          <TextareaField
            label="Context note"
            rows={3}
            maxLength={500}
            value={note}
            error={fieldErrors.note}
            onChange={(e) => {
              setNote(e.target.value);
              setFieldErrors((cur) => ({ ...cur, note: undefined }));
            }}
            placeholder="Where you expect to be or what contacts should know."
          />

          <div>
            <fieldset
              className={`space-y-1 rounded-[12px] border-[1.5px] p-3.5 ${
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
                          e.target.checked
                            ? [...cur, contact.id]
                            : cur.filter((id) => id !== contact.id)
                        );
                        setFieldErrors((cur) => ({ ...cur, contacts: undefined }));
                      }}
                      className="h-5 w-5 shrink-0 accent-sr-brand"
                    />
                    <span className="min-w-0 [overflow-wrap:anywhere]">{contact.contactName}</span>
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
              <span className="min-w-0 [overflow-wrap:anywhere]">{actionError}</span>
            </div>
          )}

          <Button
            type="submit"
            variant="primary"
            size="lg"
            fullWidth
            loading={busy}
            disabled={busy || contacts.data.length === 0}
          >
            {busy ? 'Scheduling…' : 'Schedule safety check-in'}
          </Button>
        </form>
        </Card>
      </aside>
    </div>
  );
}

export default Checkins;
