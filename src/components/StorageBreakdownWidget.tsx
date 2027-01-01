import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronDown, CopyCheck, Infinity as InfinityIcon } from 'lucide-react';
import { useDriveStore } from '../store/useDriveStore';
import { findDuplicateGroups } from '../lib/duplicates';
import { t } from '../lib/i18n';
import { formatBytes } from './FileCard';

interface CategorySlice {
  key: 'photos' | 'videos' | 'docs' | 'audio' | 'other';
  label: string;
  bytes: number;
  count: number;
  color: string;
  dot: string;
}

interface StorageBreakdownWidgetProps {
  onOpenDuplicates?: () => void;
}

export function StorageBreakdownWidget({ onOpenDuplicates }: StorageBreakdownWidgetProps = {}) {
  const { locale, index, vaultKey, vaultMetaMap, setSection } = useDriveStore();
  const [expanded, setExpanded] = useState(false);

  const duplicateExtraCount = useMemo(() => {
    const metaMap = new Map(Object.entries(vaultMetaMap));
    return findDuplicateGroups(index.items, metaMap, Boolean(vaultKey)).reduce(
      (sum, g) => sum + (g.items.length - 1),
      0,
    );
  }, [index.items, vaultMetaMap, vaultKey]);

  const { totalBytes, activeCount, slices } = useMemo(() => {
    let photosB = 0,
      photosC = 0;
    let videosB = 0,
      videosC = 0;
    let docsB = 0,
      docsC = 0;
    let audioB = 0,
      audioC = 0;
    let otherB = 0,
      otherC = 0;
    let active = 0;

    for (const item of index.items) {
      if (item.trashedAt !== null) continue;
      active++;
      if (item.type !== 'file') continue;
      const m = item.mimeType || '';
      if (m.startsWith('image/')) {
        photosB += item.size;
        photosC++;
      } else if (m.startsWith('video/')) {
        videosB += item.size;
        videosC++;
      } else if (m.startsWith('audio/')) {
        audioB += item.size;
        audioC++;
      } else if (
        m === 'application/pdf' ||
        m.startsWith('text/') ||
        m === 'application/json' ||
        m.includes('document') ||
        m.includes('spreadsheet')
      ) {
        docsB += item.size;
        docsC++;
      } else {
        otherB += item.size;
        otherC++;
      }
    }

    const total = photosB + videosB + docsB + audioB + otherB;
    const allSlices: CategorySlice[] = [
      {
        key: 'photos',
        label: t('storage.photos', locale),
        bytes: photosB,
        count: photosC,
        color: 'bg-emerald-500',
        dot: 'bg-emerald-400',
      },
      {
        key: 'videos',
        label: t('storage.videos', locale),
        bytes: videosB,
        count: videosC,
        color: 'bg-purple-500',
        dot: 'bg-purple-400',
      },
      {
        key: 'docs',
        label: t('storage.docs', locale),
        bytes: docsB,
        count: docsC,
        color: 'bg-amber-500',
        dot: 'bg-amber-400',
      },
      {
        key: 'audio',
        label: t('storage.audio', locale),
        bytes: audioB,
        count: audioC,
        color: 'bg-pink-500',
        dot: 'bg-pink-400',
      },
      {
        key: 'other',
        label: t('storage.other', locale),
        bytes: otherB,
        count: otherC,
        color: 'bg-sky-500',
        dot: 'bg-sky-400',
      },
    ];

    return { totalBytes: total, activeCount: active, slices: allSlices };
  }, [index.items, locale]);

  return (
    <div className="rounded-2xl bg-gradient-to-br from-sky-500/10 via-indigo-500/8 to-transparent border border-sky-500/15 p-3">
      <button
        type="button"
        onClick={() => setExpanded((e) => !e)}
        className="w-full text-left cursor-pointer"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <InfinityIcon className="w-4 h-4 text-sky-500 shrink-0" />
            <span className="text-[11.5px] font-bold text-slate-800 dark:text-slate-100 truncate">
              {t('storage.title', locale)}
            </span>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <span className="px-1.5 py-0.5 rounded-md bg-sky-500/15 text-[10px] font-bold text-sky-600 dark:text-sky-300">
              {t('storage.unlimitedBadge', locale)}
            </span>
            <ChevronDown
              className={`w-3.5 h-3.5 text-slate-400 transition-transform ${
                expanded ? 'rotate-180' : ''
              }`}
            />
          </div>
        </div>

        {/* Segmented bar */}
        <div className="mt-2.5 h-2 w-full rounded-full bg-slate-200/80 dark:bg-white/10 overflow-hidden flex gap-[1px]">
          {totalBytes > 0 ? (
            slices
              .filter((s) => s.bytes > 0)
              .map((s) => {
                const pct = Math.max(6, (s.bytes / totalBytes) * 100);
                return (
                  <motion.div
                    key={s.key}
                    initial={{ width: 0 }}
                    animate={{ width: `${pct}%` }}
                    transition={{ duration: 0.5, ease: 'easeOut' }}
                    className={`h-full ${s.color}`}
                    title={`${s.label}: ${formatBytes(s.bytes)}`}
                  />
                );
              })
          ) : (
            <div className="h-full w-1/4 bg-gradient-to-r from-sky-500/40 to-indigo-500/40 rounded-full" />
          )}
        </div>

        <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
          <span>{formatBytes(totalBytes)}</span>
          <span>{t('drive.itemsCount', locale, { count: activeCount })}</span>
        </div>
      </button>

      <AnimatePresence>
        {expanded && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="overflow-hidden"
          >
            <div className="mt-2.5 pt-2.5 border-t border-slate-200/70 dark:border-white/10 space-y-1.5">
              {slices.map((s) => (
                <button
                  key={s.key}
                  type="button"
                  onClick={() => {
                    if (s.key === 'photos' || s.key === 'videos') {
                      setSection('media');
                    }
                  }}
                  className="w-full flex items-center justify-between text-[11px] px-1 py-0.5 rounded-lg hover:bg-white/40 dark:hover:bg-white/5 transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                    <span className={`w-2 h-2 rounded-full ${s.dot}`} />
                    <span>{s.label}</span>
                  </span>
                  <span className="text-slate-500 dark:text-slate-400 font-medium">
                    {formatBytes(s.bytes)}
                  </span>
                </button>
              ))}
              {onOpenDuplicates && (
                <button
                  type="button"
                  onClick={onOpenDuplicates}
                  className="mt-1.5 w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-xl bg-sky-500/10 hover:bg-sky-500/20 text-[11px] font-semibold text-sky-600 dark:text-sky-300 transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-1.5 truncate">
                    <CopyCheck className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{t('dup.title', locale)}</span>
                  </span>
                  {duplicateExtraCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded-md bg-amber-500/20 text-amber-600 dark:text-amber-300 text-[10px] font-bold">
                      {duplicateExtraCount}
                    </span>
                  )}
                </button>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
