import { useState } from 'react';
import { ExternalLink, ThumbsUp } from 'lucide-react';
import { api } from '../../lib/api';
import { validateZoneForm, type FieldErrors } from '../../lib/validation';
import { useCursorList } from '../../hooks/useResources';
import { BTN_SECONDARY, ResourceState, StatusTag, message } from '../../lib/ui';
import { useOnlineStatus } from '../../components/pwa/usePWA';
import { ActionSheet } from '../../components/ui/ActionSheet';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { InputField, SelectField, TextareaField } from '../../components/ui/FormField';
import { PermissionRecovery } from '../../components/ui/PermissionRecovery';
import { PullToRefresh } from '../../components/ui/PullToRefresh';
import { SectionHeader } from '../../components/ui/SectionHeader';
import {
  formatLocationError,
  getLocationWithRetry,
  hasFiniteCoords,
  type LocationFailureReason,
} from '../../lib/location';
import type { ClientConfig, Zone } from '../../types/app';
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
      <section className="space-y-4 lg:col-span-7" aria-label="Community safety notices">
        <SectionHeader
          title="Recent safety notices"
          description="Anonymous peer-verified reports shared near travel routes."
        />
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
                    <Card key={zone.id} as="article" padding="md" className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <StatusTag
                          tone={zone.verificationStatus === 'verified' ? 'emerald' : 'amber'}
                          label={plainStatus}
                        />
                        <span className="rounded-full border border-sr-border-subtle bg-sr-inset px-2.5 py-0.5 font-mono text-xs font-semibold text-sr-ink-muted tabular">
                          {zone.radiusMeters}m radius
                        </span>
                      </div>
                      <div>
                        <h3 className="text-base font-bold text-sr-ink [overflow-wrap:anywhere]">
                          {zone.title || zone.category.replace(/_/g, ' ')}
                        </h3>
                        <p className="mt-1 text-sm leading-relaxed text-sr-ink-secondary [overflow-wrap:anywhere]">
                          {zone.description || 'Community safety observation'}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {mapUrl ? (
                          <a href={mapUrl} target="_blank" rel="noreferrer" className={BTN_SECONDARY}>
                            <ExternalLink className="h-4 w-4 shrink-0" aria-hidden="true" />
                            <span>View on map</span>
                          </a>
                        ) : (
                          <span className="text-xs font-semibold text-sr-ink-muted">Location unknown</span>
                        )}
                        <Button type="button" variant="secondary" icon={<ThumbsUp className="h-4 w-4" />} onClick={() => void vote(zone.id)}>
                          Helpful ({zone.voteCount})
                        </Button>
                      </div>
                    </Card>
                  );
                })}
                {zones.error && (
                  <p role="alert" className="text-center text-xs font-semibold text-sr-emergency-text [overflow-wrap:anywhere]">
                    {zones.error}
                  </p>
                )}
                {zones.hasMore && (
                  <div className="flex justify-center pt-1">
                    <Button
                      type="button"
                      variant="secondary"
                      loading={zones.loadingMore}
                      onClick={() => void zones.loadMore()}
                    >
                      {zones.loadingMore ? 'Loading more…' : 'Load more notices'}
                    </Button>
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

      <div className="lg:col-span-5">
        <Card padding="lg" className="h-fit">
          <form className="space-y-4" onSubmit={report} noValidate>
            <SectionHeader
              as="h2"
              title="Report a safety notice"
              description="Published without your name on the public feed."
            />
            <InputField
              label="Title"
              maxLength={100}
              placeholder="e.g. Broken streetlights near bus stop"
              error={fieldErrors.title}
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                setFieldErrors((cur) => ({ ...cur, title: undefined }));
              }}
            />
            <TextareaField
              label="Details"
              rows={3}
              maxLength={1000}
              placeholder="Share clear factual details to help others route safely."
              error={fieldErrors.description}
              value={description}
              onChange={(e) => {
                setDescription(e.target.value);
                setFieldErrors((cur) => ({ ...cur, description: undefined }));
              }}
            />
            <SelectField
              label="Category"
              error={fieldErrors.category}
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
            </SelectField>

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
                  <Card variant="warning" padding="sm" className="space-y-3 text-sm">
                    <p className="font-bold">Notice not submitted — location unavailable</p>
                    <p className="text-xs leading-relaxed [overflow-wrap:anywhere]">
                      {formatLocationError(locationFailure)}
                    </p>
                    <Button
                      type="button"
                      variant="secondary"
                      loading={busy}
                      onClick={() => void beginLocationReport()}
                    >
                      Try again
                    </Button>
                  </Card>
                )}
              </div>
            )}

            <Button type="submit" variant="primary" size="lg" fullWidth loading={busy}>
              {busy ? 'Submitting…' : 'Submit anonymous report'}
            </Button>
          </form>
        </Card>
      </div>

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
