import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { Clock, Folder, MoreHorizontal, Star } from 'lucide-react';
import type { DriveItem } from '../types/drive';
import { useDriveStore } from '../store/useDriveStore';
import { t } from '../lib/i18n';
import { useItemThumbnail } from '../lib/thumbnails';
import { itemVariants, TG_SPRING } from '../lib/motion';
import { formatBytes, formatRelativeDate, ItemTypeIcon } from './FileCard';
import { ContextMenu } from './ContextMenu';

function RecentRow({
  item,
  idx,
  onOpen,
  onMenu,
}: {
  item: DriveItem;
  idx: number;
  onOpen: () => void;
  onMenu: (pos: { x: number; y: number }) => void;
}) {
  const locale = useDriveStore((s) => s.locale);
  const fetchItemBytes = useDriveStore((s) => s.fetchItemBytes);
  const { url, ref } = useItemThumbnail(item, item.mimeType, fetchItemBytes, true);

  return (
    <motion.div
      custom={idx}
      variants={itemVariants}
      initial="hidden"
      animate="visible"
      whileTap={{ scale: 0.99 }}
      transition={TG_SPRING}
      onClick={onOpen}
      onContextMenu={(e) => {
        e.preventDefault();
        onMenu({ x: e.clientX, y: e.clientY });
      }}
      className="group flex items-center gap-3 px-3.5 py-2.5 rounded-2xl bg-white/90 dark:bg-slate-900/65 border border-slate-200/80 dark:border-white/10 hover:border-sky-400/50 hover:shadow-md transition-all cursor-pointer"
    >
      <div
        ref={ref}
        className="w-11 h-11 rounded-xl overflow-hidden bg-slate-100 dark:bg-white/5 flex items-center justify-center shrink-0"
      >
        {url ? (
          <img src={url} alt="" className="w-full h-full object-cover" />
        ) : (
          <ItemTypeIcon item={item} mime={item.mimeType} size="md" />
        )}
      </div>

      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span className="font-semibold text-sm text-slate-900 dark:text-slate-100 truncate">
            {item.name}
          </span>
          {item.starred && <Star className="w-3.5 h-3.5 text-amber-400 fill-amber-400 shrink-0" />}
        </div>
        <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
          {formatBytes(item.size)} · {formatRelativeDate(item.updatedAt, locale)}
        </div>
      </div>

      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          const r = e.currentTarget.getBoundingClientRect();
          onMenu({ x: r.right - 220, y: r.bottom + 6 });
        }}
        aria-label={t('action.more', locale)}
        className="min-w-[44px] min-h-[44px] sm:min-w-[34px] sm:min-h-[34px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10 transition-colors cursor-pointer"
      >
        <MoreHorizontal className="w-4 h-4" />
      </button>
    </motion.div>
  );
}

