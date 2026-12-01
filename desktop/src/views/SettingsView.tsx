import React, { useEffect, useState } from 'react';
import { api } from '../api/client';
import { useApiStatus } from '../context/ApiStatusContext';
import { TenantCommercialSubscription } from '../types';
import {
  Settings,
  Server,
  Trash2,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Cpu,
  HardDrive,
  CreditCard,
  Clock,
  Info,
  FolderOpen,
  FolderInput,
  CirclePlay,
} from 'lucide-react';

export const SettingsView: React.FC = () => {
  const { version, checkConnection } = useApiStatus();
  const [backendUrl, setBackendUrl] = useState(api.getBaseUrl());
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [isTesting, setIsTesting] = useState(false);
  const [isClearingCache, setIsClearingCache] = useState(false);
  const [cacheClearSuccess, setCacheClearSuccess] = useState(false);
  const [appVersion, setAppVersion] = useState<string>('0.1.0');
  const [platform, setPlatform] = useState<string>('win32');
  const [subscription, setSubscription] = useState<TenantCommercialSubscription | null>(null);
  const [isSubLoading, setIsSubLoading] = useState(false);
  const [videoLibraryPath, setVideoLibraryPath] = useState('');
  const [isDefaultLibraryPath, setIsDefaultLibraryPath] = useState(true);
  const [libraryMessage, setLibraryMessage] = useState<string | null>(null);
  const [rememberPlayback, setRememberPlayback] = useState(true);

  const exceededChecks = subscription
    ? Object.values(subscription.checks || {}).filter((c) => c.is_exceeded)
    : [];

  const loadLibraryPrefs = async () => {
    if (!window.mediaforge?.prefs) return;
    try {
      const prefs = await window.mediaforge.prefs.get();
      setVideoLibraryPath(prefs.videoLibraryPath);
      setIsDefaultLibraryPath(prefs.isDefaultLibraryPath);
      setRememberPlayback(prefs.rememberPlaybackPosition !== false);
    } catch {
      // Desktop prefs bridge unavailable in browser-only preview
    }
  };

  useEffect(() => {
    if (window.mediaforge) {
      window.mediaforge.getAppVersion().then(setAppVersion).catch(() => {});
      window.mediaforge.getPlatform().then(setPlatform).catch(() => {});
      loadLibraryPrefs();
    }
    loadSubscription();
  }, []);

  const handlePickLibraryFolder = async () => {
    if (!window.mediaforge?.prefs) return;
    setLibraryMessage(null);
    const res = await window.mediaforge.prefs.pickVideoLibraryPath();
    if (res.success && res.videoLibraryPath) {
      setVideoLibraryPath(res.videoLibraryPath);
      setIsDefaultLibraryPath(false);
      setLibraryMessage('Video save folder updated. New cached downloads will also copy here.');
    }
  };

  const handleResetLibraryFolder = async () => {
    if (!window.mediaforge?.prefs) return;
    setLibraryMessage(null);
    const res = await window.mediaforge.prefs.setVideoLibraryPath('');
    if (res.success) {
      setVideoLibraryPath(res.videoLibraryPath);
      setIsDefaultLibraryPath(true);
      setLibraryMessage('Reset to default Videos\\MediaForge folder.');
    }
  };

  const handleRevealLibraryFolder = async () => {
    if (!window.mediaforge?.prefs) return;
    await window.mediaforge.prefs.revealVideoLibrary();
  };

  const handleToggleRememberPlayback = async (enabled: boolean) => {
    setRememberPlayback(enabled);
    if (!window.mediaforge?.prefs?.setRememberPlayback) return;
    const res = await window.mediaforge.prefs.setRememberPlayback(enabled);
    setRememberPlayback(res.rememberPlaybackPosition);
  };

  const loadSubscription = async () => {
    setIsSubLoading(true);
    try {
      const data = await api.getSubscription();
      setSubscription(data);
    } catch {
      // Ignored for unauthenticated or local network dropouts
    } finally {
      setIsSubLoading(false);
    }
  };

  const formatBytes = (bytes: number): string => {
    if (!bytes || bytes === 0) return '0 MB';
    if (bytes >= 1024 * 1024 * 1024) {
      return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
    }
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  const handleSaveAndTestUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsTesting(true);
    setTestResult(null);

    try {
      if (window.mediaforge?.backend) {
        const syncRes = await window.mediaforge.backend.setUrl(backendUrl);
        if (!syncRes.success) {
          throw new Error(syncRes.error || 'Failed to update backend URL in desktop process');
        }
      }
      api.setBaseUrl(backendUrl);
      const res = await api.checkHealth();
      setTestResult({
        ok: true,
        message: `Successfully connected! Status: ${res.status}, Version: ${res.version}, Uptime: ${Math.round(
          res.uptime_seconds
        )}s`,
      });
      await checkConnection();
    } catch (err: any) {
      setTestResult({
        ok: false,
        message: err.message || 'Failed to reach API endpoint',
      });
    } finally {
      setIsTesting(false);
    }
  };

  const handleClearCache = async () => {
    if (!window.mediaforge) return;
    if (!confirm('Are you sure you want to purge all cached local media?')) return;
    setIsClearingCache(true);
    setCacheClearSuccess(false);

    try {
      const ok = await window.mediaforge.media.clearCache();
      if (ok) {
        setCacheClearSuccess(true);
        setTimeout(() => setCacheClearSuccess(false), 3000);
      }
    } catch (err: any) {
      alert(`Failed to clear cache: ${err.message}`);
    } finally {
      setIsClearingCache(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto space-y-5">
      <div className="mf-panel-pad">
        <h2 className="font-display text-lg font-bold text-ink-900 flex items-center gap-2">
          <Settings className="w-5 h-5 text-brand-600" />
          Application settings
        </h2>
        <p className="text-sm text-ink-500 mt-1">
          Configure API endpoints, manage offline storage, and view runtime security details.
        </p>
      </div>

      <div className="mf-panel-pad space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-ink-900 font-semibold text-sm">
            <CreditCard className="w-4 h-4 text-brand-600" />
            <span>Commercial plan & entitlements</span>
          </div>
          <button
            onClick={loadSubscription}
            disabled={isSubLoading}
            className="mf-btn-ghost text-xs py-1.5"
          >
            <RefreshCw className={`w-3 h-3 ${isSubLoading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        {subscription ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 bg-ink-50 border border-ink-200 rounded-xl">
              <div>
                <span className="text-[10px] text-ink-500 font-medium uppercase tracking-wider">Current plan</span>
                <div className="text-sm font-bold text-ink-900 flex items-center gap-2 mt-0.5">
                  <span>{subscription.plan_name}</span>
                  <span className="text-[10px] px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 font-mono">
                    v{subscription.plan_version}
                  </span>
                  <span className={`text-[10px] px-2 py-0.5 rounded-md capitalize font-medium border ${
                    subscription.subscription_status === 'active'
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : subscription.subscription_status === 'legacy_active'
                      ? 'bg-sky-50 text-sky-700 border-sky-200'
                      : subscription.subscription_status === 'trial'
                      ? 'bg-amber-50 text-amber-700 border-amber-200'
                      : subscription.subscription_status === 'grace_period'
                      ? 'bg-amber-50 text-amber-800 border-amber-300'
                      : subscription.subscription_status === 'scheduled_cancellation'
                      ? 'bg-violet-50 text-violet-700 border-violet-200'
                      : 'bg-rose-50 text-rose-700 border-rose-200'
                  }`}>
                    {subscription.subscription_status.replace('_', ' ')}
                  </span>
                </div>
              </div>

              {subscription.is_trial && subscription.trial_days_remaining !== null && (
                <div className="text-right">
                  <span className="text-[10px] text-amber-700 font-medium flex items-center gap-1 justify-end">
                    <Clock className="w-3 h-3" />
                    <span>Trial remaining</span>
                  </span>
                  <div className="text-xs font-semibold text-ink-800 mt-0.5">
                    {subscription.trial_days_remaining} days ({subscription.trial_expires_at?.slice(0, 10)})
                  </div>
                </div>
              )}

              {subscription.subscription_status === 'grace_period' && subscription.grace_period_expires_at && (
                <div className="text-right">
                  <span className="text-[10px] text-amber-700 font-medium flex items-center gap-1 justify-end">
                    <Clock className="w-3 h-3" />
                    <span>Grace period</span>
                  </span>
                  <div className="text-xs font-semibold text-ink-800 mt-0.5">
                    {subscription.grace_period_remaining_days ?? 0} days ({subscription.grace_period_expires_at.slice(0, 10)})
                  </div>
                </div>
              )}
            </div>

            {/* Scheduled Transition Notice */}
            {subscription.scheduled_transition && (
              <div className="flex items-start gap-3 p-3 bg-indigo-50 border border-indigo-100 rounded-xl text-indigo-800">
                <Info className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
                <div className="text-xs space-y-0.5">
                  <div className="font-semibold text-indigo-900">
                    Scheduled plan change: {subscription.scheduled_transition.transition_type.toUpperCase()}
                  </div>
                  <div className="text-indigo-700">
                    Target plan: {subscription.scheduled_transition.target_plan_name || subscription.scheduled_transition.target_plan_code || 'Custom'} effective on{' '}
                    <span className="font-mono text-ink-900">{subscription.scheduled_transition.scheduled_at.slice(0, 10)}</span>.
                  </div>
                </div>
              </div>
            )}

            {/* Suspension Notice */}
            {subscription.is_suspended && (
              <div className="flex items-start gap-3 p-3.5 bg-rose-50 border border-rose-100 rounded-xl text-rose-800">
                <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                <div className="text-xs space-y-1">
                  <div className="font-semibold text-rose-900">Commercial access suspended</div>
                  <div>{subscription.suspension_reason || 'Your commercial subscription is currently suspended pending review.'}</div>
                </div>
              </div>
            )}

            {/* Quota Exceeded Warning Banner */}
            {exceededChecks.length > 0 && (
              <div className="flex items-start gap-3 p-3.5 bg-rose-50 border border-rose-200 rounded-xl text-rose-800">
                <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                <div className="text-xs space-y-1">
                  <div className="font-semibold text-rose-900">
                    Plan quota limit reached ({exceededChecks.length} metric{exceededChecks.length > 1 ? 's' : ''})
                  </div>
                  <div className="text-rose-700">
                    {exceededChecks.map((c) => c.message || `${c.metric} limit reached`).join('. ')}
                  </div>
                  <div className="text-[11px] text-rose-600 pt-0.5">
                    Usage will automatically reset on {subscription.period_reset_at?.slice(0, 10) || 'the next billing cycle'}.
                  </div>
                </div>
              </div>
            )}

            {/* Quota Meters Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="p-3 bg-white border border-ink-200 rounded-xl space-y-1">
                <div className="text-ink-500 flex justify-between">
                  <span>Monthly Downloads</span>
                  <span className="font-mono text-ink-800">
                    {subscription.consumption.monthly_download_count || 0} /{' '}
                    {subscription.checks.monthly_download_count?.is_unlimited
                      ? 'Unlimited'
                      : subscription.checks.monthly_download_count?.limit_value ?? '—'}
                  </span>
                </div>
                <div className="w-full bg-ink-100 h-1.5 rounded-full overflow-hidden">
                  <div
                    className="bg-emerald-500 h-full rounded-full transition-all"
                    style={{
                      width: subscription.checks.monthly_download_count?.is_unlimited
                        ? '10%'
                        : `${Math.min(
                            100,
                            ((subscription.consumption.monthly_download_count || 0) /
                              (subscription.checks.monthly_download_count?.limit_value || 1)) *
                              100
                          )}%`,
                    }}
                  />
                </div>
              </div>

              <div className="p-3 bg-white border border-ink-200 rounded-xl space-y-1">
                <div className="text-ink-500 flex justify-between">
                  <span>Download Bandwidth</span>
                  <span className="font-mono text-ink-800">
                    {formatBytes(subscription.consumption.monthly_download_bytes || 0)} /{' '}
                    {subscription.checks.monthly_download_bytes?.is_unlimited
                      ? 'Unlimited'
                      : formatBytes(subscription.checks.monthly_download_bytes?.limit_value || 0)}
                  </span>
                </div>
                <div className="w-full bg-ink-100 h-1.5 rounded-full overflow-hidden">
                  <div
                    className="bg-teal-500 h-full rounded-full transition-all"
                    style={{
                      width: subscription.checks.monthly_download_bytes?.is_unlimited
                        ? '10%'
                        : `${Math.min(
                            100,
                            ((subscription.consumption.monthly_download_bytes || 0) /
                              (subscription.checks.monthly_download_bytes?.limit_value || 1)) *
                              100
                          )}%`,
                    }}
                  />
                </div>
              </div>

              <div className="p-3 bg-white border border-ink-200 rounded-xl space-y-1">
                <div className="text-ink-500 flex justify-between">
                  <span>Persistent Storage</span>
                  <span className="font-mono text-ink-800">
                    {formatBytes(subscription.consumption.storage_bytes || 0)} /{' '}
                    {subscription.checks.storage_bytes?.is_unlimited
                      ? 'Unlimited'
                      : formatBytes(subscription.checks.storage_bytes?.limit_value || 0)}
                  </span>
                </div>
                <div className="w-full bg-ink-100 h-1.5 rounded-full overflow-hidden">
                  <div
                    className="bg-blue-500 h-full rounded-full transition-all"
                    style={{
                      width: subscription.checks.storage_bytes?.is_unlimited
                        ? '10%'
                        : `${Math.min(
                            100,
                            ((subscription.consumption.storage_bytes || 0) /
                              (subscription.checks.storage_bytes?.limit_value || 1)) *
                              100
                          )}%`,
                    }}
                  />
                </div>
              </div>

              <div className="p-3 bg-white border border-ink-200 rounded-xl space-y-1">
                <div className="text-ink-500 flex justify-between">
                  <span>Concurrent Background Jobs</span>
                  <span className="font-mono text-ink-800">
                    {subscription.consumption.max_concurrent_jobs || 0} /{' '}
                    {subscription.checks.max_concurrent_jobs?.is_unlimited
                      ? 'Unlimited'
                      : subscription.checks.max_concurrent_jobs?.limit_value ?? '—'}
                  </span>
                </div>
                <div className="w-full bg-ink-100 h-1.5 rounded-full overflow-hidden">
                  <div
                    className="bg-indigo-500 h-full rounded-full transition-all"
                    style={{
                      width: subscription.checks.max_concurrent_jobs?.is_unlimited
                        ? '10%'
                        : `${Math.min(
                            100,
                            ((subscription.consumption.max_concurrent_jobs || 0) /
                              (subscription.checks.max_concurrent_jobs?.limit_value || 1)) *
                              100
                          )}%`,
                    }}
                  />
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 text-[11px] text-ink-500 bg-ink-50 p-2.5 rounded-xl border border-ink-200">
              <Info className="w-3.5 h-3.5 text-ink-400 shrink-0" />
              <span>
                Usage resets on {subscription.period_reset_at?.slice(0, 10)}. Entitlement limits are advisory for local preview.
              </span>
            </div>
          </div>
        ) : (
          <div className="text-xs text-ink-500 italic">
            {isSubLoading ? 'Loading subscription details...' : 'Subscription information unavailable or offline.'}
          </div>
        )}
      </div>

      {/* Backend API Configuration */}
      <div className="mf-panel-pad space-y-4">
        <div className="flex items-center gap-2 text-ink-900 font-semibold text-sm">
          <Server className="w-4 h-4 text-brand-600" />
          <span>FastAPI backend connection</span>
        </div>

        <form onSubmit={handleSaveAndTestUrl} className="space-y-3">
          <div>
            <label className="mf-label">API base URL</label>
            <input
              type="text"
              required
              value={backendUrl}
              onChange={(e) => setBackendUrl(e.target.value)}
              placeholder="http://127.0.0.1:58000/api/v1"
              className="mf-input font-mono text-[13px]"
            />
            <p className="text-[11px] text-ink-500 mt-1">
              Loopback HTTP permitted for local development. Remote endpoints must use HTTPS.
            </p>
          </div>

          <button type="submit" disabled={isTesting} className="mf-btn-primary">
            <RefreshCw className={`w-3.5 h-3.5 ${isTesting ? 'animate-spin' : ''}`} />
            <span>{isTesting ? 'Testing connection…' : 'Save & test connection'}</span>
          </button>
        </form>

        {testResult && (
          <div
            className={`p-3.5 rounded-xl border text-sm flex items-center gap-2.5 ${
              testResult.ok
                ? 'bg-emerald-50 border-emerald-100 text-emerald-800'
                : 'bg-rose-50 border-rose-100 text-rose-700'
            }`}
          >
            {testResult.ok ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span>{testResult.message}</span>
          </div>
        )}
      </div>

      <div className="mf-panel-pad space-y-3">
        <div className="flex items-center gap-2 text-ink-900 font-semibold text-sm">
          <CirclePlay className="w-4 h-4 text-brand-600" />
          <span>Playback</span>
        </div>
        <label className="flex items-start gap-3 cursor-pointer select-none">
          <input
            type="checkbox"
            className="mt-0.5 rounded border-ink-300 text-brand-600 focus:ring-brand-500"
            checked={rememberPlayback}
            onChange={(e) => void handleToggleRememberPlayback(e.target.checked)}
          />
          <span>
            <span className="block text-[13px] font-semibold text-ink-800">
              Remember playback position
            </span>
            <span className="block text-[12px] text-ink-500 mt-0.5">
              When enabled (default), closing a video mid-play resumes from the same frame next time.
            </span>
          </span>
        </label>
      </div>

      <div className="mf-panel-pad space-y-4">
        <div className="flex items-center gap-2 text-ink-900 font-semibold text-sm">
          <FolderInput className="w-4 h-4 text-brand-600" />
          <span>Video save location</span>
        </div>

        <p className="text-sm text-ink-500 leading-relaxed">
          Choose where MediaForge copies finished videos on your PC. Cached playback files still live in the app sandbox;
          this folder is your user-visible library for Browse / Save As / Arrange.
        </p>

        <div>
          <label className="mf-label">Current folder</label>
          <div className="mf-input font-mono text-[12px] flex items-center min-h-9 h-auto py-2 break-all">
            {videoLibraryPath || 'Loading…'}
          </div>
          <p className="text-[11px] text-ink-400 mt-1">
            {isDefaultLibraryPath ? 'Using default Videos\\MediaForge path' : 'Custom folder selected'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button onClick={handlePickLibraryFolder} className="mf-btn-primary">
            <FolderOpen className="w-3.5 h-3.5" />
            Browse…
          </button>
          <button onClick={handleRevealLibraryFolder} className="mf-btn-secondary">
            Open folder
          </button>
          <button onClick={handleResetLibraryFolder} className="mf-btn-ghost">
            Reset default
          </button>
        </div>

        {libraryMessage && (
          <div className="mf-alert-ok text-[12.5px] flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            {libraryMessage}
          </div>
        )}
      </div>

      <div className="mf-panel-pad space-y-4">
        <div className="flex items-center gap-2 text-ink-900 font-semibold text-sm">
          <HardDrive className="w-4 h-4 text-brand-600" />
          <span>Local media cache</span>
        </div>

        <p className="text-sm text-ink-500 leading-relaxed">
          Media downloaded for playback is securely contained in the application cache directory (%APPDATA%/MediaForge/media_cache).
          Clearing the cache frees local disk space without deleting server-side media artifacts.
        </p>

        <div className="pt-2 flex items-center gap-3">
          <button onClick={handleClearCache} disabled={isClearingCache} className="mf-chip border-rose-200 bg-rose-50 text-rose-700">
            <Trash2 className="w-3.5 h-3.5" />
            <span>{isClearingCache ? 'Clearing…' : 'Purge local media cache'}</span>
          </button>
          {cacheClearSuccess && (
            <span className="text-xs text-emerald-700 font-medium flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Cache purged successfully!</span>
            </span>
          )}
        </div>
      </div>

      <div className="mf-panel-pad space-y-3">
        <div className="flex items-center gap-2 text-ink-900 font-semibold text-sm">
          <Cpu className="w-4 h-4 text-brand-600" />
          <span>Runtime environment</span>
        </div>

        <div className="grid grid-cols-2 gap-3 text-sm">
          <div>
            <span className="text-ink-500">Desktop client:</span>
            <div className="font-mono text-ink-800">MediaForge v{appVersion}</div>
          </div>
          <div>
            <span className="text-ink-500">Operating system:</span>
            <div className="font-mono text-ink-800 capitalize">{platform} (Windows 11)</div>
          </div>
          <div>
            <span className="text-ink-500">Security architecture:</span>
            <div className="font-mono text-brand-700">Isolated sandbox & ContextBridge</div>
          </div>
          <div>
            <span className="text-ink-500">Backend API:</span>
            <div className="font-mono text-ink-800">FastAPI {version || 'Unknown'}</div>
          </div>
        </div>
      </div>
    </div>
  );
};
