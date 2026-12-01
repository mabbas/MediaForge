import React, { useEffect, useState } from 'react';
import { api, ApiError } from '../api/client';
import { DownloadJob, SubmitDownloadRequest } from '../types';
import { StatusBadge } from '../components/StatusBadge';
import { NavView } from '../components/Layout';
import {
  Download,
  Play,
  Pause,
  XCircle,
  ArrowUp,
  ArrowDown,
  RefreshCw,
  PlusCircle,
  AlertCircle,
  CheckCircle2,
  Film,
  Loader2,
} from 'lucide-react';

interface DownloadsViewProps {
  onNavigate: (view: NavView) => void;
  onSelectForClip?: (sourcePath: string, duration?: number) => void;
}

export const DownloadsView: React.FC<DownloadsViewProps> = ({ onNavigate, onSelectForClip }) => {
  const [downloads, setDownloads] = useState<DownloadJob[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [url, setUrl] = useState('');
  const [quality, setQuality] = useState<'best' | '1080p' | '720p' | '480p' | 'audio'>('1080p');
  const [mode, setMode] = useState<'video' | 'audio'>('video');
  const [priority, setPriority] = useState<'high' | 'normal' | 'low'>('normal');
  const [startImmediately, setStartImmediately] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [actionInProgress, setActionInProgress] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const loadDownloads = async (silent = false) => {
    if (!silent) setIsLoading(true);
    setErrorMessage(null);
    try {
      const res = await api.listDownloads();
      setDownloads(res.jobs || []);
    } catch (err: any) {
      if (!silent) {
        setErrorMessage(err.message || 'Failed to fetch downloads');
      }
    } finally {
      if (!silent) setIsLoading(false);
    }
  };

  useEffect(() => {
    loadDownloads();
    const interval = setInterval(() => {
      loadDownloads(true);
    }, 3000);
    return () => clearInterval(interval);
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!url.trim()) return;

    setIsSubmitting(true);
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      const req: SubmitDownloadRequest = {
        url: url.trim(),
        quality,
        mode,
        priority,
        start: startImmediately,
      };

      const res = await api.submitDownload(req);
      const serverJobId = res.job?.job_id || res.job?.id || 'queued';
      setSuccessMessage(`Download queued successfully! Job ID: ${serverJobId}`);
      setUrl('');
      await loadDownloads(true);
    } catch (err: any) {
      const msg = err instanceof ApiError ? err.detail : err.message || 'Failed to submit download';
      setErrorMessage(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleStart = async (jobId: string) => {
    setActionInProgress(jobId);
    try {
      await api.startDownload(jobId);
      await loadDownloads(true);
    } catch (err: any) {
      alert(`Start failed: ${err.message}`);
    } finally {
      setActionInProgress(null);
    }
  };

  const handlePause = async (jobId: string) => {
    setActionInProgress(jobId);
    try {
      await api.pauseDownload(jobId);
      await loadDownloads(true);
    } catch (err: any) {
      alert(`Pause failed: ${err.message}`);
    } finally {
      setActionInProgress(null);
    }
  };

  const handleResume = async (jobId: string) => {
    setActionInProgress(jobId);
    try {
      await api.resumeDownload(jobId);
      await loadDownloads(true);
    } catch (err: any) {
      alert(`Resume failed: ${err.message}`);
    } finally {
      setActionInProgress(null);
    }
  };

  const handleCancel = async (jobId: string) => {
    if (!confirm('Cancel this download job?')) return;
    setActionInProgress(jobId);
    try {
      await api.cancelDownload(jobId);
      await loadDownloads(true);
    } catch (err: any) {
      alert(`Cancellation failed: ${err.message}`);
    } finally {
      setActionInProgress(null);
    }
  };

  const handleMoveUp = async (jobId: string) => {
    try {
      await api.moveDownloadUp(jobId);
      await loadDownloads(true);
    } catch (err: any) {
      alert(`Move up failed: ${err.message}`);
    }
  };

  const handleMoveDown = async (jobId: string) => {
    try {
      await api.moveDownloadDown(jobId);
      await loadDownloads(true);
    } catch (err: any) {
      alert(`Move down failed: ${err.message}`);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-[16px] font-semibold text-ink-900 flex items-center gap-2">
            <Download className="w-4 h-4 text-brand-600" />
            Download management
          </h2>
          <p className="mf-meta mt-1">
            Enqueue media, control priority, and monitor live progress.
          </p>
        </div>
        <button onClick={() => loadDownloads(false)} disabled={isLoading} className="mf-btn-secondary shrink-0">
          <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {errorMessage && (
        <div className="mf-alert-danger flex items-start gap-2 text-[12.5px]">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMessage}</span>
        </div>
      )}

      {successMessage && (
        <div className="mf-alert-ok flex items-center justify-between text-[12.5px]">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{successMessage}</span>
          </div>
          <button onClick={() => setSuccessMessage(null)} className="mf-btn-ghost h-7">
            Dismiss
          </button>
        </div>
      )}

      <div className="mf-panel-pad space-y-3.5">
        <div className="flex items-center gap-2 mf-section-title">
          <PlusCircle className="w-4 h-4 text-brand-600" />
          New video download
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="mf-label">Media URL</label>
            <input
              type="text"
              inputMode="url"
              autoComplete="off"
              spellCheck={false}
              required
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              onPaste={(e) => {
                const pasted = e.clipboardData.getData('text');
                if (pasted) {
                  e.preventDefault();
                  setUrl(pasted.trim());
                }
              }}
              placeholder="https://www.youtube.com/watch?v=..."
              className="mf-input font-mono text-[13px]"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <div>
              <label className="mf-label">Quality</label>
              <select value={quality} onChange={(e) => setQuality(e.target.value as any)} className="mf-select">
                <option value="best">Best available</option>
                <option value="1080p">1080p Full HD</option>
                <option value="720p">720p HD</option>
                <option value="480p">480p SD</option>
                <option value="audio">Audio only (MP3)</option>
              </select>
            </div>
            <div>
              <label className="mf-label">Mode</label>
              <select value={mode} onChange={(e) => setMode(e.target.value as any)} className="mf-select">
                <option value="video">Video + audio</option>
                <option value="audio">Audio only</option>
              </select>
            </div>
            <div>
              <label className="mf-label">Priority</label>
              <select value={priority} onChange={(e) => setPriority(e.target.value as any)} className="mf-select">
                <option value="normal">Normal</option>
                <option value="high">High</option>
                <option value="low">Low</option>
              </select>
            </div>
            <div className="flex items-end pb-1">
              <label className="flex items-center gap-2 cursor-pointer text-sm text-ink-700">
                <input
                  type="checkbox"
                  checked={startImmediately}
                  onChange={(e) => setStartImmediately(e.target.checked)}
                  className="rounded border-ink-300 text-brand-600 focus:ring-brand-500"
                />
                Start immediately
              </label>
            </div>
          </div>

          <button type="submit" disabled={isSubmitting} className="mf-btn-primary">
            {isSubmitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Submitting…
              </>
            ) : (
              <>
                <Download className="w-4 h-4" />
                Enqueue download
              </>
            )}
          </button>
        </form>
      </div>

      <div className="mf-panel overflow-hidden">
        <div className="px-4 py-3 border-b border-ink-200 flex items-center justify-between">
          <h3 className="mf-section-title">Active queue & downloads</h3>
          <span className="mf-meta font-semibold">{downloads.length} total</span>
        </div>

        {downloads.length === 0 ? (
          <div className="text-center py-12 text-ink-400 text-[13px]">
            No active or past downloads. Submit a URL above to start.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="mf-table">
              <thead>
                <tr>
                  <th>Title / source</th>
                  <th>Status</th>
                  <th>Progress</th>
                  <th>Size / format</th>
                  <th>Queue</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {downloads.map((job) => {
                  const isAction = actionInProgress === job.id;
                  const isFinished = ['completed', 'finished'].includes(job.status);
                  const isDeferred = job.status === 'deferred';
                  const isPaused = job.status === 'paused';
                  const isActive = ['downloading', 'processing', 'active'].includes(job.status);
                  const progress = Number.isFinite(job.progress) ? job.progress : 0;

                  return (
                    <tr key={job.id}>
                      <td className="max-w-xs">
                        <div className="font-semibold text-ink-900 truncate">{job.title || job.url}</div>
                        <div className="text-[11px] text-ink-400 font-mono mt-0.5 truncate max-w-xs">{job.url}</div>
                      </td>
                      <td>
                        <StatusBadge status={job.status} />
                      </td>
                      <td>
                        <div className="w-28">
                          <div className="text-[11px] text-ink-500 mb-1">{Math.round(progress)}%</div>
                          <div className="mf-progress">
                            <span style={{ width: `${Math.max(progress, isFinished ? 100 : 0)}%` }} />
                          </div>
                        </div>
                      </td>
                      <td className="text-ink-600">
                        <div>{job.file_size_human || 'Pending'}</div>
                        <div className="text-[10px] uppercase font-semibold text-ink-400">{job.format || 'mp4'}</div>
                      </td>
                      <td>
                        <div className="flex items-center gap-1">
                          <button
                            onClick={() => handleMoveUp(job.id)}
                            className="h-7 w-7 inline-flex items-center justify-center rounded-md border border-ink-200 text-ink-500 hover:bg-ink-50"
                            title="Move up"
                          >
                            <ArrowUp className="w-3 h-3" />
                          </button>
                          <button
                            onClick={() => handleMoveDown(job.id)}
                            className="h-7 w-7 inline-flex items-center justify-center rounded-md border border-ink-200 text-ink-500 hover:bg-ink-50"
                            title="Move down"
                          >
                            <ArrowDown className="w-3 h-3" />
                          </button>
                        </div>
                      </td>
                      <td className="text-right space-x-1">
                        {isDeferred && (
                          <button onClick={() => handleStart(job.id)} disabled={isAction} className="mf-chip border-emerald-200 bg-emerald-50 text-emerald-700">
                            <Play className="w-3 h-3 fill-emerald-600" />
                            Start
                          </button>
                        )}
                        {isActive && (
                          <button onClick={() => handlePause(job.id)} disabled={isAction} className="mf-chip border-amber-200 bg-amber-50 text-amber-700">
                            <Pause className="w-3 h-3" />
                            Pause
                          </button>
                        )}
                        {isPaused && (
                          <button onClick={() => handleResume(job.id)} disabled={isAction} className="mf-chip border-emerald-200 bg-emerald-50 text-emerald-700">
                            <Play className="w-3 h-3 fill-emerald-600" />
                            Resume
                          </button>
                        )}
                        {!isFinished && (
                          <button
                            onClick={() => handleCancel(job.id)}
                            disabled={isAction}
                            className="mf-chip border-rose-200 bg-rose-50 text-rose-700"
                            title="Cancel"
                          >
                            <XCircle className="w-3 h-3" />
                          </button>
                        )}
                        {isFinished && (
                          <>
                            <button onClick={() => onNavigate('media')} className="mf-chip border-ink-200 bg-white text-ink-700">
                              <Film className="w-3 h-3 text-brand-600" />
                              Library
                            </button>
                            {onSelectForClip && (
                              <button
                                onClick={() => {
                                  onSelectForClip(`job:${job.id}`, job.duration);
                                  onNavigate('clip');
                                }}
                                className="mf-chip border-brand-200 bg-brand-50 text-brand-700"
                              >
                                Clip
                              </button>
                            )}
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
