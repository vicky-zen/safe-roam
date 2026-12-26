import { useRef, useState } from 'react';
import {
  Camera,
  CircleAlert,
  Download,
  FileText,
  LoaderCircle,
  Lock,
  Mic,
  PhoneCall,
  RefreshCw,
  Share2,
  ShieldAlert,
  X,
} from 'lucide-react';
import { api } from '../../lib/api';
import { encryptWithPqc } from '../../lib/quantumCrypto';
import { validateEvidenceNote } from '../../lib/validation';
import { useCursorList } from '../../hooks/useResources';
import {
  INPUT_CLASS,
  inputClass,
  FieldError,
  BTN_PRIMARY,
  BTN_SECONDARY,
  ResourceState,
  StatusTag,
  message,
} from '../../lib/ui';
import { useOnlineStatus } from '../../components/pwa/usePWA';
import type { Session, Evidence, ClientConfig } from '../../types/app';
import { usePqcSession } from '../../components/QuantumCipherBadge';
import { ActionSheet } from '../../components/ui/ActionSheet';
import { PermissionRecovery } from '../../components/ui/PermissionRecovery';
import illEmptyJourneys from '../../assets/ill-empty-journeys.svg';

interface PendingUpload {
  id: string;
  filename: string;
  type: 'photo' | 'audio';
  title: string;
  sizeBytes: number;
  status: 'uploading' | 'confirming' | 'failed';
  error?: string;
  file: File;
}