export function RecentView() {
  const {
    locale,
    index,
    searchQuery,
    setPreviewItemId,
    setSection,
    setCurrentFolderId,
    renameItem,
    moveItem,
    showToast,
  } = useDriveStore();

  const [menuState, setMenuState] = useState<{
    item: DriveItem;
    pos: { x: number; y: number };
  } | null>(null);
  const [renaming, setRenaming] = useState<DriveItem | null>(null);
  const [renameVal, setRenameVal] = useState('');
  const [moving, setMoving] = useState<DriveItem | null>(null);

  const recentFiles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return index.items
      .filter((i) => {
        if (i.type !== 'file' || i.trashedAt !== null || i.isVault) return false;
        if (q && !i.name.toLowerCase().includes(q)) return false;
        return true;
      })
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, 30);
  }, [index.items, searchQuery]);

  const buckets = useMemo(() => {
    const now = Date.now();
    const oneDay = 24 * 60 * 60 * 1000;
    const today: DriveItem[] = [];
    const thisWeek: DriveItem[] = [];
    const earlier: DriveItem[] = [];
    for (const item of recentFiles) {
      const age = now - item.updatedAt;
      if (age < oneDay) today.push(item);
      else if (age < 7 * oneDay) thisWeek.push(item);
      else earlier.push(item);
    }
    return [
      { key: 'today', label: t('recent.today', locale), items: today },
      { key: 'week', label: t('recent.thisWeek', locale), items: thisWeek },
      { key: 'earlier', label: t('recent.earlier', locale), items: earlier },
    ].filter((b) => b.items.length > 0);
  }, [recentFiles, locale]);

  const handleRenameSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renaming || !renameVal.trim()) return;
    try {
      await renameItem(renaming.id, renameVal);
      setRenaming(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="h-full flex flex-col">
      <div className="flex items-center justify-between px-4 md:px-6 py-3.5 border-b border-slate-200/70 dark:border-white/5">
        <div>
          <h1 className="text-base font-bold text-slate-900 dark:text-white">
            {t('recent.title', locale)}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {t('drive.itemsCount', locale, { count: recentFiles.length })}
          </p>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-4 md:px-6 py-5 pb-28 md:pb-10 space-y-6">
        {buckets.length === 0 ? (
          <div className="h-full min-h-[260px] flex flex-col items-center justify-center text-center px-6">
            <div className="w-16 h-16 rounded-3xl bg-sky-500/15 border border-sky-500/20 flex items-center justify-center mb-4">
              <Clock className="w-8 h-8 text-sky-500" />
            </div>
            <p className="font-semibold text-slate-800 dark:text-slate-200">
              {t('recent.empty', locale)}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-xs">
              {t('recent.emptyHint', locale)}
            </p>
          </div>
        ) : (
          buckets.map((bucket) => (
            <section key={bucket.key} className="space-y-2.5">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                {bucket.label}
              </h2>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
                {bucket.items.map((item, idx) => (
                  <RecentRow
                    key={item.id}
                    item={item}
                    idx={idx}
                    onOpen={() => setPreviewItemId(item.id)}
                    onMenu={(pos) => setMenuState({ item, pos })}
                  />
                ))}
              </div>
            </section>
          ))
        )}
      </div>

      <ContextMenu
        item={menuState?.item ?? null}
        position={menuState?.pos ?? null}
        showSelect={false}
        onClose={() => setMenuState(null)}
        onRename={(item) => {
          setRenaming(item);
          setRenameVal(item.name);
        }}
        onMove={(item) => setMoving(item)}
        onOpenFolder={(id) => {
          setSection('files');
          setCurrentFolderId(id);
        }}
      />

      {moving && (
        <div
          onClick={() => setMoving(null)}
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-md flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-white/10 p-5 space-y-3 shadow-2xl"
          >
            <h3 className="font-bold text-base">
              {t('action.move', locale)}: {moving.name}
            </h3>
            <div className="space-y-1 max-h-60 overflow-y-auto">
              <button
                type="button"
                onClick={async () => {
                  try {
                    await moveItem(moving.id, 'root');
                    setMoving(null);
                  } catch (err) {
                    showToast(err instanceof Error ? err.message : String(err));
                  }
                }}
                className="w-full flex items-center gap-2 px-3 py-2.5 min-h-[44px] rounded-xl hover:bg-slate-100 dark:hover:bg-white/10 text-sm cursor-pointer"
              >
                <Folder className="w-4 h-4 text-sky-500" />
                <span>{t('drive.root', locale)}</span>
              </button>
              {index.items
                .filter((f) => f.type === 'folder' && f.trashedAt === null && !f.isVault)
                .map((folder) => (
                  <button
                    key={folder.id}
                    type="button"
                    onClick={async () => {
                      try {
                        await moveItem(moving.id, folder.id);
                        setMoving(null);
                      } catch (err) {
                        showToast(err instanceof Error ? err.message : String(err));
                      }
                    }}
                    className="w-full flex items-center gap-2 px-3 py-2.5 min-h-[44px] rounded-xl hover:bg-slate-100 dark:hover:bg-white/10 text-sm cursor-pointer"
                  >
                    <Folder className="w-4 h-4 text-sky-500" />
                    <span className="truncate">{folder.name}</span>
                  </button>
                ))}
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setMoving(null)}
                className="px-3.5 py-2 rounded-xl text-sm text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer"
              >
                {t('drive.cancel', locale)}
              </button>
            </div>
          </div>
        </div>
      )}

      {renaming && (
        <div
          onClick={() => setRenaming(null)}
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-md flex items-center justify-center p-4"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleRenameSubmit}
            className="w-full max-w-sm rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-white/10 p-5 space-y-4 shadow-2xl"
          >
            <h3 className="font-bold text-base">{t('action.rename', locale)}</h3>
            <input
              autoFocus
              type="text"
              value={renameVal}
              onChange={(e) => setRenameVal(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-white/10 text-sm outline-none focus:border-sky-500"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRenaming(null)}
                className="px-3.5 py-2 rounded-xl text-sm text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer"
              >
                {t('drive.cancel', locale)}
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-sm font-semibold cursor-pointer"
              >
                {t('drive.save', locale)}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
