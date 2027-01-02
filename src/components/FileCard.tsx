import { useState } from 'react';
import { motion } from 'framer-motion';
import {
  Check,
  File,
  FileImage,
  FileText,
  Film,
  Folder,
  MoreHorizontal,
  Music,
  Star,
} from 'lucide-react';
import type { DriveItem, Locale } from '../types/drive';
import { useDriveStore } from '../store/useDriveStore';
import { getTagDisplay } from '../lib/tags';
import { t } from '../lib/i18n';
import { TELECLOUD_DRAG_MIME } from '../lib/folderUpload';
import { useItemThumbnail } from '../lib/thumbnails';
import { itemVariants, TG_SPRING } from '../lib/motion';

export function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / 1024 ** i).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

export function formatRelativeDate(ts: number, locale: Locale): string {
  const diff = Date.now() - ts;
  const oneDay = 24 * 60 * 60 * 1000;
  const bcp47 = locale === 'tr' ? 'tr-TR' : locale === 'ja' ? 'ja-JP' : 'en-US';
  if (diff < oneDay) return t('recent.today', locale);
  if (diff < 7 * oneDay) {
    try {
      return new Intl.DateTimeFormat(bcp47, {
        weekday: 'short',
      }).format(new Date(ts));
    } catch {
      return t('recent.thisWeek', locale);
    }
  }
  try {
    return new Intl.DateTimeFormat(bcp47, {
      day: 'numeric',
      month: 'short',
    }).format(new Date(ts));
  } catch {
    return new Date(ts).toLocaleDateString();
  }
}

export function ItemTypeIcon({
  item,
  mime,
  size = 'md',
}: {
  item: DriveItem;
  mime: string;
  size?: 'sm' | 'md' | 'lg';
}) {
  const cls = size === 'sm' ? 'w-5 h-5' : size === 'lg' ? 'w-10 h-10' : 'w-6 h-6';
  if (item.type === 'folder') {
    return <Folder className={`${cls} text-sky-500 fill-sky-500/20`} />;
  }
  if (mime.startsWith('image/')) return <FileImage className={`${cls} text-emerald-500`} />;
  if (mime.startsWith('video/')) return <Film className={`${cls} text-purple-500`} />;
  if (mime.startsWith('audio/')) return <Music className={`${cls} text-pink-500`} />;
  if (mime === 'application/pdf' || mime.startsWith('text/') || mime === 'application/json') {
    return <FileText className={`${cls} text-amber-500`} />;
  }
  return <File className={`${cls} text-slate-400`} />;
}

function tileTint(item: DriveItem, mime: string): string {
  if (item.type === 'folder') {
    return 'from-sky-500/18 via-blue-500/10 to-indigo-500/15 dark:from-sky-500/20 dark:to-indigo-500/10';
  }
  if (mime.startsWith('image/')) return 'from-emerald-500/18 to-teal-500/10';
  if (mime.startsWith('video/')) return 'from-purple-500/18 to-fuchsia-500/10';
  if (mime.startsWith('audio/')) return 'from-pink-500/18 to-rose-500/10';
  if (mime === 'application/pdf' || mime.startsWith('text/') || mime === 'application/json') {
    return 'from-amber-500/18 to-orange-500/10';
  }
  return 'from-slate-500/15 to-slate-500/5';
}

interface FileCardProps {
  item: DriveItem;
  index: number;
  displayName: string;
  mime: string;
  folderChildCount?: number;
  selected: boolean;
  focused?: boolean;
  selectionMode: boolean;
  onActivate: () => void;
  onSelect: (e: React.MouseEvent) => void;
  onOpenMenu: (pos: { x: number; y: number }) => void;
  onDropItemOntoFolder?: (draggedItemId: string, targetFolderId: string) => void;
}

