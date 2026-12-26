import { useState } from 'react';
import { ExternalLink, ThumbsUp } from 'lucide-react';
import { api } from '../../lib/api';
import { validateZoneForm, type FieldErrors } from '../../lib/validation';
import { useCursorList } from '../../hooks/useResources';
import {
  LABEL_CLASS,
  inputClass,
  FieldError,
  BTN_PRIMARY,
  BTN_SECONDARY,
  message,
  StatusTag,
  ResourceState,
} from '../../lib/ui';
import { useOnlineStatus } from '../../components/pwa/usePWA';
import { PullToRefresh } from '../../components/ui/PullToRefresh';
import { ActionSheet } from '../../components/ui/ActionSheet';
import { PermissionRecovery } from '../../components/ui/PermissionRecovery';
import {
  formatLocationError,
  getLocationWithRetry,
  hasFiniteCoords,
  type LocationFailureReason,
} from '../../lib/location';
import type { Zone, ClientConfig } from '../../types/app';
import illEmptyJourneys from '../../assets/ill-empty-journeys.svg';

export function UnsafeZones({ config, setNotice }: { config: ClientConfig; setNotice: (value: string) => void }) {
  const { isOnline } = useOnlineStatus();
  const zones = useCursorList<Zone>('/zones', 50);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState(config.zoneCategories[0]?.value ?? 'poor_lighting');
  const [fieldErrors, setFieldErrors] = useState<FieldErrors<'title' | 'description' | 'category'>>({});
  const [busy, setBusy] = useState(false);
  const [geoPromptOpen, setGeoPromptOpen] = useState(false);
  const [locationFailure, setLocationFailure] = useState<LocationFailureReason | null>(null);

  async function submitAt(lat: number, lng: number) {
    try {
      await api('/zones', {
        method: 'POST',
        body: JSON.stringify({
          lat,
          lng,
          radiusMeters: 100,
          title: title.trim() || null,
          description: description.trim() || null,
          category,
          isAnonymous: true,
          incidentTime: new Date().toISOString(),
        }),
      });
      setTitle('');
      setDescription('');
      setFieldErrors({});
      setLocationFailure(null);
      setNotice('Anonymous safety report submitted. Your identity is never shown publicly.');
      await zones.reload();
    } catch (reason) {
      setNotice(message(reason));
    } finally {
      setBusy(false);
    }
  }

  async function beginLocationReport() {
    setBusy(true);
    setLocationFailure(null);
    const result = await getLocationWithRetry();
    if (result.ok) {
      await submitAt(result.lat, result.lng);
      return;
    }
    setBusy(false);
    setLocationFailure(result.reason);
    setNotice('Your safety notice was not submitted because location is unavailable.');
  }

  function report(event: React.FormEvent) {
    event.preventDefault();
    const errs = validateZoneForm({ title, description, category });
    if (Object.keys(errs).length > 0) {
      setFieldErrors(errs);
      return;
    }
    setFieldErrors({});
    setLocationFailure(null);
    let seen = false;
    try {
      seen = sessionStorage.getItem('sr_geo_preprompt_seen') === '1';
    } catch {
      seen = false;
    }
    if (typeof navigator !== 'undefined' && navigator.geolocation && !seen) {
      setGeoPromptOpen(true);
      return;
    }
    void beginLocationReport();
  }

  async function vote(id: string) {
    try {
      await api(`/zones/${id}/vote`, { method: 'POST', body: JSON.stringify({ type: 'upvote' }) });
      await zones.reload();
    } catch (reason) {
      setNotice(message(reason));
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      <section className="space-y-3.5 lg:col-span-7">
        <PullToRefresh onRefresh={() => zones.reload()}>
        <div className="space-y-3.5">
        {zones.loading ? (
          <ResourceState kind="loading" title="Loading community notices" detail="Fetching peer-verified safety reports." />
        ) : zones.error && !zones.data.length ? (
          <ResourceState
            kind={isOnline ? 'error' : 'offline'}
            title={isOnline ? 'Community feed unavailable' : 'Offline — community feed unavailable'}
            detail={isOnline ? zones.error : 'Reconnect to load recent community safety notices.'}
            onRetry={() => void zones.reload()}
          />
        ) : zones.data.length ? (
          <>
            {zones.data.map((zone) => {
              const hasZoneCoords = hasFiniteCoords(zone.lat, zone.lng);
              const mapUrl = hasZoneCoords
                ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${zone.lat},${zone.lng}`)}`
                : null;
              const plainStatus = zone.verificationStatus.replace(/_/g, ' ');
              return (
                <article
                  key={zone.id}
                  className="space-y-3 rounded-2xl border border-sr-border-card bg-sr-surface p-5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <StatusTag
                      tone={zone.verificationStatus === 'verified' ? 'emerald' : 'amber'}
                      label={plainStatus}
                    />
                    <span className="font-mono text-xs text-sr-ink-muted tabular">
                      {zone.radiusMeters}m radius
                    </span>
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-sr-ink">
                      {zone.title || zone.category.replace(/_/g, ' ')}
                    </h3>
                    <p className="mt-1 text-sm leading-relaxed text-sr-ink-secondary">
                      {zone.description || 'Community safety observation'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {mapUrl ? (
                      <a href={mapUrl} target="_blank" rel="noreferrer" className={BTN_SECONDARY}>
                        <ExternalLink className="h-4 w-4" aria-hidden="true" />
                        <span>View on map</span>
                      </a>
                    ) : (
                      <span className="text-xs font-semibold text-sr-ink-muted">Location unknown</span>
                    )}
                    <button type="button" className={BTN_SECONDARY} onClick={() => void vote(zone.id)}>
                      <ThumbsUp className="h-4 w-4" aria-hidden="true" />
                      <span>Helpful ({zone.voteCount})</span>
                    </button>
                  </div>
                </article>
              );
            })}
            {zones.error && (
              <p role="alert" className="text-center text-xs font-semibold text-sr-emergency-text">
                {zones.error}
              </p>
            )}
            {zones.hasMore && (
              <div className="flex justify-center pt-1">
                <button
                  type="button"
                  className={BTN_SECONDARY}
                  disabled={zones.loadingMore}
                  onClick={() => void zones.loadMore()}
                >
                  {zones.loadingMore ? 'Loading more…' : 'Load more notices'}
                </button>
              </div>
            )}
          </>
        ) : (
          <ResourceState
            kind="empty"
            title="No community notices"
            detail="Be the first to share a helpful safety observation."
            illustrationSrc={illEmptyJourneys}
          />
        )}
        </div>
        </PullToRefresh>
      </section>

      <form
        className="h-fit space-y-4 rounded-2xl border border-sr-border-card bg-sr-surface p-5 sm:p-6 lg:col-span-5"
        onSubmit={report}
        noValidate
      >
        <div>
          <h2 className="text-base font-bold text-sr-ink">Report a safety notice</h2>
          <p className="mt-0.5 text-sm text-sr-ink-muted">
            Published without your name on the public feed.
          </p>
        </div>
        <label className={LABEL_CLASS}>
          Title
          <input
            className={inputClass(fieldErrors.title)}
            aria-invalid={Boolean(fieldErrors.title)}
            maxLength={100}
            placeholder="e.g. Broken streetlights near bus stop"
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              setFieldErrors((cur) => ({ ...cur, title: undefined }));
            }}
          />
          <FieldError message={fieldErrors.title} />
        </label>
        <label className={LABEL_CLASS}>
          Details
          <textarea
            rows={3}
            className={inputClass(fieldErrors.description)}
            aria-invalid={Boolean(fieldErrors.description)}
            maxLength={1000}
            placeholder="Share clear factual details to help others route safely."
            value={description}
            onChange={(e) => {
              setDescription(e.target.value);
              setFieldErrors((cur) => ({ ...cur, description: undefined }));
            }}
          />
          <FieldError message={fieldErrors.description} />
        </label>
        <label className={LABEL_CLASS}>
          Category
          <select
            className={inputClass(fieldErrors.category)}
            aria-invalid={Boolean(fieldErrors.category)}
            value={category}
            onChange={(e) => {
              setCategory(e.target.value);
              setFieldErrors((cur) => ({ ...cur, category: undefined }));
            }}
          >
            {config.zoneCategories.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
          <FieldError message={fieldErrors.category} />
        </label>
        {locationFailure && (
          <div role="alert">
            {locationFailure === 'denied' ? (
              <PermissionRecovery
                permission="location"
                onRetry={() => void beginLocationReport()}
                busy={busy}
                title="Location is needed to post a safety notice"
                reason={`${formatLocationError(locationFailure)} Your notice was not submitted.`}
              />
            ) : (
              <div className="space-y-3 rounded-xl border border-sr-warning bg-sr-warning-soft p-4 text-sm text-sr-warning-soft-ink">
                <p className="font-bold">Notice not submitted — location unavailable</p>
                <p className="text-xs leading-relaxed">{formatLocationError(locationFailure)}</p>
                <button
                  type="button"
                  className={BTN_SECONDARY}
                  disabled={busy}
                  onClick={() => void beginLocationReport()}
                >
                  Try again
                </button>
              </div>
            )}
          </div>
        )}
        <button type="submit" className={`${BTN_PRIMARY} w-full`} disabled={busy}>
          {busy ? 'Submitting…' : 'Submit anonymous report'}
        </button>
      </form>

      <ActionSheet
        open={geoPromptOpen}
        title="Use your current location for this notice?"
        message="SafeRoam attaches the approximate spot so nearby travelers see the warning; your name stays hidden. Your browser will ask next."
        confirmLabel="Continue"
        cancelLabel="Not now"
        onConfirm={() => {
          try {
            sessionStorage.setItem('sr_geo_preprompt_seen', '1');
          } catch {
            // Ignore storage restrictions
          }
          setGeoPromptOpen(false);
          void beginLocationReport();
        }}
        onCancel={() => setGeoPromptOpen(false)}
      />
    </div>
  );
}

export default UnsafeZones;
