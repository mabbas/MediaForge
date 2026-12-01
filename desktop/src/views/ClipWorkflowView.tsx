import React, { useEffect, useState } from 'react';
import { api, ApiError } from '../api/client';
import { ClipExtractRequest, JobSubmitResponse } from '../types';
import { NavView } from '../components/Layout';
import {
  Scissors,
  AlertCircle,
  CheckCircle2,
  Clock,
  ArrowRight,
  Loader2,
} from 'lucide-react';

interface ClipWorkflowViewProps {
  initialSource?: string;
  initialDuration?: number;
  onNavigate: (view: NavView) => void;
  onViewJob: (jobId: string) => void;
}

export const ClipWorkflowView: React.FC<ClipWorkflowViewProps> = ({
  initialSource = '',
  initialDuration = 0,
  onNavigate,
  onViewJob,
}) => {
  const [source, setSource] = useState(initialSource);
  const [sourceDuration, setSourceDuration] = useState<number>(initialDuration);
  const [startTime, setStartTime] = useState('00:00:00');
  const [endTime, setEndTime] = useState('00:00:10');
  const [mode, setMode] = useState<'precise' | 'fast'>('precise');
  const [outputFormat, setOutputFormat] = useState<'mp4' | 'mkv' | 'webm'>('mp4');
  const [resolution, setResolution] = useState('');
  const [availableMedia, setAvailableMedia] = useState<
    { id: string; name: string; duration: number; sourceRef: string }[]
  >([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [submitResult, setSubmitResult] = useState<JobSubmitResponse | null>(null);

  // Load available library media
  useEffect(() => {
    async function loadSources() {
      try {
        const [arts, dls] = await Promise.allSettled([
          api.listArtifacts({ limit: 50 }),
          api.listDownloads(),
        ]);

        const list: { id: string; name: string; duration: number; sourceRef: string }[] = [];

        if (arts.status === 'fulfilled') {
          for (const a of arts.value.items) {
            list.push({
              id: a.id,
              name: a.filename,
              duration: a.duration_seconds || 0,
              sourceRef: `artifact:${a.id}`,
            });
          }
        }

        if (dls.status === 'fulfilled') {
          for (const d of dls.value.jobs) {
            // Prefer completed downloads; also allow rows that already have a file_path
            // (covers DB rows repaired after a stuck "downloading" status).
            const status = (d.status || '').toLowerCase();
            const hasFile = Boolean(d.file_path);
            if (!hasFile && !['completed', 'finished', 'succeeded'].includes(status)) continue;
            list.push({
              id: d.id,
              name: d.title || d.filename || `Download ${d.id}`,
              duration: d.duration || 0,
              sourceRef: `job:${d.id}`,
            });
          }
        }

        setAvailableMedia(list);
      } catch {
        // Ignore
      }
    }

    loadSources();
  }, []);

  // Update source duration if initialDuration changes
  useEffect(() => {
    if (initialDuration > 0) {
      setSourceDuration(initialDuration);
    }
    if (initialSource) {
      // Normalize legacy fabricated paths or bare UUIDs into job:/artifact: refs.
      const trimmed = initialSource.trim();
      const uuidOnly = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
      const fakeDownloadPath = /^downloads\/download_([0-9a-f-]{36})\.mp4$/i.exec(trimmed);
      if (fakeDownloadPath) {
        setSource(`job:${fakeDownloadPath[1]}`);
      } else if (uuidOnly.test(trimmed)) {
        setSource(`job:${trimmed}`);
      } else {
        setSource(trimmed);
      }
    }
  }, [initialSource, initialDuration]);

  const handleSelectMedia = (sourceRef: string) => {
    const found = availableMedia.find((m) => m.sourceRef === sourceRef || m.id === sourceRef);
    if (found) {
      setSource(found.sourceRef);
      setSourceDuration(found.duration);
      if (found.duration > 10) {
        setEndTime('00:00:10');
      } else if (found.duration > 0) {
        setEndTime(found.duration.toString());
      }
    } else {
      setSource(sourceRef);
    }
  };

  const parseTimeToSeconds = (t: string): number => {
    if (!t) return 0;
    const parts = t.trim().split(':');
    if (parts.length === 1) return parseFloat(parts[0]) || 0;
    if (parts.length === 2) return parseInt(parts[0], 10) * 60 + parseFloat(parts[1]);
    if (parts.length === 3)
      return parseInt(parts[0], 10) * 3600 + parseInt(parts[1], 10) * 60 + parseFloat(parts[2]);
    return 0;
  };

  const handleValidateAndSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setValidationError(null);
    setSubmitResult(null);

    if (!source.trim()) {
      setValidationError('Source video selection or URL is required.');
      return;
    }

    const startSec = parseTimeToSeconds(startTime);
    const endSec = parseTimeToSeconds(endTime);

    if (startSec < 0) {
      setValidationError('Start time must be greater than or equal to 0.');
      return;
    }

    if (endSec <= startSec) {
      setValidationError('End time must be strictly after start time.');
      return;
    }

    if (sourceDuration > 0 && endSec > sourceDuration + 1) {
      setValidationError(
        `End time (${endTime}) exceeds source duration (${Math.floor(sourceDuration)} seconds).`
      );
      return;
    }

    setIsSubmitting(true);
    try {
      const payload: ClipExtractRequest = {
        source: source.trim(),
        start_time: startTime.trim(),
        end_time: endTime.trim(),
        mode,
        output_format: outputFormat,
        resolution: resolution.trim() || undefined,
      };

      const resp = await api.createClipJob(payload);
      setSubmitResult(resp);
    } catch (err: any) {
      const msg = err instanceof ApiError ? err.detail : err.message || 'Failed to submit clip job';
      setValidationError(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto space-y-5">
      <div className="mf-panel-pad">
        <h2 className="font-display text-lg font-bold text-ink-900 flex items-center gap-2">
          <Scissors className="w-5 h-5 text-brand-600" />
          Extract video clip
        </h2>
        <p className="text-sm text-ink-500 mt-1">
          Submit an asynchronous media processing job to extract a frame-accurate clip segment.
        </p>
      </div>

      {submitResult && (
        <div className="p-5 rounded-2xl bg-emerald-50 border border-emerald-100 text-emerald-800 space-y-3">
          <div className="flex items-center gap-3">
            <CheckCircle2 className="w-6 h-6 text-emerald-600 shrink-0" />
            <div>
              <div className="font-semibold text-sm">Clip job accepted (HTTP 202)</div>
              <div className="text-xs text-emerald-700 font-mono mt-0.5">
                Job ID: {submitResult.job_id} • Status: {submitResult.status}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-3 pt-2 border-t border-emerald-200">
            <button
              onClick={() => {
                onViewJob(submitResult.job_id);
                onNavigate('jobs');
              }}
              className="mf-btn-primary"
            >
              <span>Track job in background jobs</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
            <button onClick={() => setSubmitResult(null)} className="mf-btn-ghost text-xs">
              Dismiss
            </button>
          </div>
        </div>
      )}

      {validationError && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-100 flex items-start gap-3 text-rose-700 text-sm">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <span className="font-semibold">Validation error: </span>
            {validationError}
          </div>
        </div>
      )}

      <form onSubmit={handleValidateAndSubmit} className="mf-panel-pad space-y-5">
        {/* Source Media Picker */}
        <div>
          <label className="mf-label">Source video</label>

          {availableMedia.length > 0 && (
            <div className="mb-2">
              <select
                value={source}
                onChange={(e) => handleSelectMedia(e.target.value)}
                className="mf-select text-sm"
              >
                <option value="">-- Choose from your Library or enter below --</option>
                {availableMedia.map((m) => (
                  <option key={m.id} value={m.sourceRef}>
                    {m.name} {m.duration > 0 ? `(${Math.round(m.duration)}s)` : ''}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="flex items-center gap-2">
            <input
              type="text"
              required
              value={source}
              onChange={(e) => {
                setSource(e.target.value);
                const found = availableMedia.find((m) => m.sourceRef === e.target.value || m.id === e.target.value);
                if (found) setSourceDuration(found.duration);
              }}
              placeholder="Source path, library ID, or direct URL..."
              className="mf-input flex-1 font-mono text-[13px]"
            />
            <button type="button" onClick={() => onNavigate('media')} className="mf-btn-secondary shrink-0">
              Browse library
            </button>
          </div>

          {sourceDuration > 0 && (
            <div className="mt-1 text-[11px] text-ink-500">
              Source duration: <span className="font-semibold text-brand-700">{Math.floor(sourceDuration)}s</span>
            </div>
          )}
        </div>

        {/* Start and End Times */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="mf-label">Start time (HH:MM:SS or sec)</label>
            <div className="relative">
              <Clock className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
              <input
                type="text"
                required
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                placeholder="00:00:00"
                className="mf-input pl-9 font-mono text-[13px]"
              />
            </div>
          </div>

          <div>
            <label className="mf-label">End time (HH:MM:SS or sec)</label>
            <div className="relative">
              <Clock className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
              <input
                type="text"
                required
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                placeholder="00:01:30"
                className="mf-input pl-9 font-mono text-[13px]"
              />
            </div>
          </div>
        </div>

        {/* Cut Mode Toggle */}
        <div>
          <label className="mf-label">Extraction precision mode</label>
          <div className="grid grid-cols-2 gap-3">
            <div
              onClick={() => setMode('precise')}
              className={`p-3.5 rounded-xl border cursor-pointer transition-all ${
                mode === 'precise'
                  ? 'bg-brand-50 border-brand-300 text-ink-900'
                  : 'bg-white border-ink-200 text-ink-600 hover:border-ink-300'
              }`}
            >
              <div className="flex items-center justify-between mb-1">
                <span className="font-semibold text-xs">Precise mode (default)</span>
                <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 font-medium">
                  Accurate
                </span>
              </div>
              <p className="text-[11px] text-ink-500">
                Full re-encode cut. Guarantees frame-accurate cuts at exact millisecond boundaries.
              </p>
            </div>

            <div
              onClick={() => setMode('fast')}
              className={`p-3.5 rounded-xl border cursor-pointer transition-all ${
                mode === 'fast'
                  ? 'bg-brand-50 border-brand-300 text-ink-900'
                  : 'bg-white border-ink-200 text-ink-600 hover:border-ink-300'
              }`}
            >
              <div className="flex items-center justify-between mb-1">
                <span className="font-semibold text-xs">Fast mode</span>
                <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-violet-50 text-violet-700 border border-violet-200 font-medium">
                  Instant
                </span>
              </div>
              <p className="text-[11px] text-ink-500">
                Stream copy without re-encoding. Cuts occur on nearest I-frame keyframes.
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-ink-100">
          <div>
            <label className="mf-label">Output container format</label>
            <select
              value={outputFormat}
              onChange={(e) => setOutputFormat(e.target.value as 'mp4' | 'mkv' | 'webm')}
              className="mf-select text-sm"
            >
              <option value="mp4">MP4 (H.264 / AAC - Universal)</option>
              <option value="mkv">MKV (Matroska)</option>
              <option value="webm">WebM (VP9 / Opus)</option>
            </select>
          </div>

          <div>
            <label className="mf-label">Resolution (optional)</label>
            <input
              type="text"
              value={resolution}
              onChange={(e) => setResolution(e.target.value)}
              placeholder="e.g. 1920x1080 or leave blank"
              className="mf-input font-mono text-[13px]"
            />
          </div>
        </div>

        <button type="submit" disabled={isSubmitting} className="mf-btn-primary w-full justify-center">
          {isSubmitting ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Submitting job to background worker…</span>
            </>
          ) : (
            <>
              <Scissors className="w-4 h-4" />
              <span>Submit asynchronous clip job</span>
            </>
          )}
        </button>
      </form>
    </div>
  );
};
