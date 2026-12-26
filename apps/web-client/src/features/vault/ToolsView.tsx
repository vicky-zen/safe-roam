import { useRef, useState } from 'react';
import { Camera, FileText, Lock, Mic, PhoneCall, Share2, ShieldAlert } from 'lucide-react';
import { api } from '../../lib/api';
import { encryptWithPqc } from '../../lib/quantumCrypto';
import { validateEvidenceNote } from '../../lib/validation';
import { useCursorList } from '../../hooks/useResources';
import { INPUT_CLASS, inputClass, FieldError, BTN_PRIMARY, BTN_BRAND, BTN_SECONDARY, message } from '../../lib/ui';
import type { Session, Evidence, ClientConfig } from '../../types/app';
import { usePqcSession } from '../../components/QuantumCipherBadge';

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
  const pqc = usePqcSession();
  const [evidence, setEvidence] = useState('');
  const [evidenceError, setEvidenceError] = useState<string | undefined>();
  const [callDelay, setCallDelay] = useState<number>(config.fakeCallDelays[0]?.value ?? 5);
  const [evidenceBusy, setEvidenceBusy] = useState(false);
  const [recording, setRecording] = useState(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordingStreamRef = useRef<MediaStream | null>(null);
  const recordingLimitRef = useRef<number | null>(null);
  const evidenceEntries = useCursorList<Evidence>('/evidence', 25);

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
          'Quantum-encrypted handshake did not complete. Retry the ML-KEM handshake in the top cipher badge before saving this note.';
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
          ? `Evidence note quantum encrypted with ${saved.cipherMode} and saved to vault.`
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
    const { jsPDF } = await import('jspdf');
    const pdf = new jsPDF();
    pdf.setFontSize(18);
    pdf.text('SafeRoam Encrypted Evidence Record', 16, 18);
    pdf.setFontSize(9);
    pdf.text(`Exported ${new Date().toLocaleString()}`, 16, 25);
    let y = 36;
    for (const entry of evidenceEntries.data) {
      const lines = pdf.splitTextToSize(
        `${entry.title ?? entry.type} — ${new Date(entry.createdAt).toLocaleString()}\n${
          entry.content ?? '[Media evidence stored securely]'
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
  }

  async function persistMedia(file: File, type: 'photo' | 'audio', title: string) {
    setEvidenceBusy(true);
    try {
      const form = new FormData();
      form.append('file', file);
      const uploaded = await api<{ uploadToken: string }>('/evidence/upload', { method: 'POST', body: form });
      await api('/evidence', {
        method: 'POST',
        body: JSON.stringify({ type, title, sessionId: active?.sessionId ?? null, uploadToken: uploaded.uploadToken }),
      });
      await evidenceEntries.reload();
      setNotice(`Encrypted ${type} evidence stored.`);
    } catch (reason) {
      setNotice(message(reason));
    } finally {
      setEvidenceBusy(false);
    }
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
      setNotice(`Downloading encrypted ${entry.type} evidence (link expires in 60s).`);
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
      setNotice(message(reason));
    }
  }

  function stopAudio() {
    if (recorderRef.current?.state === 'recording') recorderRef.current.stop();
  }

  function scheduleCall() {
    setNotice(`Incoming fake call scheduled in ${callDelay} seconds.`);
    setTimeout(() => setFakeCall(true), callDelay * 1_000);
  }

  async function shareJourney() {
    if (!active) return;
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
    }
  }

  return (
    <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
      {/* Shake SOS */}
      <article className="flex flex-col justify-between gap-4 rounded-3xl border border-[#E8E3DC] bg-white p-5 sm:p-6 dark:border-[#252A36] dark:bg-[#14171F]">
        <div className="space-y-2">
          <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#FFF1F2] text-[#D92D4B] dark:bg-[#F04462]/15 dark:text-[#F04462]">
            <ShieldAlert className="h-5 w-5" />
          </span>
          <h3 className="text-base font-extrabold text-[#111318] dark:text-[#F5F3EF]">Shake SOS Gesture</h3>
          <p className="text-xs leading-relaxed text-[#5C6270] dark:text-[#949BA8]">
            Three firm shakes in 1.5 seconds triggers a 2-second cancellable SOS countdown.
          </p>
        </div>
        <button type="button" className={BTN_SECONDARY} onClick={() => void enableShake()}>
          Arm shake sensor
        </button>
      </article>

      {/* Fake Call */}
      <article className="flex flex-col justify-between gap-4 rounded-3xl border border-[#E8E3DC] bg-white p-5 sm:p-6 dark:border-[#252A36] dark:bg-[#14171F]">
        <div className="space-y-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#ECFDF5] text-[#0F9D68] dark:bg-[#22C58B]/15 dark:text-[#22C58B]">
            <PhoneCall className="h-5 w-5" />
          </span>
          <h3 className="text-base font-extrabold text-[#111318] dark:text-[#F5F3EF]">Discreet Fake Call</h3>
          <p className="text-xs leading-relaxed text-[#5C6270] dark:text-[#949BA8]">
            Simulate a realistic incoming phone call locally on this device to step away calmly.
          </p>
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
        </div>
        <button type="button" className={BTN_PRIMARY} onClick={scheduleCall}>
          Trigger fake call
        </button>
      </article>

      {/* Live Share */}
      <article className="flex flex-col justify-between gap-4 rounded-3xl border border-[#E8E3DC] bg-white p-5 sm:p-6 dark:border-[#252A36] dark:bg-[#14171F]">
        <div className="space-y-2">
          <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#F3F0EC] text-[#111318] dark:bg-[#1C202B] dark:text-[#F5F3EF]">
            <Share2 className="h-5 w-5" />
          </span>
          <h3 className="text-base font-extrabold text-[#111318] dark:text-[#F5F3EF]">One-Session Live Link</h3>
          <p className="text-xs leading-relaxed text-[#5C6270] dark:text-[#949BA8]">
            {active
              ? 'Share a read-only link that expires the moment you end your journey.'
              : 'Start a monitored journey from Home to generate a live link.'}
          </p>
        </div>
        <button type="button" className={BTN_SECONDARY} disabled={!active} onClick={() => void shareJourney()}>
          {typeof navigator.share === 'function' ? 'Share live link' : 'Copy live link'}
        </button>
      </article>

      {/* Encrypted Vault (Full-width span) */}
      <article className="space-y-4 rounded-3xl border border-[#E8E3DC] bg-white p-5 sm:p-6 dark:border-[#252A36] dark:bg-[#14171F] md:col-span-2 lg:col-span-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-extrabold text-[#111318] dark:text-[#F5F3EF]">Evidence Vault</h3>
            <p className="text-xs text-[#5C6270] dark:text-[#949BA8]">
              {pqc.status === 'active' && pqc.keyId ? (
                <>
                  Quantum encrypted with{' '}
                  <span className="font-mono font-semibold text-[#047857] dark:text-[#6EE7B7]">
                    {pqc.cipherLabel}
                  </span>{' '}
                  after verified ML-KEM handshake.
                </>
              ) : (
                <>
                  Encryption status:{' '}
                  <span className="font-mono font-semibold text-[#B45309] dark:text-[#FDE68A]">
                    {pqc.cipherLabel}
                  </span>
                  . Notes refuse to downgrade silently if ML-KEM handshake has not succeeded.
                </>
              )}
            </p>
          </div>
          <span className="font-mono text-xs font-semibold text-[#5C6270] dark:text-[#949BA8] tabular">
            {evidenceEntries.data.length} stored
          </span>
        </div>

        <div>
          <textarea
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
          <button type="button" className={BTN_PRIMARY} disabled={evidenceBusy} onClick={() => void saveEvidence()}>
            <Lock className="h-4 w-4" /> Save encrypted note
          </button>
          <label className={`${BTN_SECONDARY} cursor-pointer`}>
            <Camera className="h-3.5 w-3.5" /> Add photo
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
            className={recording ? BTN_BRAND : BTN_SECONDARY}
            disabled={evidenceBusy}
            onClick={recording ? stopAudio : () => void startAudio()}
          >
            <Mic className="h-3.5 w-3.5" /> {recording ? 'Stop recording' : 'Record audio'}
          </button>
          <button type="button" className={BTN_SECONDARY} onClick={() => void exportEvidence()}>
            <FileText className="h-3.5 w-3.5" /> Export PDF
          </button>
        </div>

        {evidenceEntries.data.length > 0 && (
          <div className="space-y-2 border-t border-[#EFECE7] pt-4 dark:border-[#252A36]">
            <p className="text-[11px] font-bold tracking-wider uppercase text-[#7A818F] dark:text-[#949BA8]">
              Recent vault entries
            </p>
            <div className="grid gap-2.5 sm:grid-cols-2">
              {evidenceEntries.data.map((entry) => (
                <div
                  key={entry.id}
                  className="rounded-2xl border border-[#EFECE7] bg-[#FAF9F7] p-3.5 dark:border-[#252A36] dark:bg-[#1C202B]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-bold text-[#111318] dark:text-[#F5F3EF]">
                      {entry.title ?? entry.type}
                    </span>
                    <span
                      className={`shrink-0 font-mono text-[10px] font-semibold ${
                        entry.pqcVerified && entry.cipherMode
                          ? 'text-[#047857] dark:text-[#6EE7B7]'
                          : 'text-[#7A818F] dark:text-[#949BA8]'
                      }`}
                    >
                      {entry.pqcVerified && entry.cipherMode
                        ? `Quantum encrypted · ${entry.cipherMode}`
                        : 'Standard at-rest'}
                    </span>
                  </div>
                  <p className="mt-1 line-clamp-2 text-xs text-[#5C6270] dark:text-[#949BA8]">
                    {entry.content ??
                      (entry.originalFilename
                        ? `${entry.originalFilename}${entry.fileSizeBytes ? ` (${Math.max(1, Math.round(entry.fileSizeBytes / 1024))} KB)` : ''}`
                        : '[Encrypted media attachment stored]')}
                  </p>
                  {entry.sha256Checksum && (
                    <p className="mt-1 truncate font-mono text-[10px] text-[#7A818F] dark:text-[#949BA8]">
                      SHA-256: {entry.sha256Checksum.slice(0, 16)}…
                    </p>
                  )}
                  <div className="mt-1.5 flex items-center justify-between gap-2">
                    <p className="font-mono text-[10px] text-[#7A818F] dark:text-[#949BA8] tabular">
                      {new Date(entry.createdAt).toLocaleString()}
                    </p>
                    {(entry.hasFile || entry.type === 'photo' || entry.type === 'audio') && (
                      <button
                        type="button"
                        disabled={evidenceBusy}
                        onClick={() => void downloadEvidenceFile(entry)}
                        className="rounded-lg border border-[#DDD9D0] px-2 py-0.5 text-[11px] font-semibold text-[#111318] transition hover:bg-[#EFECE7] disabled:opacity-50 dark:border-[#323847] dark:text-[#F5F3EF] dark:hover:bg-[#252A36]"
                      >
                        Download
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
            {evidenceEntries.error && (
              <p className="text-center text-xs text-[#D92D4B] dark:text-[#F04462]">{evidenceEntries.error}</p>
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
          </div>
        )}
      </article>
    </div>
  );
}

export default Tools;
