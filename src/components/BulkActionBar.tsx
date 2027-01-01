import { AnimatePresence, motion } from 'framer-motion';
import { Archive, Download, FolderInput, RotateCcw, Star, Trash2, X } from 'lucide-react';
import type { DriveItem } from '../types/drive';
import { useDriveStore } from '../store/useDriveStore';
import { t } from '../lib/i18n';
import { TG_SPRING } from '../lib/motion';

interface BulkActionBarProps {
  items: DriveItem[];
  onRequestBatchMove: (ids: string[]) => void;
}

export function BulkActionBar({ items, onRequestBatchMove }: BulkActionBarProps) {
  const {
    locale,
    activeSection,
    selectedIds,
    clearSelection,
    batchStar,
    batchTrash,
    batchRestore,
    batchPermanentDelete,
    downloadItem,
    downloadItemsAsZip,
    showToast,
  } = useDriveStore();

  const selectedItems = items.filter((i) => selectedIds.includes(i.id));
  const activeIds = selectedItems.map((i) => i.id);
  const count = activeIds.length;
  const allStarred = selectedItems.length > 0 && selectedItems.every((i) => i.starred);
  const downloadableFiles = selectedItems.filter((i) => i.type === 'file');

  const run = async (fn: () => Promise<void> | void) => {
    try {
      await fn();
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <AnimatePresence>
      {count > 0 && (
        <motion.div
          initial={{ opacity: 0, y: 28, scale: 0.94 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 24, scale: 0.95 }}
          transition={TG_SPRING}
          className="fixed bottom-[84px] md:bottom-6 left-1/2 -translate-x-1/2 z-40 max-w-[94vw]"
        >
          <div className="flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 rounded-2xl bg-slate-900/95 dark:bg-slate-800/95 text-white backdrop-blur-2xl border border-white/15 shadow-2xl shadow-black/40">
            <span className="text-xs font-semibold px-2 py-1 rounded-lg bg-sky-500/20 text-sky-300 whitespace-nowrap">
              {t('bulk.selected', locale, { count })}
            </span>

            <div className="w-px h-5 bg-white/15 mx-0.5" />

            {activeSection === 'trash' ? (
              <>
                <BarButton
                  icon={<RotateCcw className="w-4 h-4 text-emerald-400" />}
                  label={t('action.restore', locale)}
                  onClick={() => void run(() => batchRestore(activeIds))}
                />
                <BarButton
                  icon={<Trash2 className="w-4 h-4 text-rose-400" />}
                  label={t('action.deleteForever', locale)}
                  danger
                  onClick={() => void run(() => batchPermanentDelete(activeIds))}
                />
              </>
            ) : (
              <>
                <BarButton
                  icon={
                    <Star
                      className={`w-4 h-4 ${
                        allStarred ? 'text-amber-400 fill-amber-400' : 'text-amber-300'
                      }`}
                    />
                  }
                  label={allStarred ? t('action.unstar', locale) : t('action.star', locale)}
                  onClick={() => void run(() => batchStar(activeIds, !allStarred))}
                />
                <BarButton
                  icon={<FolderInput className="w-4 h-4 text-sky-300" />}
                  label={t('action.move', locale)}
                  onClick={() => onRequestBatchMove(activeIds)}
                />
                {downloadableFiles.length > 0 && (
                  <BarButton
                    icon={<Download className="w-4 h-4 text-emerald-400" />}
                    label={t('action.download', locale)}
                    onClick={() =>
                      void run(async () => {
                        for (const f of downloadableFiles) {
                          await downloadItem(f.id);
                        }
                        clearSelection();
                      })
                    }
                  />
                )}
                <BarButton
                  icon={<Archive className="w-4 h-4 text-indigo-300" />}
                  label={t('action.downloadZip', locale)}
                  onClick={() =>
                    void run(async () => {
                      const packaged = await downloadItemsAsZip(activeIds);
                      showToast(
                        packaged > 0
                          ? t('zip.readyToast', locale, { count: packaged })
                          : t('zip.emptyToast', locale),
                      );
                      clearSelection();
                    })
                  }
                />
                <BarButton
                  icon={<Trash2 className="w-4 h-4 text-rose-400" />}
                  label={t('action.trash', locale)}
                  danger
                  onClick={() => void run(() => batchTrash(activeIds))}
                />
              </>
            )}

            <button
              type="button"
              onClick={clearSelection}
              aria-label={t('bulk.clear', locale)}
              className="p-2 min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[36px] flex items-center justify-center rounded-xl hover:bg-white/10 text-slate-300 hover:text-white transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function BarButton({
  icon,
  label,
  danger,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  danger?: boolean;
  onClick: () => void;
}) {
  return (
    <motion.button
      type="button"
      whileTap={{ scale: 0.93 }}
      onClick={onClick}
      aria-label={label}
      title={label}
      className={`flex items-center justify-center gap-1.5 px-2.5 py-2 min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-[36px] rounded-xl text-xs font-medium transition-colors cursor-pointer ${
        danger ? 'hover:bg-rose-500/20 text-rose-200' : 'hover:bg-white/10 text-slate-100'
      }`}
    >
      {icon}
      <span className="hidden sm:inline">{label}</span>
    </motion.button>
  );
}
