import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { CheckCircle2, CopyCheck, Trash2, X } from 'lucide-react';
import { useDriveStore } from '../store/useDriveStore';
import { findDuplicateGroups } from '../lib/duplicates';
import { t } from '../lib/i18n';
import { backdropVariants, modalVariants } from '../lib/motion';
import { formatBytes, formatRelativeDate } from './FileCard';

interface DuplicatesModalProps {
  open: boolean;
  onClose: () => void;
}

export function DuplicatesModal({ open, onClose }: DuplicatesModalProps) {
  const { locale, index, vaultKey, vaultMetaMap, batchTrash, showToast } = useDriveStore();
  const [busy, setBusy] = useState(false);

  const groups = useMemo(() => {
    const metaMap = new Map(Object.entries(vaultMetaMap));
    return findDuplicateGroups(index.items, metaMap, Boolean(vaultKey));
  }, [index.items, vaultMetaMap, vaultKey]);

  const extraIds = useMemo(
    () => groups.flatMap((g) => g.items.slice(1).map((i) => i.id)),
    [groups],
  );
  const totalReclaimable = useMemo(
    () => groups.reduce((s, g) => s + g.reclaimableBytes, 0),
    [groups],
  );

  const handleCleanAll = async () => {
    if (extraIds.length === 0 || busy) return;
    setBusy(true);
    try {
      await batchTrash(extraIds);
      showToast(t('dup.cleanedToast', locale, { count: extraIds.length }));
      onClose();
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          variants={backdropVariants}
          initial="hidden"
          animate="visible"
          exit="exit"
          onClick={onClose}
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-md flex items-center justify-center p-4"
        >
          <motion.div
            role="dialog"
            aria-label={t('dup.title', locale)}
            variants={modalVariants}
            initial="hidden"
            animate="visible"
            exit="exit"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-white/12 shadow-2xl overflow-hidden flex flex-col max-h-[82dvh]"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200/80 dark:border-white/10">
              <div className="flex items-center gap-2">
                <CopyCheck className="w-5 h-5 text-sky-500" />
                <h2 className="font-bold text-base text-slate-900 dark:text-white">
                  {t('dup.title', locale)}
                </h2>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="p-2 min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {groups.length === 0 ? (
                <div className="py-10 text-center space-y-2.5">
                  <CheckCircle2 className="w-11 h-11 text-emerald-500 mx-auto" />
                  <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                    {t('dup.empty', locale)}
                  </p>
                </div>
              ) : (
                <>
                  <div className="rounded-2xl bg-sky-500/10 border border-sky-500/20 px-4 py-3 text-xs font-semibold text-sky-700 dark:text-sky-300">
                    {t('dup.summary', locale, {
                      groups: groups.length,
                      count: extraIds.length,
                      size: formatBytes(totalReclaimable),
                    })}
                  </div>

                  <div className="space-y-3">
                    {groups.map((g) => (
                      <div
                        key={g.key}
                        className="rounded-2xl border border-slate-200/80 dark:border-white/10 p-3.5 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-sm text-slate-900 dark:text-white truncate">
                            {g.displayName}
                          </span>
                          <span className="text-xs text-slate-500 shrink-0">
                            {formatBytes(g.size)} × {g.items.length}
                          </span>
                        </div>
                        <div className="space-y-1 text-xs">
                          {g.items.map((item, idx) => (
                            <div
                              key={item.id}
                              className="flex items-center justify-between px-2.5 py-1.5 rounded-xl bg-slate-100/70 dark:bg-white/5"
                            >
                              <span className="text-slate-600 dark:text-slate-300">
                                {formatRelativeDate(item.updatedAt, locale)}
                              </span>
                              <span
                                className={`text-[11px] font-semibold ${
                                  idx === 0 ? 'text-emerald-500' : 'text-rose-400'
                                }`}
                              >
                                {idx === 0 ? t('dup.keepNewest', locale) : t('action.trash', locale)}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>

            {extraIds.length > 0 && (
              <div className="px-5 py-4 border-t border-slate-200/80 dark:border-white/10 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer"
                >
                  {t('drive.cancel', locale)}
                </button>
                <motion.button
                  type="button"
                  disabled={busy}
                  whileTap={{ scale: 0.96 }}
                  onClick={() => void handleCleanAll()}
                  className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold shadow-md shadow-rose-500/20 disabled:opacity-50 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>{t('dup.trashSelected', locale, { count: extraIds.length })}</span>
                </motion.button>
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
