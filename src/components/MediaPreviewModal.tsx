import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Download, FileText, Loader2, X } from 'lucide-react';
import { useDriveStore } from '../store/useDriveStore';
import { t } from '../lib/i18n';
import { backdropVariants, modalVariants } from '../lib/motion';

export function MediaPreviewModal() {
  const {
    locale,
    previewItemId,
    index,
    vaultMetaMap,
    setPreviewItemId,
    fetchItemBytes,
    downloadItem,
  } = useDriveStore();

  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [textContent, setTextContent] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const item = index.items.find((i) => i.id === previewItemId) ?? null;
  const resolvedName = item ? (vaultMetaMap[item.id]?.name ?? item.name) : '';
  const mime = item ? (vaultMetaMap[item.id]?.mimeType ?? item.mimeType) : '';

  const isImage = mime.startsWith('image/');
  const isAudio = mime.startsWith('audio/');
  const isPdf = mime === 'application/pdf';
  const isText = mime.startsWith('text/') || mime === 'application/json';
  const isWebVideo = mime === 'video/mp4' || mime === 'video/webm';
  const isVideo = mime.startsWith('video/');

  useEffect(() => {
    if (!item) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPreviewItemId(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [item, setPreviewItemId]);

  useEffect(() => {
    if (!item) return;
    if (isVideo && (item.isVault || !isWebVideo)) {
      return;
    }
    if (!isImage && !isAudio && !isPdf && !isText && !isWebVideo) {
      return;
    }

    let cancelled = false;
    let createdUrl: string | null = null;
    setLoading(true);
    setError(null);
    setTextContent(null);
    setObjectUrl(null);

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
  }, [item, mime, isImage, isAudio, isPdf, isText, isVideo, isWebVideo, fetchItemBytes]);

  return (
    <AnimatePresence>
      {item && (
        <motion.div
          variants={backdropVariants}
          initial="hidden"
          animate="visible"
          exit="exit"
          className="fixed inset-0 z-50 flex flex-col bg-slate-950/92 backdrop-blur-xl text-white pt-safe pb-safe"
        >
          <div className="flex items-center justify-between px-4 py-3 border-b border-white/10">
            <div className="min-w-0">
              <div className="font-semibold truncate text-sm">{resolvedName}</div>
              <div className="text-xs text-slate-400">{mime}</div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <motion.button
                type="button"
                whileTap={{ scale: 0.94 }}
                onClick={() => downloadItem(item.id)}
                className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-xs font-semibold cursor-pointer"
              >
                <Download className="w-4 h-4" />
                {t('action.download', locale)}
              </motion.button>
              <motion.button
                type="button"
                whileTap={{ scale: 0.88 }}
                onClick={() => setPreviewItemId(null)}
                className="p-2 rounded-xl hover:bg-white/10 cursor-pointer"
                aria-label="Close preview"
              >
                <X className="w-5 h-5" />
              </motion.button>
            </div>
          </div>

          <motion.div
            variants={modalVariants}
            initial="hidden"
            animate="visible"
            exit="exit"
            className="flex-1 flex items-center justify-center p-4 overflow-auto"
          >
            {loading ? (
              <div className="flex items-center gap-2.5 text-sm text-slate-300">
                <Loader2 className="w-5 h-5 animate-spin text-sky-400" />
                <span>{t('preview.loading', locale)}</span>
              </div>
            ) : error ? (
              <div className="text-sm text-rose-400">{error}</div>
            ) : isImage && objectUrl ? (
              <img
                src={objectUrl}
                alt={resolvedName}
                className="max-h-full max-w-full rounded-2xl object-contain shadow-2xl"
              />
            ) : isWebVideo && !item.isVault && objectUrl ? (
              <video src={objectUrl} controls playsInline className="max-h-full max-w-full rounded-2xl shadow-2xl" />
            ) : isAudio && objectUrl ? (
              <audio src={objectUrl} controls className="w-full max-w-md" />
            ) : isPdf && objectUrl ? (
              <iframe src={objectUrl} title={resolvedName} className="w-full h-full max-w-4xl rounded-2xl bg-white" />
            ) : isText && textContent !== null ? (
              <pre className="w-full max-w-3xl max-h-full overflow-auto rounded-2xl bg-slate-900 border border-white/10 p-5 text-xs sm:text-sm text-slate-200 whitespace-pre-wrap">
                {textContent}
              </pre>
            ) : (
              <div className="text-center max-w-sm space-y-3">
                <FileText className="w-12 h-12 mx-auto text-slate-500" />
                <p className="text-sm text-slate-300">
                  {isVideo && item.isVault
                    ? t('preview.vaultVideoHint', locale)
                    : t('preview.unsupported', locale)}
                </p>
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.95 }}
                  onClick={() => downloadItem(item.id)}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-sky-600 hover:bg-sky-500 text-sm font-semibold cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  {t('preview.downloadInstead', locale)}
                </motion.button>
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
