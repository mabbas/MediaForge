import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  X,
  Play,
  Pause,
  AlertCircle,
  Gauge,
  Maximize2,
  Minimize2,
  Rewind,
  FastForward,
  ChevronsLeft,
  ChevronsRight,
} from 'lucide-react';

interface VideoPlayerModalProps {
  isOpen: boolean;
  onClose: () => void;
  mediaUrl: string;
  title: string;
  format?: string;
  duration?: number;
  /** Stable key used to remember resume position (e.g. artifact/job id). */
  mediaKey?: string;
}

const PLAYBACK_SPEEDS = [1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 2.75, 3] as const;
const REWIND_SECONDS = 10;
const FAST_REWIND_SECONDS = 30;
const FORWARD_SECONDS = 10;
const FAST_FORWARD_SECONDS = 30;

export const VideoPlayerModal: React.FC<VideoPlayerModalProps> = ({
  isOpen,
  onClose,
  mediaUrl,
  title,
  format,
  duration,
  mediaKey,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [hasError, setHasError] = useState(false);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [isFullScreen, setIsFullScreen] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [resumeHint, setResumeHint] = useState<string | null>(null);
  const positionKey = mediaKey || mediaUrl;

  const persistPosition = useCallback(async () => {
    const video = videoRef.current;
    if (!video || !window.mediaforge?.prefs?.setPlaybackPosition) return;
    const t = video.currentTime;
    const dur = video.duration;
    if (!Number.isFinite(t)) return;
    if (Number.isFinite(dur) && dur > 0 && t >= dur - 5) {
      await window.mediaforge.prefs.setPlaybackPosition(positionKey, 0);
      return;
    }
    await window.mediaforge.prefs.setPlaybackPosition(positionKey, t);
  }, [positionKey]);

  const seekBy = useCallback(
    (deltaSeconds: number) => {
      const video = videoRef.current;
      if (!video || !Number.isFinite(video.duration)) return;
      const next = Math.min(Math.max(0, video.currentTime + deltaSeconds), video.duration);
      video.currentTime = next;
      void persistPosition();
    },
    [persistPosition]
  );

  const togglePlayPause = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused || video.ended) {
      void video.play();
    } else {
      video.pause();
    }
  }, []);

  const exitImmersive = useCallback(() => {
    setIsFullScreen(false);
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => undefined);
    }
  }, []);

  const handleClose = useCallback(async () => {
    await persistPosition();
    exitImmersive();
    onClose();
  }, [exitImmersive, onClose, persistPosition]);

  /**
   * Expand the video player to fill the viewport (CSS immersive mode).
   * Element Fullscreen API is attempted only as a bonus — never await IPC
   * before it, or Chromium drops the user gesture and FS fails silently.
   */
  const toggleFullScreen = useCallback(() => {
    if (isFullScreen) {
      exitImmersive();
      return;
    }

    // Enter CSS immersive fullscreen immediately (always works in Electron).
    setIsFullScreen(true);

    // Best-effort native element fullscreen for true monitor takeover.
    // Must stay synchronous relative to the click — no await beforehand.
    const stage = stageRef.current;
    if (stage?.requestFullscreen && !document.fullscreenElement) {
      const req = stage.requestFullscreen();
      if (req && typeof (req as Promise<void>).catch === 'function') {
        void (req as Promise<void>).catch(() => undefined);
      }
    }
  }, [exitImmersive, isFullScreen]);

  useEffect(() => {
    const onFsChange = () => {
      // If OS/browser exits native FS, keep CSS immersive unless user exited both.
      if (!document.fullscreenElement && isFullScreen) {
        // Keep CSS immersive — user asked to exit native FS only via Esc once.
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, [isFullScreen]);

  useEffect(() => {
    if (!isOpen) {
      setHasError(false);
      setPlaybackRate(1);
      setResumeHint(null);
      setIsPlaying(false);
      setIsFullScreen(false);
      return;
    }
    const video = videoRef.current;
    if (video) {
      video.playbackRate = playbackRate;
    }
  }, [isOpen, playbackRate, mediaUrl]);

  // Resume remembered frame
  useEffect(() => {
    if (!isOpen || !videoRef.current) return;
    let cancelled = false;

    (async () => {
      if (!window.mediaforge?.prefs?.getPlaybackPosition) return;
      const res = await window.mediaforge.prefs.getPlaybackPosition(positionKey);
      if (cancelled || !res.enabled || !res.positionSeconds || res.positionSeconds < 3) return;
      const video = videoRef.current;
      if (!video) return;

      const applySeek = () => {
        if (!videoRef.current) return;
        const dur = videoRef.current.duration;
        const target = res.positionSeconds;
        if (Number.isFinite(dur) && dur > 0 && target >= dur - 2) return;
        videoRef.current.currentTime = target;
        const mins = Math.floor(target / 60);
        const secs = Math.floor(target % 60)
          .toString()
          .padStart(2, '0');
        setResumeHint(`Resumed at ${mins}:${secs}`);
      };

      if (video.readyState >= 1) {
        applySeek();
      } else {
        video.addEventListener('loadedmetadata', applySeek, { once: true });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isOpen, positionKey, mediaUrl]);

  useEffect(() => {
    if (!isOpen) return;
    const timer = window.setInterval(() => {
      void persistPosition();
    }, 5000);
    return () => window.clearInterval(timer);
  }, [isOpen, persistPosition]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === ' ' || e.code === 'Space') {
        e.preventDefault();
        togglePlayPause();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        seekBy(e.shiftKey ? -FAST_REWIND_SECONDS : -REWIND_SECONDS);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        seekBy(e.shiftKey ? FAST_FORWARD_SECONDS : FORWARD_SECONDS);
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        toggleFullScreen();
      } else if (e.key === 'Escape' && isFullScreen) {
        e.preventDefault();
        exitImmersive();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [exitImmersive, isFullScreen, isOpen, seekBy, toggleFullScreen, togglePlayPause]);

  if (!isOpen) return null;

  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center bg-ink-900/50 backdrop-blur-sm ${
        isFullScreen ? 'p-0' : 'p-4'
      }`}
    >
      <div
        className={`relative flex flex-col overflow-hidden bg-white shadow-raise ${
          isFullScreen
            ? 'h-screen w-screen max-w-none max-h-none rounded-none'
            : 'w-full max-w-4xl max-h-[95vh] rounded-2xl mf-panel'
        }`}
      >
        {!isFullScreen && (
          <div className="flex items-center justify-between px-5 py-3.5 border-b border-ink-100 bg-ink-50/80">
            <div className="flex items-center gap-2 text-ink-800 truncate min-w-0">
              <Play className="w-4 h-4 text-brand-600 shrink-0" />
              <span className="font-semibold text-sm truncate">{title}</span>
              {format && (
                <span className="px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-white text-ink-600 border border-ink-200 uppercase shrink-0">
                  {format}
                </span>
              )}
              {duration ? (
                <span className="text-xs text-ink-500 shrink-0">
                  ({Math.floor(duration / 60)}:{(Math.floor(duration % 60)).toString().padStart(2, '0')})
                </span>
              ) : null}
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={toggleFullScreen}
                className="p-1.5 rounded-lg text-ink-500 hover:text-ink-900 hover:bg-ink-100 transition-colors"
                title="Fullscreen"
              >
                <Maximize2 className="w-5 h-5" />
              </button>
              <button
                type="button"
                onClick={() => void handleClose()}
                className="p-1.5 rounded-lg text-ink-500 hover:text-ink-900 hover:bg-ink-100 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>
        )}

        <div
          ref={stageRef}
          className={`relative bg-ink-900 flex flex-col items-center justify-center ${
            isFullScreen ? 'flex-1 h-full min-h-0 w-full' : 'min-h-[400px] flex-1'
          }`}
        >
          {hasError ? (
            <div className="text-center p-8 text-rose-300 space-y-2">
              <AlertCircle className="w-12 h-12 mx-auto" />
              <p className="font-semibold text-sm">Failed to stream video playback.</p>
              <p className="text-xs text-ink-300 max-w-md">
                The video stream could not be loaded via mediaforge-media:// protocol. Ensure the file was completely
                cached.
              </p>
            </div>
          ) : (
            <>
              <div className="relative w-full flex-1 min-h-0 flex items-center justify-center bg-black">
                <video
                  ref={videoRef}
                  key={mediaUrl}
                  src={mediaUrl}
                  controls
                  controlsList="nofullscreen nodownload"
                  autoPlay
                  className={`w-full object-contain bg-black ${
                    isFullScreen ? 'h-full max-h-full' : 'h-auto max-h-[70vh]'
                  }`}
                  onError={() => setHasError(true)}
                  onLoadedMetadata={(e) => {
                    e.currentTarget.playbackRate = playbackRate;
                  }}
                  onPlay={() => setIsPlaying(true)}
                  onPause={() => {
                    setIsPlaying(false);
                    void persistPosition();
                  }}
                />
                <button
                  type="button"
                  className="absolute inset-x-0 top-0 bottom-14 z-10 cursor-pointer bg-transparent border-0"
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                  title={isPlaying ? 'Pause' : 'Play'}
                  onClick={togglePlayPause}
                />
              </div>

              <div className="w-full flex flex-col gap-2 px-3 py-2 bg-ink-950/95 shrink-0">
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => seekBy(-FAST_REWIND_SECONDS)}
                    className="mf-chip border-ink-600 bg-ink-800 text-ink-100 hover:bg-ink-700"
                    title={`Fast Rewind (${FAST_REWIND_SECONDS} seconds)`}
                  >
                    <ChevronsLeft className="w-3.5 h-3.5" />
                    Fast Rewind
                  </button>
                  <button
                    type="button"
                    onClick={() => seekBy(-REWIND_SECONDS)}
                    className="mf-chip border-ink-600 bg-ink-800 text-ink-100 hover:bg-ink-700"
                    title={`Rewind (${REWIND_SECONDS} seconds)`}
                  >
                    <Rewind className="w-3.5 h-3.5" />
                    Rewind
                  </button>
                  <button
                    type="button"
                    onClick={togglePlayPause}
                    className="mf-chip border-brand-500 bg-brand-600 text-white hover:bg-brand-500"
                    title={isPlaying ? 'Pause' : 'Play'}
                  >
                    {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 fill-white" />}
                    {isPlaying ? 'Pause' : 'Play'}
                  </button>
                  <button
                    type="button"
                    onClick={() => seekBy(FORWARD_SECONDS)}
                    className="mf-chip border-ink-600 bg-ink-800 text-ink-100 hover:bg-ink-700"
                    title={`Forward (${FORWARD_SECONDS} seconds)`}
                  >
                    <FastForward className="w-3.5 h-3.5" />
                    Forward
                  </button>
                  <button
                    type="button"
                    onClick={() => seekBy(FAST_FORWARD_SECONDS)}
                    className="mf-chip border-ink-600 bg-ink-800 text-ink-100 hover:bg-ink-700"
                    title={`Fast Forward (${FAST_FORWARD_SECONDS} seconds)`}
                  >
                    <ChevronsRight className="w-3.5 h-3.5" />
                    Fast Forward
                  </button>
                  <button
                    type="button"
                    onClick={toggleFullScreen}
                    className="mf-chip border-ink-600 bg-ink-800 text-ink-100 hover:bg-ink-700"
                    title={isFullScreen ? 'Exit fullscreen' : 'Fullscreen'}
                  >
                    {isFullScreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
                    {isFullScreen ? 'Exit Fullscreen' : 'Fullscreen'}
                  </button>
                </div>
                {isFullScreen && (
                  <div className="flex flex-wrap items-center justify-center gap-1.5">
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-ink-300 mr-1">
                      <Gauge className="w-3 h-3 text-brand-400" />
                      Speed
                    </span>
                    {PLAYBACK_SPEEDS.map((speed) => (
                      <button
                        key={`fs-${speed}`}
                        type="button"
                        onClick={() => setPlaybackRate(speed)}
                        className={
                          playbackRate === speed
                            ? 'mf-pill-active'
                            : 'mf-pill bg-ink-800 text-ink-200 border-ink-600 hover:border-ink-400'
                        }
                        title={`${speed}× playback`}
                      >
                        {speed === 1 ? '1×' : `${speed}×`}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => void handleClose()}
                      className="mf-chip border-ink-600 bg-ink-800 text-ink-100 hover:bg-ink-700 ml-2"
                      title="Close player"
                    >
                      <X className="w-3.5 h-3.5" />
                      Close
                    </button>
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {!isFullScreen && (
          <div className="px-5 py-3 bg-white border-t border-ink-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-ink-600">
                <Gauge className="w-3.5 h-3.5 text-brand-600" />
                Speed
              </span>
              <div className="flex flex-wrap gap-1.5">
                {PLAYBACK_SPEEDS.map((speed) => (
                  <button
                    key={speed}
                    type="button"
                    onClick={() => setPlaybackRate(speed)}
                    className={playbackRate === speed ? 'mf-pill-active' : 'mf-pill-idle'}
                    title={`${speed}× playback`}
                  >
                    {speed === 1 ? '1×' : `${speed}×`}
                  </button>
                ))}
              </div>
              {resumeHint && <span className="text-[11px] text-brand-700 font-medium">{resumeHint}</span>}
            </div>
            <div className="flex items-center gap-2 justify-between sm:justify-end">
              <button type="button" onClick={toggleFullScreen} className="mf-btn-secondary">
                <Maximize2 className="w-3.5 h-3.5" />
                Fullscreen
              </button>
              <button type="button" onClick={() => void handleClose()} className="mf-btn-secondary">
                Close
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
