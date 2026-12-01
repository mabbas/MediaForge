import React, { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useApiStatus } from '../context/ApiStatusContext';
import { api } from '../api/client';
import { DownloadJob } from '../types';
import { StatusBadge } from '../components/StatusBadge';
import { NavView } from '../components/Layout';
import {
  Film,
  Download,
  Scissors,
  Layers,
  FileText,
  ListTodo,
  RefreshCw,
  Plus,
  CheckCircle2,
  CalendarDays,
  Building2,
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  Settings2,
} from 'lucide-react';

interface DashboardViewProps {
  onNavigate: (view: NavView) => void;
}

type ActionFilter = 'all' | 'urgent' | 'active' | 'recent';

const Sparkline: React.FC<{ points?: number[] }> = ({ points = [8, 12, 9, 16, 14, 18, 15, 20] }) => {
  const max = Math.max(...points, 1);
  const w = 72;
  const h = 28;
  const step = w / (points.length - 1);
  const d = points
    .map((p, i) => {
      const x = i * step;
      const y = h - (p / max) * (h - 4) - 2;
      return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="opacity-90">
      <path d={d} fill="none" stroke="rgba(255,255,255,0.85)" strokeWidth="1.75" strokeLinecap="round" />
    </svg>
  );
};

export const DashboardView: React.FC<DashboardViewProps> = ({ onNavigate }) => {
  const { user } = useAuth();
  const { status, version } = useApiStatus();
  const [stats, setStats] = useState({ artifactsCount: 0, jobsCount: 0, downloadsCount: 0 });
  const [downloads, setDownloads] = useState<DownloadJob[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [filter, setFilter] = useState<ActionFilter>('all');

  const fetchStats = async () => {
    setIsLoading(true);
    try {
      const [artifactsRes, jobsRes, downloadsRes] = await Promise.allSettled([
        api.listArtifacts({ limit: 1 }),
        api.listJobs({ limit: 1 }),
        api.listDownloads(),
      ]);
      const dlJobs = downloadsRes.status === 'fulfilled' ? downloadsRes.value.jobs || [] : [];
      setDownloads(dlJobs);
      setStats({
        artifactsCount: artifactsRes.status === 'fulfilled' ? artifactsRes.value.total : 0,
        jobsCount: jobsRes.status === 'fulfilled' ? jobsRes.value.total : 0,
        downloadsCount: downloadsRes.status === 'fulfilled' ? downloadsRes.value.total : dlJobs.length,
      });
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchStats();
  }, []);

  const greeting = useMemo(() => {
    const hour = new Date().getHours();
    if (hour < 12) return 'Good morning';
    if (hour < 18) return 'Good afternoon';
    return 'Good evening';
  }, []);

  const displayName = user?.display_name || user?.email?.split('@')[0] || 'Operator';
  const todayLabel = new Date().toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

  const activeDownloads = downloads.filter((d) =>
    ['downloading', 'processing', 'active', 'queued', 'pending'].includes((d.status || '').toLowerCase())
  );
  const failedOrCancelled = downloads.filter((d) =>
    ['failed', 'error', 'cancelled', 'canceled', 'interrupted'].includes((d.status || '').toLowerCase())
  );
  const completed = downloads.filter((d) =>
    ['completed', 'finished', 'succeeded'].includes((d.status || '').toLowerCase())
  );

  const actionItems = useMemo(() => {
    const items: { id: string; tone: 'warn' | 'urgent' | 'info'; title: string; detail: string; cta: string; go: NavView }[] = [];
    if (status !== 'connected') {
      items.push({
        id: 'api',
        tone: 'urgent',
        title: 'API connection issue',
        detail: 'Desktop cannot reach the local MediaForge API.',
        cta: 'Open settings',
        go: 'settings',
      });
    }
    if (activeDownloads.length > 0) {
      items.push({
        id: 'active',
        tone: 'info',
        title: `${activeDownloads.length} download${activeDownloads.length === 1 ? '' : 's'} in progress`,
        detail: 'Monitor queue progress and pause or cancel if needed.',
        cta: 'View downloads',
        go: 'downloads',
      });
    }
    if (failedOrCancelled.length > 0) {
      items.push({
        id: 'failed',
        tone: 'warn',
        title: `${failedOrCancelled.length} download${failedOrCancelled.length === 1 ? '' : 's'} need attention`,
        detail: 'Cancelled or failed jobs are still listed in your queue history.',
        cta: 'Review queue',
        go: 'downloads',
      });
    }
    if (items.length === 0) {
      items.push({
        id: 'ok',
        tone: 'info',
        title: 'No urgent actions',
        detail: 'Queue is quiet. Start a download or open the media library.',
        cta: 'New download',
        go: 'downloads',
      });
    }
    return items;
  }, [status, activeDownloads.length, failedOrCancelled.length]);

  const filteredActions = actionItems.filter((item) => {
    if (filter === 'all') return true;
    if (filter === 'urgent') return item.tone === 'urgent';
    if (filter === 'active') return item.id === 'active';
    return true;
  });

  const recent = downloads.slice(0, 6);

  const kpis: { label: string; value: string | number; hint: string; delta: string; go: NavView; spark: number[] }[] = [
    {
      label: 'Media artifacts',
      value: stats.artifactsCount,
      hint: 'In library',
      delta: completed.length ? `+${completed.length} done` : 'Stable',
      go: 'media',
      spark: [4, 6, 5, 8, 7, 9, 11, Math.max(stats.artifactsCount, 1)],
    },
    {
      label: 'Downloads',
      value: stats.downloadsCount,
      hint: 'Tracked jobs',
      delta: activeDownloads.length ? `${activeDownloads.length} active` : 'Idle',
      go: 'downloads',
      spark: [10, 8, 12, 9, 14, 13, 16, Math.max(stats.downloadsCount, 1)],
    },
    {
      label: 'Background jobs',
      value: stats.jobsCount,
      hint: 'Clip / merge / transcript',
      delta: 'Queue',
      go: 'jobs',
      spark: [2, 3, 2, 4, 5, 4, 6, Math.max(stats.jobsCount, 1)],
    },
    {
      label: 'API health',
      value: status === 'connected' ? 'Live' : status === 'checking' ? '…' : 'Down',
      hint: version ? `Core v${version}` : 'FastAPI',
      delta: status === 'connected' ? 'Healthy' : 'Check',
      go: 'settings',
      spark: [12, 12, 11, 13, 12, 14, 13, 14],
    },
  ];

  const quickActions: { label: string; icon: React.ComponentType<{ className?: string }>; view: NavView }[] = [
    { label: 'Download video', icon: Download, view: 'downloads' },
    { label: 'Create clip', icon: Scissors, view: 'clip' },
    { label: 'Merge clips', icon: Layers, view: 'merge' },
    { label: 'Transcript', icon: FileText, view: 'transcripts' },
    { label: 'Open library', icon: Film, view: 'media' },
    { label: 'View jobs', icon: ListTodo, view: 'jobs' },
  ];

  const libShare = Math.min(100, stats.artifactsCount * 12 + completed.length * 8);
  const queueShare = Math.min(100, activeDownloads.length * 25 + stats.downloadsCount * 5);
  const jobShare = Math.min(100, stats.jobsCount * 15 + 10);

  return (
    <div className="space-y-4">
      {/* Operational health — Deto strip */}
      <div className="mf-health">
        <span className="font-semibold">Operational health:</span>
        <span className="inline-flex items-center gap-1">
          <CheckCircle2 className="w-3.5 h-3.5" />
          API {status === 'connected' ? 'active' : status}
        </span>
        <span className="inline-flex items-center gap-1">
          <CheckCircle2 className="w-3.5 h-3.5" />
          Downloads
        </span>
        <span className="inline-flex items-center gap-1">
          <CheckCircle2 className="w-3.5 h-3.5" />
          Media library
        </span>
        <span className="inline-flex items-center gap-1">
          <CheckCircle2 className="w-3.5 h-3.5" />
          Background jobs
        </span>
      </div>

      {/* Greeting + toolbar */}
      <div className="flex flex-col xl:flex-row xl:items-end justify-between gap-3">
        <div>
          <h2 className="font-display text-[28px] leading-tight font-bold tracking-tight text-ink-900">
            {greeting}, {displayName}
          </h2>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-ink-500">
            <span className="inline-flex items-center gap-1.5">
              <CalendarDays className="w-3.5 h-3.5 text-ink-400" />
              {todayLabel}
            </span>
            <span className="text-ink-300">·</span>
            <span className="inline-flex items-center gap-1.5">
              <Building2 className="w-3.5 h-3.5 text-ink-400" />
              Tenant {user?.tenant_id?.slice(0, 8)}…
            </span>
            <span className="text-ink-300">·</span>
            <span className="capitalize">{user?.tier} plan</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button onClick={() => onNavigate('settings')} className="mf-btn-secondary">
            <Settings2 className="w-3.5 h-3.5" />
            Customize
          </button>
          <button onClick={fetchStats} disabled={isLoading} className="mf-btn-secondary">
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button onClick={() => onNavigate('jobs')} className="mf-btn-primary">
            <BarChart3 className="w-3.5 h-3.5" />
            Job insights
          </button>
          <button onClick={() => onNavigate('media')} className="mf-btn-secondary">
            Explore library
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Quick actions */}
      <div className="flex flex-wrap gap-2">
        {quickActions.map((action) => {
          const Icon = action.icon;
          return (
            <button key={action.label} onClick={() => onNavigate(action.view)} className="mf-quick">
              <Plus className="w-3.5 h-3.5 text-brand-600" />
              <Icon className="w-3.5 h-3.5 text-ink-400" />
              {action.label}
            </button>
          );
        })}
      </div>

      {/* Exception banner */}
      {(status !== 'connected' || failedOrCancelled.length > 0) && (
        <div className="mf-alert-danger flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
            <div>
              <div className="text-[13px] font-semibold">
                {status !== 'connected'
                  ? 'Backend unavailable — downloads and library actions are blocked'
                  : `${failedOrCancelled.length} queue item${failedOrCancelled.length === 1 ? '' : 's'} need review`}
              </div>
              <div className="text-[12px] opacity-90 mt-0.5">
                Resolve connection or clear failed/cancelled jobs to keep the workspace tidy.
              </div>
            </div>
          </div>
          <button
            onClick={() => onNavigate(status !== 'connected' ? 'settings' : 'downloads')}
            className="mf-btn bg-white text-rose-700 border-rose-200 hover:bg-rose-100 shrink-0"
          >
            {status !== 'connected' ? 'Fix connection' : 'Review negative jobs'}
          </button>
        </div>
      )}

      {/* Action center */}
      <section className="mf-panel-pad space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <h3 className="mf-section-title">Action center</h3>
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['all', 'All'],
                ['urgent', 'Urgent'],
                ['active', 'Active'],
                ['recent', 'Recent'],
              ] as [ActionFilter, string][]
            ).map(([id, label]) => (
              <button
                key={id}
                onClick={() => setFilter(id)}
                className={filter === id ? 'mf-pill-active' : 'mf-pill-idle'}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {filteredActions.map((item) => (
            <div
              key={item.id}
              className={`rounded-lg border p-3 flex items-start justify-between gap-3 ${
                item.tone === 'urgent'
                  ? 'bg-rose-50 border-rose-200'
                  : item.tone === 'warn'
                    ? 'bg-amber-50 border-amber-200'
                    : 'bg-ink-50 border-ink-200'
              }`}
            >
              <div>
                <div className="text-[13px] font-semibold text-ink-900">{item.title}</div>
                <div className="text-[12px] text-ink-600 mt-0.5">{item.detail}</div>
              </div>
              <button onClick={() => onNavigate(item.go)} className="mf-btn-secondary shrink-0">
                {item.cta}
              </button>
            </div>
          ))}
        </div>
      </section>

      {/* KPI row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        {kpis.map((kpi) => (
          <button key={kpi.label} type="button" onClick={() => onNavigate(kpi.go)} className="mf-kpi group">
            <div className="relative z-10 flex flex-col h-full">
              <div className="text-[11px] font-semibold uppercase tracking-[0.1em] text-white/75">{kpi.label}</div>
              <div className="mt-2 flex items-end justify-between gap-2">
                <div className="font-display text-[30px] leading-none font-bold tracking-tight">{kpi.value}</div>
                <Sparkline points={kpi.spark} />
              </div>
              <div className="mt-auto pt-3 flex items-center justify-between text-[11.5px] text-white/85">
                <span>{kpi.hint}</span>
                <span className="font-semibold bg-white/15 px-1.5 py-0.5 rounded">{kpi.delta}</span>
              </div>
            </div>
          </button>
        ))}
      </div>

      {/* Mid grid: progress + security/backend */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
        <section className="mf-panel-pad lg:col-span-1 space-y-3.5">
          <div className="flex items-center justify-between">
            <h3 className="mf-section-title">Workload mix</h3>
            <button onClick={() => onNavigate('jobs')} className="mf-section-link">
              View report
            </button>
          </div>
          {[
            { label: 'Library coverage', value: libShare },
            { label: 'Download pressure', value: queueShare },
            { label: 'Job backlog', value: jobShare },
          ].map((row) => (
            <div key={row.label}>
              <div className="flex items-center justify-between text-[12px] mb-1">
                <span className="text-ink-600">{row.label}</span>
                <span className="font-semibold text-ink-800">{row.value}%</span>
              </div>
              <div className="mf-progress">
                <span style={{ width: `${row.value}%` }} />
              </div>
            </div>
          ))}
        </section>

        <section className="mf-panel-pad lg:col-span-1 space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="mf-section-title">Top sources</h3>
            <button onClick={() => onNavigate('downloads')} className="mf-section-link">
              View report
            </button>
          </div>
          {(recent.length ? recent : [{ id: 'empty', title: 'No downloads yet', url: '', status: 'idle' } as any])
            .slice(0, 4)
            .map((job: any, idx: number) => {
              const pct = Math.max(18, 100 - idx * 18);
              return (
                <div key={job.id || idx}>
                  <div className="flex items-center justify-between text-[12px] mb-1 gap-2">
                    <span className="truncate text-ink-700 font-medium">{job.title || job.url || 'Empty'}</span>
                    <span className="text-ink-500 shrink-0">{pct}%</span>
                  </div>
                  <div className="mf-progress">
                    <span style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
        </section>

        <section className="mf-panel-pad lg:col-span-1 space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="mf-section-title">System snapshot</h3>
            <button onClick={() => onNavigate('settings')} className="mf-section-link">
              Configure
            </button>
          </div>
          <ul className="space-y-2 text-[12.5px]">
            <li className="flex justify-between gap-2 border-b border-ink-100 pb-2">
              <span className="text-ink-500">Endpoint</span>
              <span className="font-mono text-[11px] text-ink-800 truncate max-w-[180px]">{api.getBaseUrl()}</span>
            </li>
            <li className="flex justify-between gap-2 border-b border-ink-100 pb-2">
              <span className="text-ink-500">Status</span>
              <span className={`font-semibold ${status === 'connected' ? 'text-emerald-600' : 'text-rose-600'}`}>
                {status.toUpperCase()}
              </span>
            </li>
            <li className="flex justify-between gap-2 border-b border-ink-100 pb-2">
              <span className="text-ink-500">Role / tier</span>
              <span className="font-semibold text-brand-700 capitalize">
                {user?.role} / {user?.tier}
              </span>
            </li>
            <li className="flex justify-between gap-2">
              <span className="text-ink-500">Completed downloads</span>
              <span className="font-semibold text-ink-800">{completed.length}</span>
            </li>
          </ul>
        </section>
      </div>

      {/* Recent activity table */}
      <section className="mf-panel overflow-hidden">
        <div className="px-4 py-3 border-b border-ink-200 flex items-center justify-between bg-white">
          <h3 className="mf-section-title">Recent download activity</h3>
          <button onClick={() => onNavigate('downloads')} className="mf-section-link">
            Open downloads
          </button>
        </div>
        {recent.length === 0 ? (
          <div className="px-4 py-10 text-center text-ink-400 text-[13px]">
            No activity yet. Use <span className="font-semibold text-ink-600">Download video</span> to enqueue your first job.
          </div>
        ) : (
          <table className="mf-table">
            <thead>
              <tr>
                <th>Media</th>
                <th>Status</th>
                <th>Progress</th>
                <th>Size</th>
                <th className="text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {recent.map((job) => {
                const progress = Number.isFinite(job.progress) ? job.progress : 0;
                return (
                  <tr key={job.id}>
                    <td className="max-w-[320px]">
                      <div className="font-semibold text-ink-900 truncate">{job.title || 'Untitled media'}</div>
                      <div className="text-[11px] text-ink-400 font-mono truncate">{job.url}</div>
                    </td>
                    <td>
                      <StatusBadge status={job.status} />
                    </td>
                    <td>
                      <div className="w-28">
                        <div className="text-[11px] text-ink-500 mb-1">{Math.round(progress)}%</div>
                        <div className="mf-progress">
                          <span style={{ width: `${Math.max(progress, 0)}%` }} />
                        </div>
                      </div>
                    </td>
                    <td className="text-ink-600">{job.file_size_human || '—'}</td>
                    <td className="text-right">
                      <button onClick={() => onNavigate('downloads')} className="mf-btn-ghost h-7 px-2">
                        Open
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
};
