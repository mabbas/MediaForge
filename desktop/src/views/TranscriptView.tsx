import React, { useEffect, useState } from 'react';
import { api, ApiError } from '../api/client';
import { TranscriptItem, ExtractTranscriptRequest } from '../types';
import {
  FileText,
  Download,
  Copy,
  Check,
  Languages,
  Sparkles,
  AlertCircle,
  RefreshCw,
  Loader2,
} from 'lucide-react';

export const TranscriptView: React.FC = () => {
  const [url, setUrl] = useState('');
  const [language, setLanguage] = useState('en');
  const [availableLanguages, setAvailableLanguages] = useState<string[]>(['en']);
  const [format, setFormat] = useState<'srt' | 'vtt' | 'txt' | 'json'>('srt');
  const [script, setScript] = useState<'default' | 'roman' | 'native'>('default');
  const [extractedContent, setExtractedContent] = useState<string | null>(null);
  const [transcriptsHistory, setTranscriptsHistory] = useState<TranscriptItem[]>([]);
  const [isExtracting, setIsExtracting] = useState(false);
  const [isFetchingLanguages, setIsFetchingLanguages] = useState(false);
  const [copied, setCopied] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const fetchHistory = async () => {
    try {
      const res = await api.listTranscripts({ page: 1, page_size: 20 });
      setTranscriptsHistory(res.transcripts || []);
    } catch {
      // Ignore
    }
  };

  useEffect(() => {
    fetchHistory();
  }, []);

  const handleFetchLanguages = async () => {
    if (!url.trim()) return;
    setIsFetchingLanguages(true);
    setErrorMessage(null);
    try {
      const res = await api.listTranscriptLanguages(url.trim());
      const langs = Object.keys(res.languages || {});
      if (langs.length > 0) {
        setAvailableLanguages(langs);
        if (!langs.includes(language)) {
          setLanguage(langs[0]);
        }
      }
    } catch (err: any) {
      setErrorMessage(err.message || 'Could not fetch available languages for this video');
    } finally {
      setIsFetchingLanguages(false);
    }
  };

  const handleExtract = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!url.trim()) return;

    setIsExtracting(true);
    setErrorMessage(null);
    setExtractedContent(null);

    try {
      const req: ExtractTranscriptRequest = {
        url: url.trim(),
        language,
        format,
        script: script !== 'default' ? script : undefined,
      };

      const res = await api.extractTranscript(req);
      if (res && res.content) {
        setExtractedContent(res.content);
        await fetchHistory();
      }
    } catch (err: any) {
      const msg = err instanceof ApiError ? err.detail : err.message || 'Transcript extraction failed';
      setErrorMessage(msg);
    } finally {
      setIsExtracting(false);
    }
  };

  const handleCopy = () => {
    if (!extractedContent) return;
    navigator.clipboard.writeText(extractedContent);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownloadFile = () => {
    if (!extractedContent) return;
    const blob = new Blob([extractedContent], { type: 'text/plain;charset=utf-8' });
    const blobUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = `transcript_${language}_${Date.now()}.${format}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(blobUrl);
  };

  return (
    <div className="max-w-4xl mx-auto space-y-5">
      <div className="mf-panel-pad">
        <h2 className="font-display text-lg font-bold text-ink-900 flex items-center gap-2">
          <FileText className="w-5 h-5 text-brand-600" />
          Video subtitles & transcripts
        </h2>
        <p className="text-sm text-ink-500 mt-1">
          Extract, romanize, and export subtitles and captions directly from video sources.
        </p>
      </div>

      <div className="mf-panel-pad flex items-start gap-3 text-sm text-ink-600">
        <Sparkles className="w-4 h-4 text-brand-600 shrink-0 mt-0.5" />
        <div>
          <span className="font-semibold text-ink-800">Subtitle extraction engine: </span>
          Currently extracting official and auto-generated captions via server-side yt-dlp. Deep neural Whisper AI
          speech-to-text is scheduled for server integration in an upcoming backend milestone.
        </div>
      </div>

      {errorMessage && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-100 flex items-start gap-3 text-rose-700 text-sm">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <span className="font-semibold">Error: </span>
            {errorMessage}
          </div>
        </div>
      )}

      <div className="mf-panel-pad space-y-4">
        <div className="flex items-center gap-2 text-ink-900 font-semibold text-sm">
          <Languages className="w-4 h-4 text-brand-600" />
          <span>Extract subtitles</span>
        </div>

        <form onSubmit={handleExtract} className="space-y-4">
          <div>
            <label className="mf-label">Source video URL</label>
            <div className="flex items-center gap-2">
              <input
                type="url"
                required
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://www.youtube.com/watch?v=..."
                className="mf-input flex-1 font-mono text-[13px]"
              />
              <button
                type="button"
                onClick={handleFetchLanguages}
                disabled={isFetchingLanguages || !url.trim()}
                className="mf-btn-secondary shrink-0"
              >
                {isFetchingLanguages ? 'Scanning…' : 'Detect languages'}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="mf-label">Language</label>
              <select value={language} onChange={(e) => setLanguage(e.target.value)} className="mf-select text-sm">
                {availableLanguages.map((lang) => (
                  <option key={lang} value={lang}>
                    {lang.toUpperCase()}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mf-label">Format</label>
              <select value={format} onChange={(e) => setFormat(e.target.value as any)} className="mf-select text-sm">
                <option value="srt">SubRip (.srt)</option>
                <option value="vtt">WebVTT (.vtt)</option>
                <option value="txt">Plain Text (.txt)</option>
                <option value="json">JSON (.json)</option>
              </select>
            </div>

            <div>
              <label className="mf-label">Script / romanization</label>
              <select value={script} onChange={(e) => setScript(e.target.value as any)} className="mf-select text-sm">
                <option value="default">Default Script</option>
                <option value="roman">Romanized / Latin</option>
                <option value="native">Native Alphabet</option>
              </select>
            </div>
          </div>

          <button type="submit" disabled={isExtracting} className="mf-btn-primary">
            {isExtracting ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Extracting transcript…</span>
              </>
            ) : (
              <>
                <FileText className="w-3.5 h-3.5" />
                <span>Extract transcript</span>
              </>
            )}
          </button>
        </form>
      </div>

      {extractedContent && (
        <div className="mf-panel overflow-hidden">
          <div className="px-5 py-3.5 border-b border-ink-100 bg-ink-50/70 flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-[0.08em] text-ink-600">
              Transcript output ({format.toUpperCase()})
            </span>
            <div className="flex items-center gap-2">
              <button onClick={handleCopy} className="mf-chip border-ink-200 bg-white text-ink-700">
                {copied ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                <span>{copied ? 'Copied!' : 'Copy'}</span>
              </button>
              <button onClick={handleDownloadFile} className="mf-chip border-brand-200 bg-brand-50 text-brand-700">
                <Download className="w-3 h-3" />
                Export file
              </button>
            </div>
          </div>
          <div className="p-4 bg-ink-50 max-h-96 overflow-y-auto">
            <pre className="text-xs text-ink-700 font-mono whitespace-pre-wrap select-text leading-relaxed">
              {extractedContent}
            </pre>
          </div>
        </div>
      )}

      <div className="mf-panel overflow-hidden">
        <div className="px-5 py-3.5 border-b border-ink-100 bg-ink-50/70 flex items-center justify-between">
          <h3 className="text-xs font-bold uppercase tracking-[0.08em] text-ink-600">Transcript history</h3>
          <button onClick={fetchHistory} className="mf-btn-ghost p-1.5" title="Refresh History">
            <RefreshCw className="w-3 h-3" />
          </button>
        </div>

        {transcriptsHistory.length === 0 ? (
          <div className="text-center py-8 text-ink-400 text-sm">
            No saved transcripts found for this account.
          </div>
        ) : (
          <div className="divide-y divide-ink-100">
            {transcriptsHistory.map((t) => (
              <div key={t.id} className="px-4 py-3 flex items-center justify-between hover:bg-ink-50/80 text-sm">
                <div>
                  <div className="font-mono text-ink-800">{t.url}</div>
                  <div className="text-[11px] text-ink-500 flex items-center gap-2 mt-0.5">
                    <span className="uppercase font-semibold text-brand-700">{t.language}</span>
                    <span>•</span>
                    <span>{t.format.toUpperCase()}</span>
                    <span>•</span>
                    <span>{t.word_count} words</span>
                  </div>
                </div>
                <div className="text-ink-400 text-[11px] font-mono">
                  {t.created_at ? new Date(t.created_at).toLocaleDateString() : ''}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
