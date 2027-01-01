import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Film, Folder, Image as ImageIcon, MoreHorizontal, Play, Star } from 'lucide-react';
import type { DriveItem, MediaFilter } from '../types/drive';
import { useDriveStore } from '../store/useDriveStore';
import { t } from '../lib/i18n';
import { useItemThumbnail } from '../lib/thumbnails';
import { TG_SPRING } from '../lib/motion';
import { formatBytes } from './FileCard';
import { ContextMenu } from './ContextMenu';

function MediaTile({
  item,
  onOpen,
  onMenu,
}: {
  item: DriveItem;
  onOpen: () => void;
  onMenu: (pos: { x: number; y: number }) => void;
}) {
  const locale = useDriveStore((s) => s.locale);
  const fetchItemBytes = useDriveStore((s) => s.fetchItemBytes);
  const { url, ref } = useItemThumbnail(item, item.mimeType, fetchItemBytes, true);
  const isVideo = item.mimeType.startsWith('video/');

  return (
    <motion.div
      layout
      initial={{ opacity: 0, scale: 0.94 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.92 }}
      transition={TG_SPRING}
      whileHover={{ y: -2 }}
      whileTap={{ scale: 0.97 }}
      onClick={onOpen}
      onContextMenu={(e) => {
        e.preventDefault();
        onMenu({ x: e.clientX, y: e.clientY });
      }}
      className="group relative aspect-square rounded-2xl overflow-hidden bg-slate-200/70 dark:bg-slate-800/80 border border-slate-200/80 dark:border-white/10 shadow-sm hover:shadow-xl hover:shadow-sky-500/15 cursor-pointer"
    >
      <div ref={ref} className="w-full h-full flex items-center justify-center">
        {url ? (
          <img
            src={url}
            alt={item.name}
            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
          />
        ) : (
          <div className="w-full h-full bg-gradient-to-br from-purple-500/20 via-indigo-500/15 to-sky-500/20 flex items-center justify-center">
            {isVideo ? (
              <Film className="w-9 h-9 text-purple-400" />
            ) : (
              <ImageIcon className="w-9 h-9 text-emerald-400" />
            )}
          </div>
        )}
      </div>

      {/* Video play badge */}
      {isVideo && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
          <div className="w-11 h-11 rounded-full bg-black/55 backdrop-blur-md border border-white/25 flex items-center justify-center text-white shadow-lg">
            <Play className="w-5 h-5 fill-white ml-0.5" />
          </div>
        </div>
      )}

      {/* Top right controls */}
      <div className="absolute top-1.5 right-1.5 flex items-center gap-1">
        {item.starred && (
          <span className="w-6 h-6 rounded-lg bg-black/45 backdrop-blur-md flex items-center justify-center">
            <Star className="w-3.5 h-3.5 text-amber-400 fill-amber-400" />
          </span>
        )}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            const r = e.currentTarget.getBoundingClientRect();
            onMenu({ x: r.right - 220, y: r.bottom + 6 });
          }}
          aria-label={t('action.more', locale)}
          className="min-w-[44px] min-h-[44px] sm:min-w-[30px] sm:min-h-[30px] flex items-center justify-center rounded-xl bg-black/45 text-white sm:opacity-0 sm:group-hover:opacity-100 hover:bg-black/65 backdrop-blur-md transition-opacity cursor-pointer"
        >
          <MoreHorizontal className="w-4 h-4" />
        </button>
      </div>

      {/* Bottom glass gradient caption */}
      <div className="absolute inset-x-0 bottom-0 px-2.5 py-2 bg-gradient-to-t from-black/80 via-black/35 to-transparent text-white">
        <div className="text-[11.5px] font-semibold truncate">{item.name}</div>
        <div className="text-[10px] text-slate-300">{formatBytes(item.size)}</div>
      </div>
    </motion.div>
  );
}

export function MediaGalleryView() {
  const {
    locale,
    index,
    searchQuery,
    mediaFilter,
    setMediaFilter,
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

  const mediaItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return index.items
      .filter((i) => {
        if (i.type !== 'file' || i.trashedAt !== null || i.isVault) return false;
        const isImg = i.mimeType.startsWith('image/');
        const isVid = i.mimeType.startsWith('video/');
        if (!isImg && !isVid) return false;
        if (mediaFilter === 'image' && !isImg) return false;
        if (mediaFilter === 'video' && !isVid) return false;
        if (q && !i.name.toLowerCase().includes(q)) return false;
        return true;
      })
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }, [index.items, searchQuery, mediaFilter]);

  const buckets = useMemo(() => {
    const now = Date.now();
    const oneDay = 24 * 60 * 60 * 1000;
    const today: DriveItem[] = [];
    const thisWeek: DriveItem[] = [];
    const earlier: DriveItem[] = [];
    for (const item of mediaItems) {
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
  }, [mediaItems, locale]);

  const filters: Array<{ id: MediaFilter; label: string }> = [
    { id: 'all', label: t('media.all', locale) },
    { id: 'image', label: t('media.photos', locale) },
    { id: 'video', label: t('media.videos', locale) },
  ];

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
      {/* Header & spring filter pills */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 md:px-6 py-3.5 border-b border-slate-200/70 dark:border-white/5">
        <div>
          <h1 className="text-base font-bold text-slate-900 dark:text-white">
            {t('media.title', locale)}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {t('drive.itemsCount', locale, { count: mediaItems.length })}
          </p>
        </div>

        <div className="inline-flex items-center p-1 rounded-2xl bg-slate-200/70 dark:bg-white/5 border border-slate-200/80 dark:border-white/10">
          {filters.map((f) => {
            const active = mediaFilter === f.id;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => setMediaFilter(f.id)}
                className={`relative px-3.5 py-1.5 min-h-[36px] rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                  active
                    ? 'text-sky-700 dark:text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="media-filter-pill"
                    transition={TG_SPRING}
                    className="absolute inset-0 rounded-xl bg-white dark:bg-sky-500/25 shadow-sm border border-sky-500/20"
                  />
                )}
                <span className="relative z-10">{f.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Gallery body */}
      <div className="flex-1 overflow-y-auto px-4 md:px-6 py-5 pb-28 md:pb-10 space-y-6">
        {buckets.length === 0 ? (
          <div className="h-full min-h-[260px] flex flex-col items-center justify-center text-center px-6">
            <div className="w-16 h-16 rounded-3xl bg-gradient-to-br from-emerald-500/15 to-purple-500/15 border border-slate-200/80 dark:border-white/10 flex items-center justify-center mb-4">
              <ImageIcon className="w-8 h-8 text-emerald-500" />
            </div>
            <p className="font-semibold text-slate-800 dark:text-slate-200">
              {t('media.empty', locale)}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-xs">
              {t('media.emptyHint', locale)}
            </p>
          </div>
        ) : (
          buckets.map((bucket) => (
            <section key={bucket.key} className="space-y-3">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                {bucket.label}
              </h2>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
                <AnimatePresence mode="popLayout">
                  {bucket.items.map((item) => (
                    <MediaTile
                      key={item.id}
                      item={item}
                      onOpen={() => setPreviewItemId(item.id)}
                      onMenu={(pos) => setMenuState({ item, pos })}
                    />
                  ))}
                </AnimatePresence>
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
