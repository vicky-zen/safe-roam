import { useState } from 'react';
import { ExternalLink, ThumbsUp } from 'lucide-react';
import { api } from '../../lib/api';
import { validateZoneForm, type FieldErrors } from '../../lib/validation';
import { useCursorList } from '../../hooks/useResources';
import { LABEL_CLASS, inputClass, FieldError, BTN_PRIMARY, BTN_SECONDARY, message, StatusTag, ResourceState } from '../../lib/ui';
import type { Zone, ClientConfig } from '../../types/app';

export function UnsafeZones({ config, setNotice }: { config: ClientConfig; setNotice: (value: string) => void }) {
  const zones = useCursorList<Zone>('/zones', 50);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState(config.zoneCategories[0]?.value ?? 'poor_lighting');
  const [fieldErrors, setFieldErrors] = useState<FieldErrors<'title' | 'description' | 'category'>>({});
  const [busy, setBusy] = useState(false);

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
      setNotice('Anonymous safety report submitted. Your identity is never shown publicly.');
      await zones.reload();
    } catch (reason) {
      setNotice(message(reason));
    } finally {
      setBusy(false);
    }
  }

  function report(event: React.FormEvent) {
    event.preventDefault();
    const errs = validateZoneForm({ title, description, category });
    if (Object.keys(errs).length > 0) {
      setFieldErrors(errs);
      return;
    }
    setFieldErrors({});
    setBusy(true);
    if (!navigator.geolocation) {
      void submitAt(12.9716, 77.5946);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => void submitAt(pos.coords.latitude, pos.coords.longitude),
      () => void submitAt(12.9716, 77.5946),
      { enableHighAccuracy: true, timeout: 6_000 }
    );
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
        {zones.loading ? (
          <ResourceState kind="loading" title="Loading community notices" detail="Fetching peer-verified safety reports." />
        ) : zones.error && !zones.data.length ? (
          <ResourceState kind="error" title="Community feed unavailable" detail={zones.error} onRetry={() => void zones.reload()} />
        ) : zones.data.length ? (
          <>
            {zones.data.map((zone) => {
              const mapUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${zone.lat},${zone.lng}`)}`;
              return (
                <article key={zone.id} className="space-y-3 rounded-2xl border border-[#E8E3DC] bg-white p-5 dark:border-[#252A36] dark:bg-[#14171F]">
                  <div className="flex items-center justify-between gap-2">
                    <StatusTag
                      tone={zone.verificationStatus === 'verified' ? 'emerald' : 'amber'}
                      label={zone.verificationStatus}
                    />
                    <span className="font-mono text-[11px] text-[#7A818F] dark:text-[#949BA8] tabular">
                      {zone.radiusMeters}m radius
                    </span>
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-[#111318] dark:text-[#F5F3EF]">
                      {zone.title || zone.category.replace(/_/g, ' ')}
                    </h3>
                    <p className="mt-1 text-sm leading-relaxed text-[#5C6270] dark:text-[#949BA8]">
                      {zone.description || 'Community safety observation'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <a href={mapUrl} target="_blank" rel="noreferrer" className={BTN_SECONDARY}>
                      <ExternalLink className="h-3.5 w-3.5" /> View on map
                    </a>
                    <button type="button" className={BTN_SECONDARY} onClick={() => void vote(zone.id)}>
                      <ThumbsUp className="h-3.5 w-3.5" /> Helpful ({zone.voteCount})
                    </button>
                  </div>
                </article>
              );
            })}
            {zones.error && (
              <p className="text-center text-xs text-[#D92D4B] dark:text-[#F04462]">{zones.error}</p>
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
          <ResourceState kind="empty" title="No community notices" detail="Be the first to share a helpful safety observation." />
        )}
      </section>

      <form
        className="h-fit space-y-4 rounded-3xl border border-[#E8E3DC] bg-white p-5 sm:p-6 dark:border-[#252A36] dark:bg-[#14171F] lg:col-span-5"
        onSubmit={report}
        noValidate
      >
        <div>
          <h2 className="text-base font-extrabold text-[#111318] dark:text-[#F5F3EF]">Report a safety notice</h2>
          <p className="mt-0.5 text-xs text-[#5C6270] dark:text-[#949BA8]">
            Published anonymously—reporter identity stays in private audit storage.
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
        <button className={`${BTN_PRIMARY} w-full`} disabled={busy}>
          {busy ? 'Submitting…' : 'Submit anonymous report'}
        </button>
      </form>
    </div>
  );
}

export default UnsafeZones;
