import React, { useEffect, useState } from 'react';
import { api } from '../api/client';
import { MediaArtifact, DownloadJob } from '../types';
import { StatusBadge } from '../components/StatusBadge';
import { VideoPlayerModal } from '../components/VideoPlayerModal';
import { useAuth } from '../context/AuthContext';
import { NavView } from '../components/Layout';
import {
  Film,
  Download,
  Play,
  Scissors,
  Layers,
  RefreshCw,
  Search,
  CheckCircle2,
  Loader2,
  AlertCircle,
  FolderOpen,
  Save,
  Pencil,
  FolderInput,
  Trash2,
} from 'lucide-react';

interface MediaLibraryViewProps {
  onSelectForClip: (sourcePath: string, duration?: number) => void;
  onSelectForMerge: (clipIds: string[]) => void;
  onNavigate: (view: NavView) => void;
}

interface UnifiedMediaItem {
  id: string;
  sourceType: 'artifact' | 'download';
  title: string;
  filename: string;
  format: string;
  duration: number;
  sizeHuman: string;
  sizeBytes: number;
  status: string;
  createdAt: string;
  sha256?: string;
  downloadUrl: string;
  rawItem: MediaArtifact | DownloadJob;
}

export const MediaLibraryView: React.FC<MediaLibraryViewProps> = ({
  onSelectForClip,
  onSelectForMerge,
  onNavigate,
}) => {
  const { user } = useAuth();
  const [items, setItems] = useState<UnifiedMediaItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'clip' | 'merge' | 'download'>('all');
  const [selectedMergeClipIds, setSelectedMergeClipIds] = useState<string[]>([]);
  const [cachedMap, setCachedMap] = useState<Record<string, { isCached: boolean; mediaUrl?: string }>>({});
  const [downloadingMap, setDownloadingMap] = useState<Record<string, number>>({});
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<UnifiedMediaItem | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Player state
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

  const loadMedia = async () => {
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const [artifactsRes, downloadsRes] = await Promise.allSettled([
        api.listArtifacts({ limit: 50 }),
        api.listDownloads(),
      ]);

      const unified: UnifiedMediaItem[] = [];

      if (artifactsRes.status === 'fulfilled') {
        for (const art of artifactsRes.value.items) {
          unified.push({
            id: art.id,
            sourceType: 'artifact',
            title: art.filename,
            filename: art.filename,
            format: art.format,
            duration: art.duration_seconds,
            sizeHuman: art.file_size_human,
            sizeBytes: art.file_size_bytes,
            status: art.status,
            createdAt: art.created_at,
            sha256: art.sha256_checksum || undefined,
            downloadUrl: api.getArtifactDownloadUrl(art.id),
            rawItem: art,
          });
        }
      }

      if (downloadsRes.status === 'fulfilled' && downloadsRes.value.jobs) {
        for (const dl of downloadsRes.value.jobs) {
          unified.push({
            id: dl.id,
            sourceType: 'download',
            title: dl.title || dl.filename || 'Downloaded Media',
            filename: dl.filename || `download_${dl.id}.mp4`,
            format: dl.format || 'mp4',
            duration: dl.duration || 0,
            sizeHuman: dl.file_size_human || '0 B',
            sizeBytes: dl.file_size || 0,
            status: dl.status,
            createdAt: dl.created_at || new Date().toISOString(),
            downloadUrl: api.getDownloadFileUrl(dl.id),
            rawItem: dl,
          });
        }
      }

      setItems(unified);

      // Check tenant-isolated local cache state for each item
      if (window.mediaforge && user) {
        const cacheChecks: Record<string, { isCached: boolean; mediaUrl?: string }> = {};
        for (const item of unified) {
          const res = await window.mediaforge.media.checkCache(item.id, user.tenant_id);
          cacheChecks[item.id] = res;
        }
        setCachedMap(cacheChecks);
      }
    } catch (err: any) {
      setErrorMessage(err.message || 'Failed to load media library');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadMedia();

    // Listen to download progress
    if (window.mediaforge) {
      const unsubscribe = window.mediaforge.media.onDownloadProgress((data) => {
        setDownloadingMap((prev) => ({
          ...prev,
          [data.artifactId]: data.percent,
        }));
      });
      return () => unsubscribe();
    }
  }, [user?.tenant_id]);

  const ensureCached = async (item: UnifiedMediaItem): Promise<string | null> => {
    const existing = cachedMap[item.id];
    if (existing?.isCached && existing.mediaUrl) {
      return existing.mediaUrl;
    }
    if (!window.mediaforge || !user) {
      alert('Desktop media bridge is unavailable. Restart MediaForge Desktop.');
      return null;
    }

    setDownloadingMap((prev) => ({ ...prev, [item.id]: 0 }));
    try {
      const res = await window.mediaforge.media.download({
        artifactId: item.id,
        downloadUrl: item.downloadUrl,
        filename: item.filename || `${item.title || 'video'}.mp4`,
        tenantId: user.tenant_id,
        expectedSha256: item.sha256,
      });

      if (res.success && res.mediaUrl) {
        setCachedMap((prev) => ({
          ...prev,
          [item.id]: { isCached: true, mediaUrl: res.mediaUrl },
        }));
        return res.mediaUrl;
      }
      alert('Could not prepare this video for playback.');
      return null;
    } catch (err: any) {
      alert(`Could not prepare video: ${err?.message || err}`);
      return null;
    } finally {
      setDownloadingMap((prev) => {
        const next = { ...prev };
        delete next[item.id];
        return next;
      });
    }
  };

  const handleDownload = async (item: UnifiedMediaItem) => {
    await ensureCached(item);
  };

  const handlePlay = async (item: UnifiedMediaItem) => {
    if (!['ready', 'completed'].includes((item.status || '').toLowerCase())) {
      alert('This video is not ready to play yet.');
      return;
    }
    const mediaUrl = await ensureCached(item);
    if (!mediaUrl) return;
    setPlayerModal({
      isOpen: true,
      mediaUrl,
      title: item.title,
      format: item.format,
      duration: item.duration,
      mediaKey: item.id,
    });
  };

  const handleRevealInFolder = async (item: UnifiedMediaItem) => {
    if (!window.mediaforge?.media.revealInFolder) return;
    try {
      if (!cachedMap[item.id]?.isCached) {
        await handleDownload(item);
      }
      const res = await window.mediaforge.media.revealInFolder(item.id);
      if (!res.success) {
        alert(res.error || 'Could not locate file in folder.');
      }
    } catch (err: any) {
      alert(err.message || 'Locate failed');
    }
  };

  const handleSaveAs = async (item: UnifiedMediaItem) => {
    if (!window.mediaforge?.media.saveAs) return;
    try {
      if (!cachedMap[item.id]?.isCached) {
        await handleDownload(item);
      }
      const res = await window.mediaforge.media.saveAs(item.id, item.filename || item.title);
      if (!res.success && !res.cancelled) {
        alert(res.error || 'Save As failed.');
      }
    } catch (err: any) {
      alert(err.message || 'Save As failed');
    }
  };

  const handleRename = async (item: UnifiedMediaItem) => {
    if (!window.mediaforge?.media.rename) return;
    try {
      if (!cachedMap[item.id]?.isCached) {
        await handleDownload(item);
      }
      const current = item.filename || item.title || 'video.mp4';
      const next = window.prompt('Rename video file', current);
      if (next === null) return;
      const res = await window.mediaforge.media.rename(item.id, next.trim());
      if (!res.success) {
        alert(res.error || 'Rename failed.');
        return;
      }
      if (res.filename) {
        setItems((prev) =>
          prev.map((row) =>
            row.id === item.id
              ? { ...row, filename: res.filename!, title: res.filename! }
              : row
          )
        );
        setCachedMap((prev) => ({
          ...prev,
          [item.id]: {
            isCached: true,
            mediaUrl: res.mediaUrl || prev[item.id]?.mediaUrl,
          },
        }));
      }
    } catch (err: any) {
      alert(err.message || 'Rename failed');
    }
  };

  const handleArrangeInFolder = async (item: UnifiedMediaItem) => {
    if (!window.mediaforge?.media.arrangeInFolder) return;
    try {
      if (!cachedMap[item.id]?.isCached) {
        await handleDownload(item);
      }
      const res = await window.mediaforge.media.arrangeInFolder(item.id);
      if (!res.success && !res.cancelled) {
        alert(res.error || 'Could not arrange file into folder.');
      }
    } catch (err: any) {
      alert(err.message || 'Arrange failed');
    }
  };

  const handleStartClip = (item: UnifiedMediaItem) => {
    // Always use stable job:/artifact: IDs — relative paths break when DB
    // status/path is stale or filenames use yt-dlp punctuation variants.
    const sourceIdentifier =
      item.sourceType === 'artifact' ? `artifact:${item.id}` : `job:${item.id}`;
    onSelectForClip(sourceIdentifier, item.duration);
    onNavigate('clip');
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setIsDeleting(true);
    try {
      if (deleteTarget.sourceType === 'artifact') {
        await api.deleteArtifact(deleteTarget.id);
      } else {
        await api.deleteDownload(deleteTarget.id);
      }
      if (window.mediaforge?.media?.deleteCache) {
        await window.mediaforge.media.deleteCache(deleteTarget.id);
      }
      setSelectedMergeClipIds((prev) => prev.filter((id) => id !== deleteTarget.id));
      setCachedMap((prev) => {
        const next = { ...prev };
        delete next[deleteTarget.id];
        return next;
      });
      setDeleteTarget(null);
      await loadMedia();
    } catch (err: any) {
      alert(err?.detail || err?.message || 'Failed to delete file');
    } finally {
      setIsDeleting(false);
    }
  };

  const toggleMergeSelect = (id: string) => {
    setSelectedMergeClipIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleLaunchMerge = () => {
    if (selectedMergeClipIds.length < 2) return;
    onSelectForMerge(selectedMergeClipIds);
    onNavigate('merge');
  };

  const filteredItems = items.filter((item) => {
    const matchesSearch =
      item.title.toLowerCase().includes(search.toLowerCase()) ||
      item.id.toLowerCase().includes(search.toLowerCase());
    if (!matchesSearch) return false;

    if (typeFilter === 'clip') {
      return item.sourceType === 'artifact' && (item.rawItem as MediaArtifact).artifact_type === 'clip';
    }
    if (typeFilter === 'merge') {
      return item.sourceType === 'artifact' && (item.rawItem as MediaArtifact).artifact_type === 'merge';
    }
    if (typeFilter === 'download') {
      return item.sourceType === 'download';
    }
    return true;
  });

  return (
    <div className="space-y-5 max-w-6xl mx-auto">
      <div className="mf-panel-pad flex items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-lg font-bold text-ink-900 flex items-center gap-2">
            <Film className="w-5 h-5 text-brand-600" />
            Media library
          </h2>
          <p className="text-sm text-ink-500 mt-1">
            Browse artifacts and completed downloads, cache locally for playback, clip, or merge.
          </p>
        </div>
        <button onClick={loadMedia} disabled={isLoading} className="mf-btn-secondary shrink-0">
          <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      <div className="mf-panel-pad flex flex-col md:flex-row items-center justify-between gap-4">
        <div className="flex items-center gap-3 w-full md:w-auto">
          <div className="relative flex-1 md:w-72">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search filename or ID..."
              className="mf-input pl-9 text-sm"
            />
          </div>

          <div className="flex items-center gap-1 bg-ink-50 p-1 rounded-lg border border-ink-200 text-xs">
            {(['all', 'clip', 'merge', 'download'] as const).map((t) => (
              <button
                key={t}
                onClick={() => setTypeFilter(t)}
                className={`px-2.5 py-1 rounded-md capitalize font-medium transition-colors ${
                  typeFilter === t
                    ? 'bg-white text-brand-700 border border-brand-200 shadow-sm'
                    : 'text-ink-500 hover:text-ink-800'
                }`}
              >
                {t}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-3 w-full md:w-auto justify-end">
          {selectedMergeClipIds.length >= 2 && (
            <button onClick={handleLaunchMerge} className="mf-btn-primary">
              <Layers className="w-3.5 h-3.5" />
              Merge selected ({selectedMergeClipIds.length})
            </button>
          )}
        </div>
      </div>

      {errorMessage && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-100 flex items-start gap-3 text-rose-700 text-sm">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Media Table */}
      {filteredItems.length === 0 ? (
        <div className="mf-panel text-center py-14">
          <Film className="w-12 h-12 text-ink-300 mx-auto mb-3" />
          <h3 className="text-base font-semibold text-ink-800">No media found</h3>
          <p className="text-sm text-ink-500 mt-1 max-w-sm mx-auto mb-4">
            No artifacts or completed downloads match your criteria.
          </p>
          <div className="flex items-center justify-center gap-3">
            <button onClick={() => onNavigate('downloads')} className="mf-btn-primary">
              <Download className="w-3.5 h-3.5" />
              Download a video
            </button>
            <button onClick={() => onNavigate('clip')} className="mf-btn-secondary">
              <Scissors className="w-3.5 h-3.5 text-brand-600" />
              Create clip
            </button>
          </div>
        </div>
      ) : (
        <div className="mf-panel overflow-hidden">
          <div className="px-5 py-3.5 border-b border-ink-100 bg-ink-50/70 flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-[0.08em] text-ink-600">Library items</h3>
            <span className="text-xs text-ink-500 font-semibold">{filteredItems.length} shown</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-white border-b border-ink-100 text-[11px] uppercase tracking-wide text-ink-400 font-semibold">
                <tr>
                  <th className="px-3 py-3 w-8">
                    <span className="sr-only">Select</span>
                  </th>
                  <th className="px-4 py-3">Media Item</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Duration</th>
                  <th className="px-4 py-3">Size</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Local Cache</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-100">
                {filteredItems.map((item) => {
                  const isCached = cachedMap[item.id]?.isCached;
                  const downloadProgress = downloadingMap[item.id];
                  const isDownloading = downloadProgress !== undefined;
                  const isClip =
                    item.sourceType === 'artifact' &&
                    (item.rawItem as MediaArtifact).artifact_type === 'clip';
                  const isSelectedForMerge = selectedMergeClipIds.includes(item.id);

                  return (
                    <tr
                      key={item.id}
                      className={`hover:bg-ink-50/80 transition-colors ${
                        isSelectedForMerge ? 'bg-brand-50/60' : ''
                      }`}
                    >
                      <td className="px-3 py-3.5 text-center">
                        {isClip ? (
                          <input
                            type="checkbox"
                            checked={isSelectedForMerge}
                            onChange={() => toggleMergeSelect(item.id)}
                            className="rounded border-ink-300 text-brand-600 focus:ring-brand-500"
                            title="Select for merge"
                          />
                        ) : null}
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="font-semibold text-ink-900 truncate max-w-xs">{item.title}</div>
                        <div className="text-[11px] text-ink-400 font-mono mt-0.5 truncate max-w-xs">ID: {item.id}</div>
                      </td>
                      <td className="px-4 py-3.5">
                        <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-ink-50 text-ink-600 border border-ink-200 uppercase">
                          {item.sourceType === 'artifact'
                            ? (item.rawItem as MediaArtifact).artifact_type
                            : 'download'}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-ink-600">
                        {item.duration > 0
                          ? `${Math.floor(item.duration / 60)}:${Math.floor(item.duration % 60)
                              .toString()
                              .padStart(2, '0')}`
                          : '--:--'}
                      </td>
                      <td className="px-4 py-3.5 text-ink-600">{item.sizeHuman}</td>
                      <td className="px-4 py-3.5">
                        <StatusBadge status={item.status} />
                      </td>
                      <td className="px-4 py-3.5">
                        {isCached ? (
                          <div className="flex items-center gap-1.5 text-emerald-700">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span className="text-[11px] font-medium">Ready</span>
                          </div>
                        ) : isDownloading ? (
                          <div className="w-24">
                            <div className="flex justify-between text-[11px] text-ink-500 mb-1">
                              <span>Preparing</span>
                              <span>{downloadProgress}%</span>
                            </div>
                            <div className="w-full bg-ink-100 h-1.5 rounded-full overflow-hidden">
                              <div
                                className="bg-brand-500 h-full transition-all duration-300"
                                style={{ width: `${downloadProgress}%` }}
                              />
                            </div>
                          </div>
                        ) : (
                          <span className="text-[11px] text-ink-400">Needs prepare</span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <div className="inline-flex flex-wrap justify-end gap-1.5 max-w-[320px]">
                          <button
                            onClick={() => void handlePlay(item)}
                            disabled={
                              isDownloading || !['ready', 'completed'].includes(item.status)
                            }
                            className="mf-chip border-emerald-200 bg-emerald-50 text-emerald-700 disabled:opacity-50"
                            title={
                              isCached
                                ? 'Play'
                                : 'Prepare local copy (first time) then play'
                            }
                          >
                            {isDownloading ? (
                              <Loader2 className="w-3 h-3 animate-spin text-brand-600" />
                            ) : (
                              <Play className="w-3 h-3 fill-emerald-600" />
                            )}
                            {isDownloading ? 'Preparing…' : 'Play'}
                          </button>

                          <button
                            onClick={() => handleRevealInFolder(item)}
                            disabled={isDownloading || !['ready', 'completed'].includes(item.status)}
                            className="mf-chip border-ink-200 bg-white text-ink-700 disabled:opacity-50"
                            title="Locate in Windows folder"
                          >
                            <FolderOpen className="w-3 h-3" />
                            Locate
                          </button>

                          <button
                            onClick={() => handleSaveAs(item)}
                            disabled={isDownloading || !['ready', 'completed'].includes(item.status)}
                            className="mf-chip border-ink-200 bg-white text-ink-700 disabled:opacity-50"
                            title="Save As…"
                          >
                            <Save className="w-3 h-3" />
                            Save As
                          </button>

                          <button
                            onClick={() => handleRename(item)}
                            disabled={isDownloading || !['ready', 'completed'].includes(item.status)}
                            className="mf-chip border-ink-200 bg-white text-ink-700 disabled:opacity-50"
                            title="Rename file"
                          >
                            <Pencil className="w-3 h-3" />
                            Rename
                          </button>

                          <button
                            onClick={() => handleArrangeInFolder(item)}
                            disabled={isDownloading || !['ready', 'completed'].includes(item.status)}
                            className="mf-chip border-ink-200 bg-white text-ink-700 disabled:opacity-50"
                            title="Copy into a chosen folder"
                          >
                            <FolderInput className="w-3 h-3" />
                            Arrange
                          </button>

                          <button
                            onClick={() => handleStartClip(item)}
                            className="mf-chip border-brand-200 bg-brand-50 text-brand-700"
                            title="Extract Clip from this video"
                          >
                            <Scissors className="w-3 h-3" />
                            Clip
                          </button>

                          <button
                            onClick={() => setDeleteTarget(item)}
                            disabled={isDownloading}
                            className="mf-chip border-rose-200 bg-rose-50 text-rose-700 disabled:opacity-50"
                            title="Permanently delete this file"
                          >
                            <Trash2 className="w-3 h-3" />
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Permanent delete confirmation */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink-900/50 backdrop-blur-sm p-4">
          <div className="w-full max-w-md mf-panel rounded-2xl shadow-raise overflow-hidden">
            <div className="px-5 py-4 border-b border-ink-100 bg-ink-50/80 flex items-center gap-2">
              <Trash2 className="w-4 h-4 text-rose-600" />
              <h3 className="text-sm font-semibold text-ink-900">Delete file</h3>
            </div>
            <div className="px-5 py-4 space-y-3">
              <p className="text-sm text-ink-800">
                Are you sure you want to delete this file? This file will be permanently deleted.
              </p>
              <p className="text-[13px] font-medium text-ink-900 truncate" title={deleteTarget.title}>
                {deleteTarget.title}
              </p>
              <p className="text-[11px] text-ink-400 font-mono truncate">ID: {deleteTarget.id}</p>
            </div>
            <div className="px-5 py-3 border-t border-ink-100 bg-white flex justify-end gap-2">
              <button
                type="button"
                className="mf-btn-secondary"
                disabled={isDeleting}
                onClick={() => setDeleteTarget(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="mf-btn bg-rose-600 text-white border-rose-600 hover:bg-rose-700 disabled:opacity-50"
                disabled={isDeleting}
                onClick={() => void handleConfirmDelete()}
              >
                {isDeleting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Deleting…
                  </>
                ) : (
                  <>
                    <Trash2 className="w-3.5 h-3.5" />
                    Yes, delete permanently
                  </>
                )}
              </button>
            </div>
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
