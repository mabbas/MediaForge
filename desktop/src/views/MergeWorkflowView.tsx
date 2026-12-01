import React, { useEffect, useState } from 'react';
import { api, ApiError } from '../api/client';
import { MediaArtifact, MergeRequest, JobSubmitResponse } from '../types';
import { NavView } from '../components/Layout';
import {
  Layers,
  ArrowUp,
  ArrowDown,
  Trash2,
  Plus,
  CheckCircle2,
  AlertCircle,
  Clock,
  ArrowRight,
  Loader2,
} from 'lucide-react';

interface MergeWorkflowViewProps {
  initialSelectedClipIds?: string[];
  onNavigate: (view: NavView) => void;
  onViewJob: (jobId: string) => void;
}

interface MergeItem {
  id: string;
  sourceRef: string;
  filename: string;
  duration: number;
}

export const MergeWorkflowView: React.FC<MergeWorkflowViewProps> = ({
  initialSelectedClipIds = [],
  onNavigate,
  onViewJob,
}) => {
  const [availableClips, setAvailableClips] = useState<MediaArtifact[]>([]);
  const [selectedClips, setSelectedClips] = useState<MergeItem[]>([]);
  const [outputFormat, setOutputFormat] = useState<'mp4' | 'mkv' | 'webm'>('mp4');
  const [mode, setMode] = useState<'auto' | 'concat' | 'reencode'>('auto');
  const [resolution, setResolution] = useState('');
  const [isLoadingMedia, setIsLoadingMedia] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [submitResult, setSubmitResult] = useState<JobSubmitResponse | null>(null);
  const [selectedToAdd, setSelectedToAdd] = useState<string>('');

  // Load available clip artifacts from backend
  useEffect(() => {
    async function fetchClips() {
      setIsLoadingMedia(true);
      try {
        const res = await api.listArtifacts({ artifact_type: 'clip', status: 'ready', limit: 50 });
        setAvailableClips(res.items);

        // Populate initial selection if provided
        if (initialSelectedClipIds.length > 0) {
          const matched = res.items
            .filter((art) => initialSelectedClipIds.includes(art.id))
            .map((art) => ({
              id: art.id,
              sourceRef: art.storage_path || art.id,
              filename: art.filename,
              duration: art.duration_seconds || 0,
            }));
          if (matched.length > 0) {
            setSelectedClips(matched);
          }
        }
      } catch (err: any) {
        console.error('Failed to load clip artifacts:', err);
      } finally {
        setIsLoadingMedia(false);
      }
    }

    fetchClips();
  }, [initialSelectedClipIds]);

  const handleAddClip = () => {
    if (!selectedToAdd) return;
    const found = availableClips.find((c) => c.id === selectedToAdd);
    if (!found) return;

    if (selectedClips.some((c) => c.id === found.id)) {
      alert('This clip is already in the merge queue.');
      return;
    }

    setSelectedClips((prev) => [
      ...prev,
      {
        id: found.id,
        sourceRef: found.storage_path || found.id,
        filename: found.filename,
        duration: found.duration_seconds || 0,
      },
    ]);
    setSelectedToAdd('');
  };

  const handleMoveUp = (index: number) => {
    if (index <= 0) return;
    setSelectedClips((prev) => {
      const next = [...prev];
      const temp = next[index - 1];
      next[index - 1] = next[index];
      next[index] = temp;
      return next;
    });
  };

  const handleMoveDown = (index: number) => {
    if (index >= selectedClips.length - 1) return;
    setSelectedClips((prev) => {
      const next = [...prev];
      const temp = next[index + 1];
      next[index + 1] = next[index];
      next[index] = temp;
      return next;
    });
  };

  const handleRemove = (index: number) => {
    setSelectedClips((prev) => prev.filter((_, i) => i !== index));
  };

  const totalDuration = selectedClips.reduce((acc, c) => acc + c.duration, 0);

  const handleSubmitMerge = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSubmitResult(null);

    if (selectedClips.length < 2) {
      setErrorMessage('At least two clips are required to perform a video merge.');
      return;
    }
    if (selectedClips.length > 20) {
      setErrorMessage('A maximum of 20 clips can be merged in one request.');
      return;
    }

    setIsSubmitting(true);
    try {
      const payload: MergeRequest = {
        clips: selectedClips.map((c) => c.sourceRef),
        output_format: outputFormat,
        mode,
        resolution: resolution.trim() || undefined,
      };

      const res = await api.createMergeJob(payload);
      setSubmitResult(res);
    } catch (err: any) {
      const msg = err instanceof ApiError ? err.detail : err.message || 'Failed to submit merge job';
      setErrorMessage(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-5">
      <div className="mf-panel-pad">
        <h2 className="font-display text-lg font-bold text-ink-900 flex items-center gap-2">
          <Layers className="w-5 h-5 text-brand-600" />
          Merge video clips
        </h2>
        <p className="text-sm text-ink-500 mt-1">
          Combine multiple extracted video clips into a single contiguous sequence with reordering and mode controls.
        </p>
      </div>

      {submitResult && (
        <div className="p-5 rounded-2xl bg-emerald-50 border border-emerald-100 text-emerald-800 space-y-3">
          <div className="flex items-center gap-3">
            <CheckCircle2 className="w-6 h-6 text-emerald-600 shrink-0" />
            <div>
              <div className="font-semibold text-sm">Merge job enqueued (HTTP 202)</div>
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
              <span>Track merge in background jobs</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
            <button onClick={() => setSubmitResult(null)} className="mf-btn-ghost text-xs">
              Dismiss
            </button>
          </div>
        </div>
      )}

      {errorMessage && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-100 flex items-start gap-3 text-rose-700 text-sm">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <span className="font-semibold">Validation error: </span>
            {errorMessage}
          </div>
        </div>
      )}

      <div className="mf-panel-pad space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-bold uppercase tracking-[0.08em] text-ink-600">Select clips to sequence</h3>
          <span className="text-xs text-ink-500">{availableClips.length} available library clips</span>
        </div>

        <div className="flex items-center gap-3">
          <select
            value={selectedToAdd}
            onChange={(e) => setSelectedToAdd(e.target.value)}
            disabled={isLoadingMedia || availableClips.length === 0}
            className="mf-select flex-1 text-sm"
          >
            <option value="">-- Choose a clip from your library --</option>
            {availableClips.map((clip) => (
              <option key={clip.id} value={clip.id}>
                {clip.filename} ({Math.round(clip.duration_seconds)}s)
              </option>
            ))}
          </select>

          <button type="button" onClick={handleAddClip} disabled={!selectedToAdd} className="mf-btn-primary shrink-0">
            <Plus className="w-3.5 h-3.5" />
            Add to merge
          </button>
        </div>
      </div>

      <div className="mf-panel overflow-hidden">
        <div className="px-5 py-3.5 border-b border-ink-100 bg-ink-50/70 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <h3 className="text-xs font-bold uppercase tracking-[0.08em] text-ink-600">Merge sequence</h3>
            <span className="text-xs text-brand-700 font-medium">({selectedClips.length} clips selected)</span>
          </div>

          <div className="flex items-center gap-2 text-xs text-ink-500">
            <Clock className="w-3.5 h-3.5" />
            <span>
              Estimated duration:{' '}
              <span className="font-semibold text-ink-800">
                {Math.floor(totalDuration / 60)}:{(Math.floor(totalDuration % 60)).toString().padStart(2, '0')}
              </span>
            </span>
          </div>
        </div>

        {selectedClips.length === 0 ? (
          <div className="text-center py-12 text-ink-400 text-sm">
            No clips added yet. Select at least 2 clips from the dropdown above or from the media library.
          </div>
        ) : (
          <div className="divide-y divide-ink-100">
            {selectedClips.map((clip, index) => (
              <div
                key={`${clip.id}-${index}`}
                className="px-4 py-3 flex items-center justify-between hover:bg-ink-50/80 transition-colors"
              >
                <div className="flex items-center gap-3 max-w-md">
                  <div className="w-6 h-6 rounded-md bg-brand-50 text-brand-700 border border-brand-200 flex items-center justify-center font-bold text-xs shrink-0">
                    {index + 1}
                  </div>
                  <div className="truncate">
                    <div className="font-semibold text-ink-900 text-sm truncate">{clip.filename}</div>
                    <div className="text-[11px] text-ink-400 font-mono">ID: {clip.id}</div>
                  </div>
                </div>

                <div className="flex items-center gap-4">
                  <span className="text-xs text-ink-600 font-mono">
                    {Math.floor(clip.duration / 60)}:{(Math.floor(clip.duration % 60)).toString().padStart(2, '0')}
                  </span>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleMoveUp(index)}
                      disabled={index === 0}
                      className="p-1.5 rounded-lg bg-ink-50 hover:bg-ink-100 disabled:opacity-30 text-ink-500 border border-ink-200"
                      title="Move Up"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleMoveDown(index)}
                      disabled={index === selectedClips.length - 1}
                      className="p-1.5 rounded-lg bg-ink-50 hover:bg-ink-100 disabled:opacity-30 text-ink-500 border border-ink-200"
                      title="Move Down"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemove(index)}
                      className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200"
                      title="Remove Clip"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <form onSubmit={handleSubmitMerge} className="mf-panel-pad space-y-5">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="mf-label">Output container</label>
            <select
              value={outputFormat}
              onChange={(e) => setOutputFormat(e.target.value as any)}
              className="mf-select text-sm"
            >
              <option value="mp4">MP4 (H.264 / AAC)</option>
              <option value="mkv">MKV (Matroska)</option>
              <option value="webm">WebM (VP9 / Opus)</option>
            </select>
          </div>

          <div>
            <label className="mf-label">Merge mode</label>
            <select
              value={mode}
              onChange={(e) => setMode(e.target.value as any)}
              className="mf-select text-sm"
            >
              <option value="auto">Auto (Smart Detect)</option>
              <option value="concat">Concat Protocol (Fast, Same Codecs)</option>
              <option value="reencode">Full Re-encode (Safe, Any Codecs)</option>
            </select>
          </div>

          <div>
            <label className="mf-label">Target resolution (optional)</label>
            <input
              type="text"
              value={resolution}
              onChange={(e) => setResolution(e.target.value)}
              placeholder="e.g. 1920x1080"
              className="mf-input font-mono text-[13px]"
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={isSubmitting || selectedClips.length < 2}
          className="mf-btn-primary w-full justify-center"
        >
          {isSubmitting ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Submitting merge job to background worker…</span>
            </>
          ) : (
            <>
              <Layers className="w-4 h-4" />
              <span>Submit asynchronous merge job</span>
            </>
          )}
        </button>
      </form>
    </div>
  );
};
