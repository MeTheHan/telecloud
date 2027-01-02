import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Download,
  File,
  FileImage,
  FileText,
  Film,
  Folder,
  FolderInput,
  Lock,
  Music,
  Pencil,
  Plus,
  ShieldCheck,
  Star,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import type { DriveItem } from '../types/drive';
import { useDriveStore } from '../store/useDriveStore';
import { getBreadcrumbs } from '../lib/indexSync';
import { getTagDisplay, PRESET_TAGS } from '../lib/tags';
import { t } from '../lib/i18n';
import { useItemThumbnail } from '../lib/thumbnails';
import { backdropVariants, TG_SPRING } from '../lib/motion';

interface FileDetailsDrawerProps {
  onRename?: (item: DriveItem) => void;
  onMove?: (item: DriveItem) => void;
}

function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / 1024 ** i).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

function formatDate(ts: number, locale: string): string {
  try {
    const bcp47 = locale === 'tr' ? 'tr-TR' : locale === 'ja' ? 'ja-JP' : 'en-US';
    return new Intl.DateTimeFormat(bcp47, {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(ts));
  } catch {
    return new Date(ts).toLocaleString();
  }
}

function DetailsPreviewHero({ item, mime }: { item: DriveItem; mime: string }) {
  const fetchItemBytes = useDriveStore((s) => s.fetchItemBytes);
  const { url, ref } = useItemThumbnail(item, mime, fetchItemBytes, true);

  if (url) {
    return (
      <div ref={ref} className="w-full aspect-[16/10] rounded-2xl overflow-hidden bg-slate-900/50 border border-slate-200/70 dark:border-white/10">
        <img src={url} alt="" className="w-full h-full object-cover" />
      </div>
    );
  }

  let icon = <File className="w-10 h-10 text-slate-400" />;
  let tint = 'from-slate-500/15 to-slate-500/5';
  if (item.type === 'folder') {
    icon = <Folder className="w-10 h-10 text-sky-500 fill-sky-500/20" />;
    tint = 'from-sky-500/20 to-indigo-500/10';
  } else if (mime.startsWith('image/')) {
    icon = <FileImage className="w-10 h-10 text-emerald-500" />;
    tint = 'from-emerald-500/20 to-teal-500/10';
  } else if (mime.startsWith('video/')) {
    icon = <Film className="w-10 h-10 text-purple-500" />;
    tint = 'from-purple-500/20 to-fuchsia-500/10';
  } else if (mime.startsWith('audio/')) {
    icon = <Music className="w-10 h-10 text-pink-500" />;
    tint = 'from-pink-500/20 to-rose-500/10';
  } else if (mime === 'application/pdf' || mime.startsWith('text/')) {
    icon = <FileText className="w-10 h-10 text-amber-500" />;
    tint = 'from-amber-500/20 to-orange-500/10';
  }

  return (
    <div
      ref={ref}
      className={`w-full aspect-[16/10] rounded-2xl bg-gradient-to-br ${tint} border border-slate-200/70 dark:border-white/10 flex items-center justify-center`}
    >
      {icon}
    </div>
  );
}

export function FileDetailsDrawer({ onRename, onMove }: FileDetailsDrawerProps) {
  const {
    locale,
    index,
    detailsItemId,
    vaultKey,
    vaultMetaMap,
    setDetailsItemId,
    downloadItem,
    toggleStar,
    setItemTags,
    trashItem,
    showToast,
  } = useDriveStore();

  const [customTagInput, setCustomTagInput] = useState('');

  const rawItem = detailsItemId ? (index.items.find((i) => i.id === detailsItemId) ?? null) : null;
  const item = rawItem && rawItem.isVault && !vaultKey ? null : rawItem;

  useEffect(() => {
    if (!item) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (useDriveStore.getState().commandPaletteOpen) return;
      if (e.key === 'Escape') {
        e.stopPropagation();
        setDetailsItemId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [item, setDetailsItemId]);

  const resolvedName = item ? (vaultMetaMap[item.id]?.name ?? item.name) : '';
  const mime = item ? (vaultMetaMap[item.id]?.mimeType ?? item.mimeType) : '';
  const itemTags = item ? (vaultMetaMap[item.id]?.tags ?? item.tags ?? []) : [];

  const resolvedMap = new Map<string, string>(
    Object.entries(vaultMetaMap).map(([id, m]) => [id, m.name]),
  );
  const pathCrumbs = item
    ? [
        t('drive.root', locale),
        ...getBreadcrumbs(index, item.parentId, resolvedMap).map((c) => c.name),
      ].join(' / ')
    : '';

  const run = async (fn: () => Promise<void> | void) => {
    try {
      await fn();
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <AnimatePresence>
      {item && (
        <>
          <motion.div
            variants={backdropVariants}
            initial="hidden"
            animate="visible"
            exit="exit"
            onClick={() => setDetailsItemId(null)}
            className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px]"
          />

          <motion.aside
            role="dialog"
            aria-label={t('details.title', locale)}
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={TG_SPRING}
            className="fixed top-0 right-0 bottom-0 z-50 w-full max-w-sm bg-white/95 dark:bg-slate-900/95 backdrop-blur-2xl border-l border-slate-200/80 dark:border-white/10 shadow-2xl flex flex-col pt-safe pb-safe"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200/80 dark:border-white/10">
              <h2 className="font-bold text-sm text-slate-900 dark:text-white">
                {t('details.title', locale)}
              </h2>
              <motion.button
                type="button"
                whileTap={{ scale: 0.88 }}
                onClick={() => setDetailsItemId(null)}
                aria-label="Close"
                className="p-2 min-w-[44px] min-h-[44px] sm:min-w-[38px] sm:min-h-[38px] flex items-center justify-center rounded-xl hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </motion.button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              <DetailsPreviewHero item={item} mime={mime} />

              <div>
                <h3
                  translate="no"
                  className="notranslate font-bold text-base text-slate-900 dark:text-white break-all"
                >
                  {resolvedName}
                </h3>
                <div className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-sky-500/10 text-sky-600 dark:text-sky-300 border border-sky-500/20">
                  {item.isVault ? (
                    <>
                      <Lock className="w-3.5 h-3.5 text-amber-400" />
                      <span>{t('details.privacyVault', locale)}</span>
                    </>
                  ) : (
                    <>
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                      <span>{t('details.privacyPrivate', locale)}</span>
                    </>
                  )}
                </div>
              </div>

              {/* Color Tags Editor */}
              {item.trashedAt === null && (
                <div className="space-y-2.5 border-t border-slate-200/80 dark:border-white/10 pt-4">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-slate-600 dark:text-slate-300">
                    <Tag className="w-3.5 h-3.5 text-sky-500" />
                    <span>{t('tags.title', locale)}</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {PRESET_TAGS.map((tag) => {
                      const active = itemTags.includes(tag.id);
                      return (
                        <button
                          key={tag.id}
                          type="button"
                          onClick={() => {
                            const next = active
                              ? itemTags.filter((x) => x !== tag.id)
                              : [...itemTags, tag.id];
                            void run(() => setItemTags(item.id, next));
                          }}
                          className={`flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-[11px] font-semibold border transition-all cursor-pointer ${
                            active
                              ? tag.pill
                              : 'border-slate-200/80 dark:border-white/10 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/10'
                          }`}
                        >
                          <span className={`w-2 h-2 rounded-full ${tag.dot}`} />
                          <span>
                            {locale === 'tr'
                              ? tag.labelTr
                              : locale === 'ja'
                                ? tag.labelJa
                                : tag.labelEn}
                          </span>
                        </button>
                      );
                    })}
                    {itemTags
                      .filter((tid) => !PRESET_TAGS.some((p) => p.id === tid))
                      .map((customId) => {
                        const display = getTagDisplay(customId, locale);
                        return (
                          <button
                            key={customId}
                            type="button"
                            onClick={() =>
                              void run(() =>
                                setItemTags(
                                  item.id,
                                  itemTags.filter((x) => x !== customId),
                                ),
                              )
                            }
                            className={`flex items-center gap-1 px-2.5 py-1 rounded-xl text-[11px] font-semibold border cursor-pointer ${display.pill}`}
                          >
                            <span className={`w-2 h-2 rounded-full ${display.dot}`} />
                            <span>{display.label}</span>
                            <X className="w-3 h-3" />
                          </button>
                        );
                      })}
                  </div>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const cleaned = customTagInput.trim();
                      if (!cleaned || itemTags.includes(cleaned)) return;
                      setCustomTagInput('');
                      void run(() => setItemTags(item.id, [...itemTags, cleaned]));
                    }}
                    className="flex items-center gap-1.5"
                  >
                    <input
                      type="text"
                      value={customTagInput}
                      onChange={(e) => setCustomTagInput(e.target.value)}
                      placeholder={t('tags.addPlaceholder', locale)}
                      className="flex-1 px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-xs outline-none focus:border-sky-500"
                    />
                    <button
                      type="submit"
                      aria-label="Add tag"
                      className="p-1.5 rounded-xl bg-sky-500/15 text-sky-600 dark:text-sky-300 hover:bg-sky-500/25 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </form>
                </div>
              )}

              <dl className="space-y-3 text-xs border-t border-slate-200/80 dark:border-white/10 pt-4">
                <DetailRow
                  label={t('details.type', locale)}
                  value={item.type === 'folder' ? t('drive.folderType', locale) : mime}
                />
                {item.type === 'file' && (
                  <DetailRow label={t('details.size', locale)} value={formatBytes(item.size)} />
                )}
                <DetailRow label={t('details.location', locale)} value={pathCrumbs} />
                <DetailRow
                  label={t('details.created', locale)}
                  value={formatDate(item.createdAt, locale)}
                />
                <DetailRow
                  label={t('details.updated', locale)}
                  value={formatDate(item.updatedAt, locale)}
                />
                {item.type === 'file' && (
                  <DetailRow
                    label={t('details.chunks', locale)}
                    value={String(Math.max(1, item.chunks.length))}
                  />
                )}
              </dl>

              {item.trashedAt === null && (
                <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-200/80 dark:border-white/10">
                  {item.type === 'file' && (
                    <ActionChip
                      icon={<Download className="w-4 h-4 text-sky-500" />}
                      label={t('action.download', locale)}
                      onClick={() => void run(() => downloadItem(item.id))}
                    />
                  )}
                  <ActionChip
                    icon={
                      <Star
                        className={`w-4 h-4 ${
                          item.starred ? 'text-amber-400 fill-amber-400' : 'text-slate-400'
                        }`}
                      />
                    }
                    label={item.starred ? t('action.unstar', locale) : t('action.star', locale)}
                    onClick={() => void run(() => toggleStar(item.id))}
                  />
                  {onRename && (
                    <ActionChip
                      icon={<Pencil className="w-4 h-4 text-slate-400" />}
                      label={t('action.rename', locale)}
                      onClick={() => {
                        setDetailsItemId(null);
                        onRename(item);
                      }}
                    />
                  )}
                  {onMove && (
                    <ActionChip
                      icon={<FolderInput className="w-4 h-4 text-slate-400" />}
                      label={t('action.move', locale)}
                      onClick={() => {
                        setDetailsItemId(null);
                        onMove(item);
                      }}
                    />
                  )}
                  <ActionChip
                    icon={<Trash2 className="w-4 h-4" />}
                    label={t('action.trash', locale)}
                    danger
                    onClick={() =>
                      void run(async () => {
                        await trashItem(item.id);
                        setDetailsItemId(null);
                      })
                    }
                  />
                </div>
              )}
            </div>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <dt className="text-slate-500 dark:text-slate-400 shrink-0">{label}</dt>
      <dd className="text-slate-900 dark:text-slate-100 font-medium text-right break-all">
        {value}
      </dd>
    </div>
  );
}

function ActionChip({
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
      whileTap={{ scale: 0.96 }}
      onClick={onClick}
      className={`flex items-center justify-center gap-2 px-3 py-2.5 min-h-[42px] rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
        danger
          ? 'border-rose-500/25 bg-rose-500/10 text-rose-500 hover:bg-rose-500/20 col-span-2'
          : 'border-slate-200 dark:border-white/10 bg-slate-100/70 dark:bg-white/5 text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-white/10'
      }`}
    >
      {icon}
      <span>{label}</span>
    </motion.button>
  );
}
