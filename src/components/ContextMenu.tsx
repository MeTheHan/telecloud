import { useEffect } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  CheckSquare,
  Download,
  Eye,
  FolderInput,
  FolderOpen,
  Info,
  Pencil,
  RotateCcw,
  Star,
  Trash2,
} from 'lucide-react';
import type { DriveItem } from '../types/drive';
import { useDriveStore } from '../store/useDriveStore';
import { t } from '../lib/i18n';
import { backdropVariants, sheetVariants, TG_SPRING } from '../lib/motion';

export interface ContextMenuProps {
  item: DriveItem | null;
  position: { x: number; y: number } | null;
  showSelect?: boolean;
  onClose: () => void;
  onRename: (item: DriveItem) => void;
  onMove: (item: DriveItem) => void;
  onOpenFolder: (folderId: string) => void;
}

function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / 1024 ** i).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

export function ContextMenu({
  item,
  position,
  showSelect = true,
  onClose,
  onRename,
  onMove,
  onOpenFolder,
}: ContextMenuProps) {
  const {
    locale,
    vaultMetaMap,
    selectedIds,
    setPreviewItemId,
    setDetailsItemId,
    toggleSelectItem,
    toggleStar,
    downloadItem,
    trashItem,
    restoreItem,
    permanentlyDeleteItem,
    showToast,
  } = useDriveStore();

  useEffect(() => {
    if (!item) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const onScroll = () => onClose();
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [item, onClose]);

  const handleAction = async (fn: () => void | Promise<void>) => {
    onClose();
    try {
      await fn();
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err));
    }
  };

  const displayName = item ? (vaultMetaMap[item.id]?.name ?? item.name) : '';
  const isTrashed = Boolean(item?.trashedAt !== null);
  const isSelected = Boolean(item && selectedIds.includes(item.id));

  // Clamp desktop popover position inside viewport
  const menuWidth = 236;
  const menuHeight = 340;
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  const left = position ? Math.max(12, Math.min(position.x, vw - menuWidth - 12)) : 12;
  const top = position ? Math.max(12, Math.min(position.y, vh - menuHeight - 12)) : 12;

  const menuContent = item && (
    <div className="py-1.5 text-sm">
      {!isTrashed ? (
        <>
          {item.type === 'folder' ? (
            <MenuRow
              icon={<FolderOpen className="w-4 h-4 text-sky-500" />}
              label={t('action.open', locale)}
              onClick={() => handleAction(() => onOpenFolder(item.id))}
            />
          ) : (
            <>
              <MenuRow
                icon={<Eye className="w-4 h-4 text-sky-500" />}
                label={t('action.preview', locale)}
                onClick={() => handleAction(() => setPreviewItemId(item.id))}
              />
              <MenuRow
                icon={<Download className="w-4 h-4 text-emerald-500" />}
                label={t('action.download', locale)}
                onClick={() => handleAction(() => downloadItem(item.id))}
              />
            </>
          )}
          <MenuRow
            icon={<Info className="w-4 h-4 text-indigo-400" />}
            label={t('action.details', locale)}
            onClick={() => handleAction(() => setDetailsItemId(item.id))}
          />
          {showSelect && (
            <MenuRow
              icon={<CheckSquare className="w-4 h-4 text-slate-400" />}
              label={isSelected ? t('action.deselect', locale) : t('action.select', locale)}
              onClick={() => handleAction(() => toggleSelectItem(item.id))}
            />
          )}
          <div className="my-1.5 border-t border-slate-200/80 dark:border-white/10" />
          <MenuRow
            icon={
              <Star
                className={`w-4 h-4 ${
                  item.starred ? 'text-amber-400 fill-amber-400' : 'text-slate-400'
                }`}
              />
            }
            label={item.starred ? t('action.unstar', locale) : t('action.star', locale)}
            onClick={() => handleAction(() => toggleStar(item.id))}
          />
          <MenuRow
            icon={<FolderInput className="w-4 h-4 text-slate-400" />}
            label={t('action.move', locale)}
            onClick={() => handleAction(() => onMove(item))}
          />
          <MenuRow
            icon={<Pencil className="w-4 h-4 text-slate-400" />}
            label={t('action.rename', locale)}
            onClick={() => handleAction(() => onRename(item))}
          />
          <div className="my-1.5 border-t border-slate-200/80 dark:border-white/10" />
          <MenuRow
            icon={<Trash2 className="w-4 h-4" />}
            label={t('action.trash', locale)}
            danger
            onClick={() => handleAction(() => trashItem(item.id))}
          />
        </>
      ) : (
        <>
          <MenuRow
            icon={<Info className="w-4 h-4 text-indigo-400" />}
            label={t('action.details', locale)}
            onClick={() => handleAction(() => setDetailsItemId(item.id))}
          />
          <MenuRow
            icon={<RotateCcw className="w-4 h-4 text-emerald-500" />}
            label={t('action.restore', locale)}
            onClick={() => handleAction(() => restoreItem(item.id))}
          />
          <div className="my-1.5 border-t border-slate-200/80 dark:border-white/10" />
          <MenuRow
            icon={<Trash2 className="w-4 h-4" />}
            label={t('action.deleteForever', locale)}
            danger
            onClick={() => handleAction(() => permanentlyDeleteItem(item.id))}
          />
        </>
      )}
    </div>
  );

  const isMobile = typeof window !== 'undefined' && window.innerWidth < 640;

  return (
    <AnimatePresence>
      {item && (
        <>
          {/* Click-catcher backdrop */}
          <motion.div
            variants={backdropVariants}
            initial="hidden"
            animate="visible"
            exit="exit"
            onClick={onClose}
            onContextMenu={(e) => {
              e.preventDefault();
              onClose();
            }}
            className="fixed inset-0 z-50 bg-black/40 sm:bg-transparent backdrop-blur-[2px] sm:backdrop-blur-none"
          />

          {isMobile ? (
            /* Mobile Telegram-style Action Sheet */
            <motion.div
              role="dialog"
              variants={sheetVariants}
              initial="hidden"
              animate="visible"
              exit="exit"
              className="fixed inset-x-0 bottom-0 z-50 rounded-t-[28px] bg-white dark:bg-slate-900 border-t border-slate-200/80 dark:border-white/12 shadow-2xl pb-safe"
            >
              <div className="flex justify-center pt-2.5 pb-1">
                <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700" />
              </div>
              <div className="px-5 py-2.5 border-b border-slate-200/70 dark:border-white/10">
                <div className="text-sm font-bold text-slate-900 dark:text-white truncate">
                  {displayName}
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  {item.type === 'folder' ? t('drive.folderType', locale) : formatBytes(item.size)}
                </div>
              </div>
              <div className="px-2 py-1">{menuContent}</div>
            </motion.div>
          ) : (
            /* Desktop floating glassmorphic popover */
            <motion.div
              role="menu"
              initial={{ opacity: 0, scale: 0.92, y: -6 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.94, y: -4 }}
              transition={TG_SPRING}
              style={{ left, top, width: menuWidth }}
              className="fixed z-50 rounded-2xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-2xl border border-slate-200/80 dark:border-white/12 shadow-2xl shadow-black/25 overflow-hidden"
            >
              <div className="px-3.5 py-2.5 border-b border-slate-200/70 dark:border-white/10">
                <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                  {displayName}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  {item.type === 'folder' ? t('drive.folderType', locale) : formatBytes(item.size)}
                </div>
              </div>
              {menuContent}
            </motion.div>
          )}
        </>
      )}
    </AnimatePresence>
  );
}

function MenuRow({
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
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className={`w-full flex items-center gap-3 px-3.5 py-2.5 sm:py-2 min-h-[44px] sm:min-h-[36px] text-left rounded-xl sm:rounded-none transition-colors cursor-pointer ${
        danger
          ? 'text-rose-500 hover:bg-rose-500/10'
          : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100/90 dark:hover:bg-white/10'
      }`}
    >
      {icon}
      <span className="font-medium text-[13.5px] sm:text-[13px]">{label}</span>
    </button>
  );
}
