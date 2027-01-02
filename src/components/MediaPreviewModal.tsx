import { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  FileText,
  Info,
  Loader2,
  Pencil,
  RotateCcw,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useDriveStore } from '../store/useDriveStore';
import { t } from '../lib/i18n';
import { getDaemonStreamUrl } from '../lib/daemonClient';
import {
  detectLanguageFromFilename,
  isEditableTextFile,
  tokenizeLine,
  type TokenKind,
} from '../lib/syntaxHighlight';
import { backdropVariants, modalVariants, TG_SPRING } from '../lib/motion';

const TOKEN_CLASSES: Record<TokenKind, string> = {
  keyword: 'text-sky-400 font-semibold',
  string: 'text-emerald-300',
  comment: 'text-slate-500 italic',
  number: 'text-amber-300',
  key: 'text-indigo-300',
  heading: 'text-sky-300 font-bold',
  plain: 'text-slate-200',
};

interface MediaPreviewModalProps {
  onEditNote?: (target: { itemId: string; initialName: string; initialContent: string }) => void;
}

export function MediaPreviewModal({ onEditNote }: MediaPreviewModalProps = {}) {
  const {
    locale,
    previewItemId,
    index,
    activeSection,
    currentFolderId,
    usingDaemonBridge,
    vaultKey,
    vaultMetaMap,
    setPreviewItemId,
    setDetailsItemId,
    fetchItemBytes,
    downloadItem,
  } = useDriveStore();

  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [textContent, setTextContent] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [copied, setCopied] = useState(false);

  const rawItem = index.items.find((i) => i.id === previewItemId) ?? null;
  const item = rawItem && rawItem.isVault && !vaultKey ? null : rawItem;
  const resolvedName = item ? (vaultMetaMap[item.id]?.name ?? item.name) : '';
  const mime = item ? (vaultMetaMap[item.id]?.mimeType ?? item.mimeType) : '';

  const isImage = mime.startsWith('image/');
  const isAudio = mime.startsWith('audio/');
  const isPdf = mime === 'application/pdf';
  const isText = item ? isEditableTextFile(resolvedName, mime) : false;
  const codeLang = item ? detectLanguageFromFilename(resolvedName, mime) : 'plain';
  const isWebVideo = mime === 'video/mp4' || mime === 'video/webm';
  const isVideo = mime.startsWith('video/');

  // Build ordered sibling list for prev/next navigation
  const siblingFileIds = useMemo(() => {
    if (!item) return [];
    const pool = index.items.filter((i) => {
      if (i.type !== 'file') return false;
      if (i.trashedAt !== null) return false;
      if (i.isVault && !vaultKey) return false;
      if (activeSection === 'media') {
        const m = vaultMetaMap[i.id]?.mimeType ?? i.mimeType;
        return !i.isVault && (m.startsWith('image/') || m.startsWith('video/'));
      }
      if (activeSection === 'recent') {
        return !i.isVault;
      }
      if (activeSection === 'starred') {
        return i.starred;
      }
      return i.isVault === item.isVault && i.parentId === (item.parentId ?? currentFolderId);
    });
    return pool.map((i) => i.id);
  }, [item, index.items, vaultKey, activeSection, currentFolderId, vaultMetaMap]);

  const currentIdx = item ? siblingFileIds.indexOf(item.id) : -1;
  const hasPrev = siblingFileIds.length > 1 && currentIdx !== -1;
  const hasNext = siblingFileIds.length > 1 && currentIdx !== -1;

  const goPrev = useCallback(() => {
    if (!hasPrev) return;
    const prevIdx = (currentIdx - 1 + siblingFileIds.length) % siblingFileIds.length;
    setPreviewItemId(siblingFileIds[prevIdx]);
  }, [hasPrev, currentIdx, siblingFileIds, setPreviewItemId]);

  const goNext = useCallback(() => {
    if (!hasNext) return;
    const nextIdx = (currentIdx + 1) % siblingFileIds.length;
    setPreviewItemId(siblingFileIds[nextIdx]);
  }, [hasNext, currentIdx, siblingFileIds, setPreviewItemId]);

  useEffect(() => {
    setZoom(1);
    setCopied(false);
  }, [previewItemId]);

  useEffect(() => {
    if (!item) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const state = useDriveStore.getState();
      if (state.commandPaletteOpen || state.detailsItemId) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === 'Escape') setPreviewItemId(null);
      else if (e.key === 'ArrowLeft') goPrev();
      else if (e.key === 'ArrowRight') goNext();
      else if (e.key === '+' || e.key === '=') setZoom((z) => Math.min(3, +(z + 0.25).toFixed(2)));
      else if (e.key === '-') setZoom((z) => Math.max(0.5, +(z - 0.25).toFixed(2)));
      else if (e.key === '0') setZoom(1);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [item, setPreviewItemId, goPrev, goNext]);

  useEffect(() => {
    // Always reset previous file state BEFORE early returns (unsupported files, Vault videos, close)
    setError(null);
    setTextContent(null);
    setObjectUrl(null);
    setLoading(false);

    if (!item) return;
    if (isVideo && (item.isVault || !isWebVideo)) {
      return;
    }
    if (!isImage && !isAudio && !isPdf && !isText && !isWebVideo) {
      return;
    }

    // In Desktop SSO mode, stream non-Vault web videos directly from the local cache-backed daemon (HTTP 206 Range)
    if (isWebVideo && !item.isVault && usingDaemonBridge) {
      const streamUrl = getDaemonStreamUrl(item.id);
      if (streamUrl) {
        setObjectUrl(streamUrl);
        return;
      }
    }

    let cancelled = false;
    let createdUrl: string | null = null;
    setLoading(true);

    fetchItemBytes(item.id)
      .then((bytes) => {
        if (cancelled) return;
        if (isText) {
          setTextContent(new TextDecoder().decode(bytes));
        } else {
          const copy = new Uint8Array(bytes.byteLength);
          copy.set(bytes);
          const blob = new Blob([copy.buffer], { type: mime });
          createdUrl = URL.createObjectURL(blob);
          setObjectUrl(createdUrl);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : String(err));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [item, mime, isImage, isAudio, isPdf, isText, isVideo, isWebVideo, usingDaemonBridge, fetchItemBytes]);

  const handleCopyText = async () => {
    if (textContent === null) return;
    try {
      await navigator.clipboard?.writeText(textContent);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard denial
    }
  };

  return (
    <AnimatePresence>
      {item && (
        <motion.div
          variants={backdropVariants}
          initial="hidden"
          animate="visible"
          exit="exit"
          className="fixed inset-0 z-50 flex flex-col bg-[#050914]/[0.97] backdrop-blur-2xl text-white pt-safe pb-safe"
        >
          {/* Solid top chrome — zero sidebar bleed-through */}
          <div className="flex items-center justify-between px-4 py-3 bg-[#070d1d]/95 border-b border-white/10">
            <div className="min-w-0 pr-3">
              <div translate="no" className="notranslate font-semibold truncate text-sm text-white">
                {resolvedName}
              </div>
              <div className="text-xs text-slate-400 flex items-center gap-2">
                <span>{mime}</span>
                {siblingFileIds.length > 1 && currentIdx !== -1 && (
                  <span className="text-slate-500">
                    • {currentIdx + 1} / {siblingFileIds.length}
                  </span>
                )}
              </div>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              {isImage && objectUrl && (
                <div className="hidden sm:flex items-center gap-0.5 mr-1 px-1.5 py-1 rounded-xl bg-white/5 border border-white/10">
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.max(0.5, +(z - 0.25).toFixed(2)))}
                    className="p-1.5 rounded-lg hover:bg-white/10 cursor-pointer"
                    aria-label="Zoom out"
                  >
                    <ZoomOut className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setZoom(1)}
                    className="px-2 text-[11px] font-semibold text-slate-300 hover:text-white cursor-pointer"
                    title="Reset zoom"
                  >
                    {Math.round(zoom * 100)}%
                  </button>
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.min(3, +(z + 0.25).toFixed(2)))}
                    className="p-1.5 rounded-lg hover:bg-white/10 cursor-pointer"
                    aria-label="Zoom in"
                  >
                    <ZoomIn className="w-3.5 h-3.5" />
                  </button>
                  {zoom !== 1 && (
                    <button
                      type="button"
                      onClick={() => setZoom(1)}
                      className="p-1.5 rounded-lg hover:bg-white/10 cursor-pointer"
                      aria-label="Reset zoom"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              )}

              {isText && textContent !== null && onEditNote && (
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.94 }}
                  onClick={() => {
                    const target = {
                      itemId: item.id,
                      initialName: resolvedName,
                      initialContent: textContent,
                    };
                    setPreviewItemId(null);
                    onEditNote(target);
                  }}
                  className="flex items-center gap-1.5 px-3 py-2 min-h-[38px] rounded-xl bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-400/30 text-indigo-200 text-xs font-semibold cursor-pointer"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span>{t('action.editNote', locale)}</span>
                </motion.button>
              )}

              {isText && textContent !== null && (
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.94 }}
                  onClick={handleCopyText}
                  className="flex items-center gap-1.5 px-3 py-2 min-h-[38px] rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold cursor-pointer"
                >
                  {copied ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copied ? t('action.copied', locale) : t('action.copyText', locale)}</span>
                </motion.button>
              )}

              <motion.button
                type="button"
                whileTap={{ scale: 0.92 }}
                onClick={() => setDetailsItemId(item.id)}
                className="p-2 min-w-[44px] min-h-[44px] sm:min-w-[38px] sm:min-h-[38px] flex items-center justify-center rounded-xl hover:bg-white/10 text-slate-300 hover:text-white cursor-pointer"
                aria-label={t('action.details', locale)}
                title={t('action.details', locale)}
              >
                <Info className="w-4 h-4" />
              </motion.button>

              <motion.button
                type="button"
                whileTap={{ scale: 0.94 }}
                onClick={() => downloadItem(item.id)}
                className="flex items-center gap-1.5 px-3.5 py-2 min-h-[44px] sm:min-h-[38px] rounded-xl bg-gradient-to-r from-sky-500 to-indigo-500 hover:from-sky-400 hover:to-indigo-400 text-xs font-semibold shadow-md shadow-sky-500/20 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span className="hidden sm:inline">{t('action.download', locale)}</span>
              </motion.button>

              <motion.button
                type="button"
                whileTap={{ scale: 0.88 }}
                onClick={() => setPreviewItemId(null)}
                className="p-2 min-w-[44px] min-h-[44px] sm:min-w-[38px] sm:min-h-[38px] flex items-center justify-center rounded-xl hover:bg-white/10 cursor-pointer"
                aria-label="Close preview"
              >
                <X className="w-5 h-5" />
              </motion.button>
            </div>
          </div>

          {/* Main preview canvas with prev/next arrows */}
          <div className="relative flex-1 flex items-center justify-center p-4 sm:p-8 overflow-auto">
            {hasPrev && (
              <motion.button
                type="button"
                whileHover={{ scale: 1.06 }}
                whileTap={{ scale: 0.92 }}
                onClick={goPrev}
                aria-label="Previous file"
                className="fixed left-3 sm:left-5 top-1/2 -translate-y-1/2 z-20 p-2.5 sm:p-3 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full bg-white/10 hover:bg-white/20 border border-white/15 backdrop-blur-xl text-white shadow-xl cursor-pointer"
              >
                <ChevronLeft className="w-5 h-5" />
              </motion.button>
            )}

            {hasNext && (
              <motion.button
                type="button"
                whileHover={{ scale: 1.06 }}
                whileTap={{ scale: 0.92 }}
                onClick={goNext}
                aria-label="Next file"
                className="fixed right-3 sm:right-5 top-1/2 -translate-y-1/2 z-20 p-2.5 sm:p-3 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full bg-white/10 hover:bg-white/20 border border-white/15 backdrop-blur-xl text-white shadow-xl cursor-pointer"
              >
                <ChevronRight className="w-5 h-5" />
              </motion.button>
            )}

            <motion.div
              key={item.id}
              variants={modalVariants}
              initial="hidden"
              animate="visible"
              exit="exit"
              className="w-full h-full flex items-center justify-center"
            >
              {loading ? (
                <div className="flex items-center gap-2.5 text-sm text-slate-300">
                  <Loader2 className="w-5 h-5 animate-spin text-sky-400" />
                  <span>{t('preview.loading', locale)}</span>
                </div>
              ) : error ? (
                <div className="text-sm text-rose-400">{error}</div>
              ) : isImage && objectUrl ? (
                <motion.img
                  src={objectUrl}
                  alt={resolvedName}
                  animate={{ scale: zoom }}
                  transition={TG_SPRING}
                  onDoubleClick={() => setZoom((z) => (z > 1 ? 1 : 2))}
                  className="max-w-full max-h-full object-contain rounded-2xl shadow-2xl cursor-zoom-in select-none"
                />
              ) : isWebVideo && !item.isVault && objectUrl ? (
                <video
                  src={objectUrl}
                  controls
                  autoPlay
                  className="max-w-full max-h-full rounded-2xl shadow-2xl"
                />
              ) : isAudio && objectUrl ? (
                <div className="w-full max-w-md p-6 rounded-2xl bg-slate-900 border border-white/10 space-y-4 text-center shadow-2xl">
                  <div className="font-semibold text-sm">{resolvedName}</div>
                  <audio src={objectUrl} controls className="w-full" />
                </div>
              ) : isPdf && objectUrl ? (
                <iframe
                  src={objectUrl}
                  title={resolvedName}
                  className="w-full h-full max-w-4xl rounded-2xl bg-white shadow-2xl"
                />
              ) : isText && textContent !== null ? (
                <div
                  translate="no"
                  className="notranslate w-full max-w-4xl max-h-full overflow-auto p-4 sm:p-5 rounded-2xl bg-[#0b1224] border border-white/10 text-xs sm:text-[13px] font-mono shadow-2xl"
                >
                  <div className="space-y-0.5">
                    {textContent.split(/\r?\n/).map((line, lineIdx) => (
                      <div key={lineIdx} className="flex gap-4 leading-relaxed">
                        <span className="select-none text-slate-600 text-right w-8 shrink-0">
                          {lineIdx + 1}
                        </span>
                        <span className="whitespace-pre-wrap break-words flex-1">
                          {line === ''
                            ? '\u00A0'
                            : tokenizeLine(line, codeLang).map((tok, tokIdx) => (
                                <span key={tokIdx} className={TOKEN_CLASSES[tok.kind]}>
                                  {tok.text}
                                </span>
                              ))}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="text-center space-y-3 max-w-sm">
                  <div className="mx-auto w-14 h-14 rounded-2xl bg-white/10 flex items-center justify-center">
                    <FileText className="w-7 h-7 text-slate-300" />
                  </div>
                  <p className="text-sm text-slate-300">
                    {isVideo && item.isVault
                      ? t('preview.vaultVideoHint', locale)
                      : t('preview.unsupported', locale)}
                  </p>
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.96 }}
                    onClick={() => downloadItem(item.id)}
                    className="px-4 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-sm font-semibold cursor-pointer"
                  >
                    {t('preview.downloadInstead', locale)}
                  </motion.button>
                </div>
              )}
            </motion.div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