function formatBytes(bytes: number | null | undefined): string {
  if (bytes == null || !Number.isFinite(bytes) || bytes < 0) return 'Unknown size';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function Tools({
  config,
  active,
  shareToken,
  setShareToken,
  enableShake,
  setFakeCall,
  setNotice,
}: {
  config: ClientConfig;
  active: Session | null;
  shareToken: string | null;
  setShareToken: (token: string) => void;
  enableShake: () => Promise<void>;
  setFakeCall: (v: boolean) => void;
  setNotice: (v: string) => void;
}) {
  const { isOnline } = useOnlineStatus();
  const pqc = usePqcSession();
  const isPqcActive = pqc.status === 'active' && Boolean(pqc.keyId) && Boolean(pqc.establishedAt);

  const [evidence, setEvidence] = useState('');
  const [evidenceError, setEvidenceError] = useState<string | undefined>();
  const [callDelay, setCallDelay] = useState<number>(config.fakeCallDelays[0]?.value ?? 5);
  const [evidenceBusy, setEvidenceBusy] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [sharingLink, setSharingLink] = useState(false);
  const [shakePromptOpen, setShakePromptOpen] = useState(false);
  const [micPromptOpen, setMicPromptOpen] = useState(false);
  const [micDenied, setMicDenied] = useState(false);
  const [pendingUploads, setPendingUploads] = useState<PendingUpload[]>([]);
  const [recording, setRecording] = useState(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordingStreamRef = useRef<MediaStream | null>(null);
  const recordingLimitRef = useRef<number | null>(null);
  const evidenceEntries = useCursorList<Evidence>('/evidence', 25);

  const activePendingCount = pendingUploads.filter((u) => u.status !== 'failed').length;

  async function saveEvidence() {
    const err = validateEvidenceNote(evidence);
    if (err) {
      setEvidenceError(err);
      return;
    }
    setEvidenceError(undefined);
    setEvidenceBusy(true);
    try {
      const pqcEnvelope = await encryptWithPqc(evidence.trim());
      if (!pqcEnvelope) {
        const errMsg =
          'Protected handshake did not complete. Retry the key check in the header before saving this note.';
        setEvidenceError(errMsg);
        setNotice(errMsg);
        return;
      }
      const saved = await api<{ pqcVerified?: boolean; cipherMode?: string | null }>('/evidence', {
        method: 'POST',
        body: JSON.stringify({
          type: 'text',
          title: 'Safety note',
          pqcEnvelope,
          sessionId: active?.sessionId ?? null,
        }),
      });
      setEvidence('');
      await evidenceEntries.reload();
      setNotice(
        saved?.pqcVerified && saved?.cipherMode
          ? `Evidence note protected with ${saved.cipherMode} and saved to vault.`
          : 'Evidence note saved to vault.'
      );
    } catch (reason) {
      setNotice(message(reason));
    } finally {
      setEvidenceBusy(false);
    }
  }

  async function exportEvidence() {
    if (evidenceEntries.data.length === 0) {
      setNotice('Save at least one evidence entry before exporting.');
      return;
    }
    setExportingPdf(true);
    try {
      const { jsPDF } = await import('jspdf');
      const pdf = new jsPDF();
      pdf.setFontSize(18);
      pdf.text('SafeRoam Evidence Record', 16, 18);
      pdf.setFontSize(9);
      pdf.text(`Exported ${new Date().toLocaleString()}`, 16, 25);
      let y = 36;
      for (const entry of evidenceEntries.data) {
        const lines = pdf.splitTextToSize(
          `${entry.title ?? entry.type} — ${new Date(entry.createdAt).toLocaleString()}\n${
            entry.content ?? '[Media evidence attached]'
          }`,
          176
        );
        if (y + lines.length * 5 > 280) {
          pdf.addPage();
          y = 18;
        }
        pdf.text(lines, 16, y);
        y += lines.length * 5 + 8;
      }
      pdf.save(`saferoam-evidence-${new Date().toISOString().slice(0, 10)}.pdf`);
      setNotice('Evidence PDF downloaded.');
    } catch (reason) {
      setNotice(message(reason));
    } finally {
      setExportingPdf(false);
    }
  }

  async function persistMedia(file: File, type: 'photo' | 'audio', title: string, retryId?: string) {
    const uploadId = retryId ?? `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const nextItem: PendingUpload = {
      id: uploadId,
      filename: file.name || `${type}-evidence`,
      type,
      title,
      sizeBytes: file.size,
      status: 'uploading',
      file,
    };

    setPendingUploads((prev) =>
      retryId ? prev.map((item) => (item.id === retryId ? nextItem : item)) : [nextItem, ...prev]
    );
    setEvidenceBusy(true);

    try {
      const form = new FormData();
      form.append('file', file);
      const uploaded = await api<{ uploadToken: string }>('/evidence/upload', { method: 'POST', body: form });
      setPendingUploads((prev) =>
        prev.map((item) => (item.id === uploadId ? { ...item, status: 'confirming' } : item))
      );
      const saved = await api<{ pqcVerified?: boolean; cipherMode?: string | null }>('/evidence', {
        method: 'POST',
        body: JSON.stringify({ type, title, sessionId: active?.sessionId ?? null, uploadToken: uploaded.uploadToken }),
      });
      await evidenceEntries.reload();
      setPendingUploads((prev) => prev.filter((item) => item.id !== uploadId));
      setNotice(
        saved?.pqcVerified && saved?.cipherMode
          ? `${type === 'photo' ? 'Photo' : 'Audio'} evidence protected with ${saved.cipherMode} and stored.`
          : `${type === 'photo' ? 'Photo' : 'Audio'} evidence stored on server.`
      );
    } catch (reason) {
      const errMsg = message(reason);
      setPendingUploads((prev) =>
        prev.map((item) =>
          item.id === uploadId ? { ...item, status: 'failed', error: errMsg } : item
        )
      );
      setNotice(`Upload failed — file was not stored. ${errMsg}`);
    } finally {
      setEvidenceBusy(false);
    }
  }

  function dismissPendingUpload(id: string) {
    setPendingUploads((prev) => prev.filter((item) => item.id !== id));
  }

  async function downloadEvidenceFile(entry: Evidence) {
    setEvidenceBusy(true);
    try {
      const grant = await api<{
        downloadUrl: string;
        originalFilename: string;
        expiresAt: string;
      }>(`/evidence/${encodeURIComponent(entry.id)}/download-grant`, { method: 'POST' });
      const anchor = document.createElement('a');
      anchor.href = grant.downloadUrl;
      anchor.download = grant.originalFilename || `${entry.type}-${entry.id}`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setNotice(
        entry.pqcVerified && entry.cipherMode
          ? `Downloading protected ${entry.type} evidence (link expires in 60s).`
          : `Downloading ${entry.type} evidence (link expires in 60s).`
      );
    } catch (reason) {
      setNotice(message(reason));
    } finally {
      setEvidenceBusy(false);
    }
  }

  async function startAudio() {
    if (!navigator.mediaDevices?.getUserMedia || !('MediaRecorder' in window)) {
      setNotice('Audio recording is not supported in this browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      setMicDenied(false);
      recordingStreamRef.current = stream;
      const mimeType = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : '';
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.push(event.data);
      };
      recorder.onstop = () => {
        recordingStreamRef.current?.getTracks().forEach((track) => track.stop());
        recordingStreamRef.current = null;
        setRecording(false);
        if (recordingLimitRef.current) clearTimeout(recordingLimitRef.current);
        if (chunks.length > 0) {
          const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
          void persistMedia(new File([blob], `saferoam-audio-${Date.now()}.webm`, { type: blob.type }), 'audio', 'Audio evidence');
        }
      };
      recorderRef.current = recorder;
      recorder.start(1_000);
      setRecording(true);
      recordingLimitRef.current = window.setTimeout(() => recorder.state === 'recording' && recorder.stop(), 120_000);
      setNotice('Foreground audio recording started (max 2 minutes).');
    } catch (reason) {
      const errName = (reason as DOMException | undefined)?.name;
      if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
        setMicDenied(true);
        setNotice('Microphone access is blocked on this device. Follow the steps below to turn it back on.');
      } else {
        setNotice(message(reason));
      }
    }
  }

  function stopAudio() {
    if (recorderRef.current?.state === 'recording') recorderRef.current.stop();
  }

  function scheduleCall() {
    setNotice(`Incoming fake call scheduled in ${callDelay} seconds.`);
    setTimeout(() => setFakeCall(true), callDelay * 1_000);
  }

  function requestEnableShake() {
    const Motion = (typeof DeviceMotionEvent !== 'undefined' ? DeviceMotionEvent : undefined) as
      | (typeof DeviceMotionEvent & { requestPermission?: () => Promise<'granted' | 'denied'> })
      | undefined;
    if (Motion && typeof Motion.requestPermission === 'function') {
      setShakePromptOpen(true);
      return;
    }
    void enableShake();
  }

  function requestStartAudio() {
    let seen = false;
    try {
      seen = sessionStorage.getItem('sr_mic_preprompt_seen') === '1';
    } catch {
      seen = false;
    }
    if (!seen && typeof navigator.mediaDevices?.getUserMedia === 'function' && 'MediaRecorder' in window) {
      setMicPromptOpen(true);
      return;
    }
    void startAudio();
  }

  async function shareJourney() {
    if (!active) return;
    setSharingLink(true);
    try {
      let token = shareToken;
      if (!token) {
        const created = await api<{ shareToken: string }>(`/sessions/${active.sessionId}/tracking-token`, { method: 'POST' });
        token = created.shareToken;
        setShareToken(token);
      }
      const shareUrl = `${location.origin}/track/${token}`;
      if (navigator.share) {
        await navigator.share({ title: 'SafeRoam Live Journey', text: 'Follow my active SafeRoam journey.', url: shareUrl });
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(shareUrl);
        setNotice('Live one-session tracking link copied to clipboard.');
      } else {
        setNotice(`Live journey link: ${shareUrl}`);
      }
    } catch (reason) {
      if ((reason as DOMException)?.name !== 'AbortError') setNotice(message(reason));
    } finally {
      setSharingLink(false);
    }
  }

  return (
    <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
      {/* Shake SOS */}
      <article className="flex flex-col justify-between gap-4 rounded-2xl border border-sr-border-card bg-sr-surface p-5 sm:p-6">
        <div className="space-y-2">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl border border-sr-border-control bg-sr-inset text-sr-brand-text">
            <ShieldAlert className="h-5 w-5" aria-hidden="true" />
          </span>
          <h3 className="text-base font-bold text-sr-ink">Shake SOS gesture</h3>
          <p className="text-sm leading-relaxed text-sr-ink-muted">
            Three firm shakes in 1.5 seconds triggers a 3-second cancellable SOS countdown.
          </p>
        </div>
        <button type="button" className={BTN_SECONDARY} onClick={requestEnableShake}>
          Arm shake sensor
        </button>
      </article>

      {/* Fake Call */}
      <article className="flex flex-col justify-between gap-4 rounded-2xl border border-sr-border-card bg-sr-surface p-5 sm:p-6">
        <div className="space-y-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl border border-sr-success bg-sr-success-soft text-sr-success-soft-ink">
            <PhoneCall className="h-5 w-5" aria-hidden="true" />
          </span>
          <h3 className="text-base font-bold text-sr-ink">Discreet fake call</h3>
          <p className="text-sm leading-relaxed text-sr-ink-muted">
            Simulate an incoming phone call locally on this device to step away calmly.
          </p>
          <label className="block space-y-1">
            <span className="sr-only">Fake call delay</span>
            <select
              className={INPUT_CLASS}
              value={callDelay}
              onChange={(e) => setCallDelay(Number(e.target.value))}
            >
              {config.fakeCallDelays.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <button type="button" className={BTN_PRIMARY} onClick={scheduleCall}>
          Trigger fake call
        </button>
      </article>

      {/* Live Share */}
      <article className="flex flex-col justify-between gap-4 rounded-2xl border border-sr-border-card bg-sr-surface p-5 sm:p-6">
        <div className="space-y-2">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl border border-sr-border-control bg-sr-inset text-sr-ink">
            <Share2 className="h-5 w-5" aria-hidden="true" />
          </span>
          <h3 className="text-base font-bold text-sr-ink">One-session live link</h3>
          <p className="text-sm leading-relaxed text-sr-ink-muted">
            {active
              ? 'Share a read-only link that expires the moment you end your journey.'
              : 'Start a monitored journey from Home to generate a live link.'}
          </p>
        </div>
        <button
          type="button"
          className={BTN_SECONDARY}
          disabled={!active || sharingLink}
          aria-busy={sharingLink}
          onClick={() => void shareJourney()}
        >
          {sharingLink ? (
            <>
              <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
              <span>Preparing link…</span>
            </>
          ) : typeof navigator.share === 'function' ? (
            'Share live link'
          ) : (
            'Copy live link'
          )}
        </button>
      </article>

      {/* Evidence Vault (Full-width span) */}
      <article className="space-y-4 rounded-2xl border border-sr-border-card bg-sr-surface p-5 sm:p-6 md:col-span-2 lg:col-span-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h3 className="text-base font-bold text-sr-ink">Evidence vault</h3>
            <p className="text-sm text-sr-ink-muted">
              {isPqcActive ? (
                <>
                  Quantum encrypted with{' '}
                  <span className="font-mono font-semibold text-sr-success-soft-ink">
                    {pqc.cipherLabel}
                  </span>{' '}
                  after verified handshake.
                </>
              ) : (
                <>
                  Protection status:{' '}
                  <span className="font-mono font-semibold text-sr-warning-soft-ink">
                    Standard protection
                  </span>
                  . Notes refuse to save without an active verified handshake.
                </>
              )}
            </p>
          </div>
          <span className="font-mono text-xs font-semibold text-sr-ink-muted tabular">
            {evidenceEntries.data.length} stored
            {pendingUploads.length > 0 ? ` · ${pendingUploads.length} pending` : ''}
          </span>
        </div>

        <div>
          <label className="sr-only" htmlFor="evidence-note-input">
            Evidence note
          </label>
          <textarea
            id="evidence-note-input"
            rows={3}
            value={evidence}
            aria-invalid={Boolean(evidenceError)}
            onChange={(e) => {
              setEvidence(e.target.value);
              if (evidenceError) setEvidenceError(undefined);
            }}
            placeholder="Record vehicle numbers, locations, timestamps, or details you may need later…"
            className={inputClass(evidenceError)}
          />
          <FieldError message={evidenceError} />
        </div>

        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            className={BTN_PRIMARY}
            disabled={evidenceBusy}
            aria-busy={evidenceBusy}
            onClick={() => void saveEvidence()}
          >
            <Lock className="h-4 w-4" aria-hidden="true" />
            <span>{evidenceBusy ? 'Saving…' : isPqcActive ? 'Save protected note' : 'Save note'}</span>
          </button>
          <label className={`${BTN_SECONDARY} cursor-pointer ${evidenceBusy ? 'pointer-events-none opacity-50' : ''}`}>
            <Camera className="h-4 w-4" aria-hidden="true" />
            <span>Add photo</span>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              capture="environment"
              className="hidden"
              disabled={evidenceBusy}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void persistMedia(file, 'photo', 'Safety photo');
                e.target.value = '';
              }}
            />
          </label>
          <button
            type="button"
            className={
              recording
                ? 'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[10px] border-2 border-sr-warning bg-sr-warning-soft px-4 py-2 text-sm font-bold text-sr-warning-soft-ink transition-colors hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50'
                : BTN_SECONDARY
            }
            disabled={evidenceBusy}
            onClick={recording ? stopAudio : requestStartAudio}
          >
            <Mic className="h-4 w-4" aria-hidden="true" />
            <span>{recording ? 'Stop recording' : 'Record audio'}</span>
          </button>
          <button
            type="button"
            className={BTN_SECONDARY}
            disabled={exportingPdf}
            aria-busy={exportingPdf}
            onClick={() => void exportEvidence()}
          >
            {exportingPdf ? (
              <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <FileText className="h-4 w-4" aria-hidden="true" />
            )}
            <span>{exportingPdf ? 'Preparing PDF…' : 'Export PDF'}</span>
          </button>
        </div>
        {exportingPdf && (
          <p role="status" className="text-xs text-sr-ink-muted">
            Generating your evidence PDF on this device. Your download will start shortly.
          </p>
        )}
        {micDenied && (
          <PermissionRecovery
            permission="microphone"
            onRetry={requestStartAudio}
          />
        )}

        {/* Pending & failed uploads — never show "stored" until server confirms */}
        {pendingUploads.length > 0 && (
          <div className="space-y-2.5 border-t border-sr-border-subtle pt-4" aria-live="polite">
            <p className="text-xs font-bold text-sr-ink-muted">
              Pending uploads ({activePendingCount} in progress)
            </p>
            <ul className="space-y-2.5">
              {pendingUploads.map((item) => (
                <li
                  key={item.id}
                  className={`rounded-xl border p-3.5 ${
                    item.status === 'failed'
                      ? 'border-sr-emergency-ring bg-sr-emergency-soft text-sr-emergency-soft-ink'
                      : 'border-sr-warning bg-sr-warning-soft text-sr-warning-soft-ink'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 space-y-1">
                      <p className="flex items-center gap-2 text-sm font-bold">
                        {item.status === 'failed' ? (
                          <CircleAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
                        ) : (
                          <LoaderCircle className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
                        )}
                        <span className="min-w-0 break-words leading-snug">{item.filename}</span>
                      </p>
                      <p className="text-xs font-medium">
                        {formatBytes(item.sizeBytes)} ·{' '}
                        {item.status === 'uploading'
                          ? 'Uploading to server — not stored yet'
                          : item.status === 'confirming'
                          ? 'Confirming with server — not stored yet'
                          : 'Upload failed — not stored'}
                      </p>
                      {item.error && <p className="text-xs">{item.error}</p>}
                    </div>
                    {item.status === 'failed' && (
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          className={BTN_SECONDARY}
                          disabled={evidenceBusy}
                          onClick={() => void persistMedia(item.file, item.type, item.title, item.id)}
                        >
                          <RefreshCw className="h-4 w-4" aria-hidden="true" />
                          <span>Retry</span>
                        </button>
                        <button
                          type="button"
                          className={BTN_SECONDARY}
                          onClick={() => dismissPendingUpload(item.id)}
                        >
                          <X className="h-4 w-4" aria-hidden="true" />
                          <span>Dismiss</span>
                        </button>
                      </div>
                    )}
                  </div>
                  {item.status !== 'failed' && (
                    <div
                      role="progressbar"
                      aria-label={`Uploading ${item.filename}`}
                      className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-sr-surface/70"
                    >
                      <div
                        className={`h-full w-full origin-left rounded-full bg-sr-brand transition-transform duration-200 ${
                          item.status === 'confirming' ? 'scale-x-[0.82]' : 'scale-x-[0.45]'
                        }`}
                      />
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Saved vault entries */}
        <div className="space-y-3 border-t border-sr-border-subtle pt-4">
          {evidenceEntries.loading ? (
            <ResourceState
              kind="loading"
              title="Loading evidence vault"
              detail="Checking records saved on your account."
              skeletonVariant="cards"
            />
          ) : evidenceEntries.error && evidenceEntries.data.length === 0 ? (
            <ResourceState
              kind={isOnline ? 'error' : 'offline'}
              title={isOnline ? 'Could not load evidence vault' : 'Offline — vault unavailable'}
              detail={
                isOnline
                  ? evidenceEntries.error
                  : 'Reconnect to view saved vault entries from the server.'
              }
              onRetry={() => void evidenceEntries.reload()}
            />
          ) : evidenceEntries.data.length === 0 ? (
            <ResourceState
              kind="empty"
              title="No saved evidence yet"
              detail="Save a note, photo, or audio clip above. Items appear here only after the server confirms storage."
              illustrationSrc={illEmptyJourneys}
            />
          ) : (
            <>
              <p className="text-xs font-bold text-sr-ink-muted">
                Stored vault entries
              </p>
              <div className="grid gap-3 sm:grid-cols-2">
                {evidenceEntries.data.map((entry) => {
                  const hasProtectedMode = Boolean(entry.pqcVerified && entry.cipherMode);
                  return (
                    <div
                      key={entry.id}
                      className="flex flex-col justify-between gap-2.5 rounded-xl border border-sr-border-card bg-sr-inset p-4"
                    >
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="min-w-0 break-words text-sm font-bold leading-snug text-sr-ink">
                            {entry.title ?? entry.type}
                          </span>
                          <StatusTag
                            tone={hasProtectedMode ? 'emerald' : 'neutral'}
                            label={
                              entry.pqcVerified && entry.cipherMode
                                ? `Protected · ${entry.cipherMode}`
                                : 'Standard protection'
                            }
                          />
                        </div>
                        <p className="break-words text-xs leading-relaxed text-sr-ink-secondary">
                          {entry.content ??
                            (entry.originalFilename
                              ? `${entry.originalFilename}${
                                  entry.fileSizeBytes != null ? ` (${formatBytes(entry.fileSizeBytes)})` : ''
                                }`
                              : entry.fileSizeBytes != null
                              ? `Media attachment (${formatBytes(entry.fileSizeBytes)})`
                              : 'Media attachment')}
                        </p>
                        {entry.sha256Checksum && (
                          <p className="font-mono text-xs leading-snug text-sr-ink-muted [overflow-wrap:anywhere]">
                            SHA-256: {entry.sha256Checksum.slice(0, 16)}…
                          </p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <p className="font-mono text-xs text-sr-ink-muted tabular">
                          Stored · {new Date(entry.createdAt).toLocaleString()}
                        </p>
                        {(entry.hasFile || entry.type === 'photo' || entry.type === 'audio') && (
                          <button
                            type="button"
                            disabled={evidenceBusy}
                            onClick={() => void downloadEvidenceFile(entry)}
                            className={BTN_SECONDARY}
                          >
                            <Download className="h-4 w-4" aria-hidden="true" />
                            <span>Download</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
              {evidenceEntries.error && (
                <p role="alert" className="text-center text-xs font-semibold text-sr-emergency-text">
                  {evidenceEntries.error}
                </p>
              )}
              {evidenceEntries.hasMore && (
                <div className="flex justify-center pt-1">
                  <button
                    type="button"
                    className={BTN_SECONDARY}
                    disabled={evidenceEntries.loadingMore}
                    onClick={() => void evidenceEntries.loadMore()}
                  >
                    {evidenceEntries.loadingMore ? 'Loading more…' : 'Load more evidence'}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </article>

      <ActionSheet
        open={shakePromptOpen}
        title="Allow motion sensor access?"
        message="SafeRoam watches for three firm shakes within 1.5 seconds to start a cancelable SOS countdown. Your browser will ask next."
        confirmLabel="Continue"
        cancelLabel="Not now"
        onConfirm={() => {
          setShakePromptOpen(false);
          void enableShake();
        }}
        onCancel={() => setShakePromptOpen(false)}
      />

      <ActionSheet
        open={micPromptOpen}
        title="Allow microphone access?"
        message="SafeRoam records up to 2 minutes of foreground audio only when you tap Record audio and uploads it after you stop. Your browser will ask next."
        confirmLabel="Continue"
        cancelLabel="Not now"
        onConfirm={() => {
          try {
            sessionStorage.setItem('sr_mic_preprompt_seen', '1');
          } catch {
            // Ignore storage restrictions
          }
          setMicPromptOpen(false);
          void startAudio();
        }}
        onCancel={() => setMicPromptOpen(false)}
      />
    </div>
  );
}

export default Tools;