export function FileCard({
  item,
  index,
  displayName,
  mime,
  folderChildCount,
  selected,
  focused = false,
  selectionMode,
  onActivate,
  onSelect,
  onOpenMenu,
  onDropItemOntoFolder,
}: FileCardProps) {
  const locale = useDriveStore((s) => s.locale);
  const fetchItemBytes = useDriveStore((s) => s.fetchItemBytes);
  const vaultMetaMap = useDriveStore((s) => s.vaultMetaMap);
  const [isDropTarget, setIsDropTarget] = useState(false);
  const itemTags = vaultMetaMap[item.id]?.tags ?? item.tags ?? [];
  const { url: thumbUrl, loading: thumbLoading, ref: thumbRef } = useItemThumbnail(
    item,
    mime,
    fetchItemBytes,
    item.trashedAt === null,
  );

  const handleCardClick = (e: React.MouseEvent) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey || selectionMode) {
      e.preventDefault();
      onSelect(e);
      return;
    }
    onActivate();
  };

  const handleContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    onOpenMenu({ x: e.clientX, y: e.clientY });
  };

  const handleMoreClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    onOpenMenu({ x: rect.right - 220, y: rect.bottom + 6 });
  };

  const subtitle =
    item.type === 'folder'
      ? t('drive.itemsCount', locale, { count: folderChildCount ?? 0 })
      : `${formatBytes(item.size)} · ${formatRelativeDate(item.updatedAt, locale)}`;

  const canDropHere = item.type === 'folder' && item.trashedAt === null && Boolean(onDropItemOntoFolder);

  return (
    <div
      draggable={item.trashedAt === null}
      onDragStart={(e) => {
        e.dataTransfer.setData(TELECLOUD_DRAG_MIME, item.id);
        e.dataTransfer.effectAllowed = 'move';
      }}
      onDragOver={(e) => {
        if (!canDropHere) return;
        if (e.dataTransfer.types.includes(TELECLOUD_DRAG_MIME)) {
          e.preventDefault();
          e.stopPropagation();
          e.dataTransfer.dropEffect = 'move';
          if (!isDropTarget) setIsDropTarget(true);
        }
      }}
      onDragLeave={(e) => {
        if (!canDropHere) return;
        if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
        setIsDropTarget(false);
      }}
      onDrop={(e) => {
        if (!canDropHere) return;
        const draggedId = e.dataTransfer.getData(TELECLOUD_DRAG_MIME);
        setIsDropTarget(false);
        if (draggedId && draggedId !== item.id) {
          e.preventDefault();
          e.stopPropagation();
          onDropItemOntoFolder?.(draggedId, item.id);
        }
      }}
    >
      <motion.div
        layout
        custom={index}
        variants={itemVariants}
        initial="hidden"
        animate="visible"
        exit="exit"
        whileHover={{ y: -2 }}
        whileTap={{ scale: 0.98 }}
        transition={TG_SPRING}
        onClick={handleCardClick}
        onContextMenu={handleContextMenu}
        className={`group relative flex flex-col rounded-2xl border overflow-hidden transition-all cursor-pointer select-none ${
          isDropTarget
            ? 'bg-sky-500/15 border-sky-400 ring-2 ring-sky-400 scale-[1.03] shadow-xl shadow-sky-500/25'
            : selected
              ? 'bg-sky-50/90 dark:bg-sky-500/15 border-sky-500/70 ring-2 ring-sky-500/30 shadow-lg shadow-sky-500/10'
              : focused
                ? 'bg-white/95 dark:bg-slate-900/75 border-sky-400/80 ring-2 ring-sky-400/40 shadow-lg shadow-sky-500/15'
                : 'bg-white/95 dark:bg-slate-900/70 border-slate-200/80 dark:border-white/10 hover:border-sky-400/50 hover:shadow-xl hover:shadow-sky-500/10'
        }`}
      >
      {/* Visual Preview / Icon Stage */}
      <div
        ref={thumbRef}
        className={`relative w-full aspect-[16/10] bg-gradient-to-br ${tileTint(item, mime)} flex items-center justify-center overflow-hidden`}
      >
        {thumbUrl ? (
          <motion.img
            src={thumbUrl}
            alt={displayName}
            initial={{ opacity: 0, scale: 1.03 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.25 }}
            className="w-full h-full object-cover group-hover:scale-[1.04] transition-transform duration-300"
          />
        ) : (
          <div className="relative flex items-center justify-center">
            {thumbLoading && (
              <div className="absolute inset-0 -m-8 rounded-full bg-white/15 animate-pulse" />
            )}
            <div className="w-14 h-14 rounded-2xl bg-white/70 dark:bg-slate-900/55 backdrop-blur-md border border-white/50 dark:border-white/10 flex items-center justify-center shadow-sm">
              <ItemTypeIcon item={item} mime={mime} size="lg" />
            </div>
          </div>
        )}

        {/* Top-left selection checkbox */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onSelect(e);
          }}
          aria-label={selected ? t('action.deselect', locale) : t('action.select', locale)}
          className={`absolute top-1 left-1 min-w-[44px] min-h-[44px] sm:min-w-[32px] sm:min-h-[32px] flex items-center justify-center rounded-xl transition-opacity cursor-pointer ${
            selected || selectionMode
              ? 'opacity-100'
              : 'opacity-0 group-hover:opacity-100 focus:opacity-100'
          }`}
        >
          <span
            className={`w-5 h-5 rounded-md flex items-center justify-center border transition-all ${
              selected
                ? 'bg-sky-500 border-sky-400 text-white shadow-sm'
                : 'bg-white/85 dark:bg-slate-900/80 border-slate-300 dark:border-white/25 backdrop-blur-md'
            }`}
          >
            {selected && <Check className="w-3.5 h-3.5 stroke-[3]" />}
          </span>
        </button>

        {/* Top-right star badge + overflow trigger (44px mobile touch target) */}
        <div className="absolute top-1 right-1 flex items-center gap-0.5">
          {item.starred && (
            <span
              className="w-7 h-7 rounded-lg bg-black/35 backdrop-blur-md flex items-center justify-center"
              aria-hidden="true"
            >
              <Star className="w-3.5 h-3.5 text-amber-400 fill-amber-400" />
            </span>
          )}
          <button
            type="button"
            onClick={handleMoreClick}
            aria-label={t('action.more', locale)}
            className="min-w-[44px] min-h-[44px] sm:min-w-[32px] sm:min-h-[32px] flex items-center justify-center rounded-xl text-slate-700 dark:text-white bg-white/75 dark:bg-slate-900/65 sm:opacity-0 sm:group-hover:opacity-100 sm:focus:opacity-100 hover:bg-white dark:hover:bg-slate-800 backdrop-blur-md border border-black/5 dark:border-white/10 shadow-sm transition-all cursor-pointer"
          >
            <MoreHorizontal className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Clean 2-line metadata footer + subtle tag pills */}
      <div className="px-3 py-2.5 min-w-0">
        <div
          translate="no"
          className="notranslate font-semibold text-[13px] text-slate-900 dark:text-slate-100 truncate"
        >
          {displayName}
        </div>
        <div className="flex items-center justify-between gap-2 mt-0.5">
          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
            {subtitle}
          </div>
          {itemTags.length > 0 && (
            <div className="flex items-center gap-1 shrink-0">
              {itemTags.slice(0, 3).map((tid) => {
                const td = getTagDisplay(tid, locale);
                return (
                  <span
                    key={tid}
                    title={td.label}
                    className={`w-2 h-2 rounded-full ${td.dot}`}
                  />
                );
              })}
            </div>
          )}
        </div>
      </div>
      </motion.div>
    </div>
  );
}
