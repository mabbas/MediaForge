import React, { useEffect, useState } from 'react';
import { api } from '../api/client';
import { JobDetail } from '../types';
import { StatusBadge } from '../components/StatusBadge';
import { VideoPlayerModal } from '../components/VideoPlayerModal';
import { useAuth } from '../context/AuthContext';
import {
  ListTodo,
  RefreshCw,
  XCircle,
  Play,
  AlertCircle,
  Info,
  Layers,
  Scissors,
} from 'lucide-react';

interface JobsViewProps {
  highlightJobId?: string;
}

export const JobsView: React.FC<JobsViewProps> = ({ highlightJobId }) => {
  const { user } = useAuth();
  const [jobs, setJobs] = useState<JobDetail[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [selectedJob, setSelectedJob] = useState<JobDetail | null>(null);
  const [operationFilter, setOperationFilter] = useState<'all' | 'clip_extract' | 'merge'>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [cancellingJobId, setCancellingJobId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Player state for succeeded jobs
  const [playerModal, setPlayerModal] = useState<{
    isOpen: boolean;
    mediaUrl: string;
    title: string;
    format: string;
    duration?: number;
    mediaKey?: string;
  }>({
    isOpen: false,
    mediaUrl: '',
    title: '',
    format: '',
  });

  const loadJobs = async (silent = false) => {
    if (!silent) setIsLoading(true);
    setErrorMessage(null);
    try {
      const res = await api.listJobs({ limit: 50 });
      setJobs(res.jobs);

      // Auto-select highlightJobId if provided
      if (highlightJobId) {
        const found = res.jobs.find((j) => j.job_id === highlightJobId);
        if (found) setSelectedJob(found);
      }
    } catch (err: any) {
      if (!silent) {
        setErrorMessage(err.message || 'Failed to fetch jobs');
      }
    } finally {
      if (!silent) setIsLoading(false);
    }
  };

  useEffect(() => {
    loadJobs();

    // Poll every 3 seconds while active jobs exist
    const interval = setInterval(() => {
      loadJobs(true);
    }, 3000);

    return () => clearInterval(interval);
  }, [highlightJobId]);

  const handleCancel = async (jobId: string) => {
    if (!confirm('Are you sure you want to request cancellation for this job?')) return;
    setCancellingJobId(jobId);
    try {
      await api.cancelJob(jobId);
      await loadJobs(true);
    } catch (err: any) {
      alert(`Cancellation failed: ${err.message}`);
    } finally {
      setCancellingJobId(null);
    }
  };

  const handlePlayArtifact = async (job: JobDetail) => {
    if (!job.result_artifact || !window.mediaforge || !user) return;
    const art = job.result_artifact;
    const cache = await window.mediaforge.media.checkCache(art.id, user.tenant_id);

    if (cache.isCached && cache.mediaUrl) {
      setPlayerModal({
        isOpen: true,
        mediaUrl: cache.mediaUrl,
        title: art.filename,
        format: art.format,
        duration: art.duration_seconds,
        mediaKey: art.id,
      });
    } else {
      // Trigger download to cache first
      try {
        const res = await window.mediaforge.media.download({
          artifactId: art.id,
          downloadUrl: api.getArtifactDownloadUrl(art.id),
          filename: art.filename,
          tenantId: user.tenant_id,
          expectedSha256: art.sha256_checksum || undefined,
        });
        if (res.success) {
          setPlayerModal({
            isOpen: true,
            mediaUrl: res.mediaUrl,
            title: art.filename,
            format: art.format,
            duration: art.duration_seconds,
            mediaKey: art.id,
          });
        }
      } catch (err: any) {
        alert(`Download failed: ${err.message}`);
      }
    }
  };

  const filteredJobs = jobs.filter((j) => {
    if (operationFilter !== 'all' && j.operation_type !== operationFilter) {
      return false;
    }
    if (statusFilter !== 'all' && j.status !== statusFilter) {
      return false;
    }
    return true;
  });

  return (
    <div className="space-y-5 max-w-6xl mx-auto">
      <div className="mf-panel-pad flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-lg font-bold text-ink-900 flex items-center gap-2">
            <ListTodo className="w-5 h-5 text-brand-600" />
            Background jobs
          </h2>
          <p className="text-sm text-ink-500 mt-1">
            Durable work items with worker fencing, lease heartbeat, and live progress tracking.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 w-full md:w-auto justify-end">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="mf-select text-sm py-2"
          >
            <option value="all">All statuses</option>
            <option value="queued">Queued</option>
            <option value="running">Running</option>
            <option value="succeeded">Succeeded</option>
            <option value="failed">Failed</option>
            <option value="cancelled">Cancelled</option>
          </select>

          <div className="flex items-center gap-1 bg-ink-50 p-1 rounded-lg border border-ink-200 text-xs">
            {(['all', 'clip_extract', 'merge'] as const).map((op) => (
              <button
                key={op}
                onClick={() => setOperationFilter(op)}
                className={`px-2.5 py-1 rounded-md font-medium capitalize transition-colors ${
                  operationFilter === op
                    ? 'bg-white text-brand-700 border border-brand-200 shadow-sm'
                    : 'text-ink-500 hover:text-ink-800'
                }`}
              >
                {op === 'all' ? 'All ops' : op === 'clip_extract' ? 'Clips' : 'Merges'}
              </button>
            ))}
          </div>

          <button onClick={() => loadJobs(false)} disabled={isLoading} className="mf-btn-secondary shrink-0">
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {errorMessage && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-100 flex items-start gap-3 text-rose-700 text-sm">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Jobs Table */}
      {filteredJobs.length === 0 ? (
        <div className="mf-panel text-center py-14">
          <ListTodo className="w-12 h-12 text-ink-300 mx-auto mb-3" />
          <h3 className="text-base font-semibold text-ink-800">No background jobs found</h3>
          <p className="text-sm text-ink-500 mt-1 max-w-sm mx-auto">
            No media processing jobs match your filter.
          </p>
        </div>
      ) : (
        <div className="mf-panel overflow-hidden">
          <div className="px-5 py-3.5 border-b border-ink-100 bg-ink-50/70 flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-[0.08em] text-ink-600">Job queue</h3>
            <span className="text-xs text-ink-500 font-semibold">{filteredJobs.length} jobs</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-white border-b border-ink-100 text-[11px] uppercase tracking-wide text-ink-400 font-semibold">
                <tr>
                  <th className="px-4 py-3">Job ID</th>
                  <th className="px-4 py-3">Operation</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Progress</th>
                  <th className="px-4 py-3">Attempts</th>
                  <th className="px-4 py-3">Created</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-100">
                {filteredJobs.map((job) => {
                  const isHighlighted = job.job_id === highlightJobId;
                  const canCancel = ['queued', 'running'].includes(job.status) && !job.cancellation_requested;
                  const isCancelling = cancellingJobId === job.job_id;

                  return (
                    <tr
                      key={job.job_id}
                      onClick={() => setSelectedJob(job)}
                      className={`hover:bg-ink-50/80 cursor-pointer transition-colors ${
                        isHighlighted ? 'bg-brand-50/60' : ''
                      }`}
                    >
                      <td className="px-4 py-3.5">
                        <div className="font-mono text-ink-700 font-medium truncate max-w-[150px]">
                          {job.job_id}
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-ink-50 text-ink-600 border border-ink-200 uppercase flex items-center gap-1 w-max">
                          {job.operation_type === 'clip_extract' ? (
                            <Scissors className="w-3 h-3 text-brand-600" />
                          ) : (
                            <Layers className="w-3 h-3 text-brand-600" />
                          )}
                          <span>{job.operation_type === 'clip_extract' ? 'Clip' : 'Merge'}</span>
                        </span>
                      </td>
                      <td className="px-4 py-3.5">
                        <StatusBadge status={job.status} />
                        {job.cancellation_requested && (
                          <span className="ml-1.5 text-[10px] text-amber-600 italic">(Cancelling)</span>
                        )}
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="w-28">
                          <div className="flex justify-between text-[11px] text-ink-500 mb-1">
                            <span>{Math.round(job.progress_percent)}%</span>
                          </div>
                          <div className="w-full bg-ink-100 h-1.5 rounded-full overflow-hidden">
                            <div
                              className={`h-full transition-all duration-300 ${
                                job.status === 'succeeded'
                                  ? 'bg-emerald-500'
                                  : job.status === 'failed'
                                  ? 'bg-rose-500'
                                  : 'bg-brand-500'
                              }`}
                              style={{ width: `${Math.max(job.progress_percent, job.status === 'succeeded' ? 100 : 0)}%` }}
                            />
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-ink-600">
                        {job.attempt_count} / {job.max_attempts}
                      </td>
                      <td className="px-4 py-3.5 text-ink-500 font-mono text-[11px]">
                        {new Date(job.created_at).toLocaleTimeString()}
                      </td>
                      <td className="px-4 py-3.5 text-right space-x-1.5" onClick={(e) => e.stopPropagation()}>
                        {job.status === 'succeeded' && job.result_artifact && (
                          <button
                            onClick={() => handlePlayArtifact(job)}
                            className="mf-chip border-emerald-200 bg-emerald-50 text-emerald-700"
                          >
                            <Play className="w-3 h-3 fill-emerald-600" />
                            Play result
                          </button>
                        )}

                        {canCancel && (
                          <button
                            onClick={() => handleCancel(job.job_id)}
                            disabled={isCancelling}
                            className="mf-chip border-rose-200 bg-rose-50 text-rose-700"
                          >
                            <XCircle className="w-3 h-3" />
                            <span>{isCancelling ? 'Cancelling…' : 'Cancel'}</span>
                          </button>
                        )}

                        <button
                          onClick={() => setSelectedJob(job)}
                          className="mf-chip border-ink-200 bg-white text-ink-700"
                          title="View Details"
                        >
                          <Info className="w-3 h-3" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Job Details Modal */}
      {selectedJob && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-ink-900/40 backdrop-blur-sm p-4">
          <div className="w-full max-w-2xl mf-panel rounded-2xl overflow-hidden shadow-2xl p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-ink-100 pb-3">
              <div>
                <h3 className="font-display text-base font-bold text-ink-900">Job details</h3>
                <p className="text-xs text-ink-500 font-mono mt-0.5">{selectedJob.job_id}</p>
              </div>
              <button onClick={() => setSelectedJob(null)} className="mf-btn-secondary text-xs py-1.5">
                Close
              </button>
            </div>

            <div className="grid grid-cols-2 gap-4 text-sm">
              <div>
                <span className="mf-label">Operation</span>
                <div className="font-semibold text-ink-800 uppercase">{selectedJob.operation_type}</div>
              </div>
              <div>
                <span className="mf-label">Status</span>
                <div className="mt-0.5">
                  <StatusBadge status={selectedJob.status} />
                </div>
              </div>
              <div>
                <span className="mf-label">Progress</span>
                <div className="font-semibold text-ink-800">{selectedJob.progress_percent}%</div>
              </div>
              <div>
                <span className="mf-label">Attempts / max</span>
                <div className="font-semibold text-ink-800">
                  {selectedJob.attempt_count} / {selectedJob.max_attempts}
                </div>
              </div>
              <div>
                <span className="mf-label">Assigned worker</span>
                <div className="font-mono text-ink-700 truncate">
                  {selectedJob.claimed_by || 'Unclaimed / finished'}
                </div>
              </div>
              <div>
                <span className="mf-label">Created at</span>
                <div className="font-mono text-ink-700">
                  {new Date(selectedJob.created_at).toLocaleString()}
                </div>
              </div>
            </div>

            {selectedJob.error_message && (
              <div className="p-3 bg-rose-50 border border-rose-100 rounded-xl text-rose-700 text-sm">
                <span className="font-semibold">Error: </span>
                {selectedJob.error_message}
              </div>
            )}

            {selectedJob.result_artifact && (
              <div className="p-3 bg-emerald-50 border border-emerald-100 rounded-xl text-sm space-y-1">
                <div className="font-semibold text-emerald-800">Result artifact created</div>
                <div className="text-ink-700">Filename: {selectedJob.result_artifact.filename}</div>
                <div className="text-ink-500 font-mono text-[11px]">ID: {selectedJob.result_artifact.id}</div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Video Player Modal */}
      <VideoPlayerModal
        isOpen={playerModal.isOpen}
        onClose={() => setPlayerModal((prev) => ({ ...prev, isOpen: false }))}
        mediaUrl={playerModal.mediaUrl}
        title={playerModal.title}
        format={playerModal.format}
        duration={playerModal.duration}
        mediaKey={playerModal.mediaKey}
      />
    </div>
  );
};
