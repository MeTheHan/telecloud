import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Clock,
  CopyCheck,
  FilePlus2,
  Folder,
  FolderPlus,
  FolderUp,
  Globe,
  Image as ImageIcon,
  Laptop,
  Moon,
  Search,
  Settings,
  ShieldCheck,
  Sun,
  Upload,
  X,
} from 'lucide-react';
import type { DriveItem } from '../types/drive';
import { useDriveStore } from '../store/useDriveStore';
import { t } from '../lib/i18n';
import { backdropVariants, modalVariants } from '../lib/motion';
import { formatBytes, ItemTypeIcon } from './FileCard';

type PaletteFilter = 'all' | 'image' | 'video' | 'doc' | 'folder';

interface CommandPaletteProps {
  onOpenSettings: () => void;
  onNewNote?: () => void;
  onOpenDuplicates?: () => void;
  onOpenShareImport?: () => void;
}

interface PaletteEntry {
  id: string;
  kind: 'item' | 'action';
  label: string;
  sublabel?: string;
  icon: React.ReactNode;
  run: () => void;
}

export function CommandPalette({
  onOpenSettings,
  onNewNote,
  onOpenDuplicates,
  onOpenShareImport,
}: CommandPaletteProps) {
  const {
    locale,
    theme,
    index,
    vaultKey,
    vaultMetaMap,
    commandPaletteOpen,
    setCommandPaletteOpen,
    setSection,
    setCurrentFolderId,
    setPreviewItemId,
    setTheme,
    setLocale,
  } = useDriveStore();

  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<PaletteFilter>('all');
  const [activeIndex, setActiveIndex] = useState(0);

  // Global Ctrl+K / Cmd+K hotkey
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen(!useDriveStore.getState().commandPaletteOpen);
      } else if (e.key === 'Escape' && useDriveStore.getState().commandPaletteOpen) {
        setCommandPaletteOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [setCommandPaletteOpen]);

  useEffect(() => {
    if (commandPaletteOpen) {
      setQuery('');
      setFilter('all');
      setActiveIndex(0);
    }
  }, [commandPaletteOpen]);

  const matchingFiles = useMemo<DriveItem[]>(() => {
    const q = query.trim().toLowerCase();
    return index.items
      .filter((i) => {
        if (i.trashedAt !== null) return false;
        if (i.isVault && !vaultKey) return false;
        const name = (vaultMetaMap[i.id]?.name ?? i.name).toLowerCase();
        const mime = vaultMetaMap[i.id]?.mimeType ?? i.mimeType;

        if (filter === 'folder' && i.type !== 'folder') return false;
        if (filter === 'image' && !mime.startsWith('image/')) return false;
        if (filter === 'video' && !mime.startsWith('video/')) return false;
        if (
          filter === 'doc' &&
          !(mime === 'application/pdf' || mime.startsWith('text/') || mime === 'application/json')
        ) {
          return false;
        }
        if (q && !name.includes(q)) return false;
        return true;
      })
      .slice(0, 12);
  }, [index.items, query, filter, vaultKey, vaultMetaMap]);

  const entries = useMemo<PaletteEntry[]>(() => {
    const q = query.trim().toLowerCase();
    const list: PaletteEntry[] = matchingFiles.map((item) => {
      const name = vaultMetaMap[item.id]?.name ?? item.name;
      const mime = vaultMetaMap[item.id]?.mimeType ?? item.mimeType;
      return {
        id: `item:${item.id}`,
        kind: 'item',
        label: name,
        sublabel: item.type === 'folder' ? t('drive.folderType', locale) : formatBytes(item.size),
        icon: <ItemTypeIcon item={item} mime={mime} size="sm" />,
        run: () => {
          setCommandPaletteOpen(false);
          if (item.type === 'folder') {
            setSection(item.isVault ? 'vault' : 'files');
            setCurrentFolderId(item.id);
          } else {
            setPreviewItemId(item.id);
          }
        },
      };
    });

    if (filter === 'all') {
      const dispatchQuickAction = (action: 'upload-files' | 'upload-folder' | 'new-folder') => {
        setCommandPaletteOpen(false);
        const curSection = useDriveStore.getState().activeSection;
        if (curSection !== 'files' && curSection !== 'vault') {
          setSection('files');
        }
        setTimeout(() => {
          window.dispatchEvent(new CustomEvent('telecloud:quick-action', { detail: action }));
        }, 40);
      };

      const allActions: PaletteEntry[] = [
        {
          id: 'act:upload-files',
          kind: 'action',
          label: t('palette.uploadFiles', locale),
          icon: <Upload className="w-4 h-4 text-sky-400" />,
          run: () => dispatchQuickAction('upload-files'),
        },
        {
          id: 'act:upload-folder',
          kind: 'action',
          label: t('palette.uploadFolder', locale),
          icon: <FolderUp className="w-4 h-4 text-indigo-400" />,
          run: () => dispatchQuickAction('upload-folder'),
        },
        {
          id: 'act:new-folder',
          kind: 'action',
          label: t('palette.newFolder', locale),
          icon: <FolderPlus className="w-4 h-4 text-emerald-400" />,
          run: () => dispatchQuickAction('new-folder'),
        },
        ...(onNewNote
          ? [
              {
                id: 'act:new-note',
                kind: 'action' as const,
                label: t('palette.newNote', locale),
                icon: <FilePlus2 className="w-4 h-4 text-amber-400" />,
                run: () => {
                  setCommandPaletteOpen(false);
                  onNewNote();
                },
              },
            ]
          : []),
        ...(onOpenDuplicates
          ? [
              {
                id: 'act:duplicates',
                kind: 'action' as const,
                label: t('palette.findDuplicates', locale),
                icon: <CopyCheck className="w-4 h-4 text-sky-400" />,
                run: () => {
                  setCommandPaletteOpen(false);
                  onOpenDuplicates();
                },
              },
            ]
          : []),
        ...(onOpenShareImport
          ? [
              {
                id: 'act:share-import',
                kind: 'action' as const,
                label: t('palette.openSharePkg', locale),
                icon: <ShieldCheck className="w-4 h-4 text-emerald-400" />,
                run: () => {
                  setCommandPaletteOpen(false);
                  onOpenShareImport();
                },
              },
            ]
          : []),
        {
          id: 'act:media',
          kind: 'action',
          label: t('nav.media', locale),
          icon: <ImageIcon className="w-4 h-4 text-emerald-500" />,
          run: () => {
            setCommandPaletteOpen(false);
            setSection('media');
          },
        },
        {
          id: 'act:recent',
          kind: 'action',
          label: t('nav.recent', locale),
          icon: <Clock className="w-4 h-4 text-sky-500" />,
          run: () => {
            setCommandPaletteOpen(false);
            setSection('recent');
          },
        },
        {
          id: 'act:vdrive',
          kind: 'action',
          label: t('nav.vdrive', locale),
          icon: <Laptop className="w-4 h-4 text-indigo-400" />,
          run: () => {
            setCommandPaletteOpen(false);
            setSection('vdrive');
          },
        },
        {
          id: 'act:theme',
          kind: 'action',
          label: t('palette.toggleTheme', locale),
          icon:
            theme === 'dark' ? (
              <Sun className="w-4 h-4 text-amber-400" />
            ) : (
              <Moon className="w-4 h-4 text-indigo-400" />
            ),
          run: () => {
            setTheme(theme === 'dark' ? 'light' : 'dark');
            setCommandPaletteOpen(false);
          },
        },
        {
          id: 'act:lang',
          kind: 'action',
          label: t('palette.toggleLang', locale),
          icon: <Globe className="w-4 h-4 text-sky-400" />,
          run: () => {
            setLocale(locale === 'tr' ? 'en' : locale === 'en' ? 'ja' : 'tr');
            setCommandPaletteOpen(false);
          },
        },
        {
          id: 'act:settings',
          kind: 'action',
          label: t('nav.settings', locale),
          icon: <Settings className="w-4 h-4 text-slate-400" />,
          run: () => {
            setCommandPaletteOpen(false);
            onOpenSettings();
          },
        },
      ];
      const quickActions = allActions.filter((a) => !q || a.label.toLowerCase().includes(q));

      list.push(...quickActions);
    }

    return list;
  }, [
    matchingFiles,
    filter,
    query,
    locale,
    theme,
    vaultMetaMap,
    setCommandPaletteOpen,
    setSection,
    setCurrentFolderId,
    setPreviewItemId,
    setTheme,
    setLocale,
    onOpenSettings,
    onNewNote,
    onOpenDuplicates,
    onOpenShareImport,
  ]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, filter]);

  const handleInputKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((i) => (entries.length ? (i + 1) % entries.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((i) => (entries.length ? (i - 1 + entries.length) % entries.length : 0));
    } else if (e.key === 'Enter' && entries[activeIndex]) {
      e.preventDefault();
      entries[activeIndex].run();
    }
  };

  const filters: Array<{ id: PaletteFilter; label: string }> = [
    { id: 'all', label: t('palette.filterAll', locale) },
    { id: 'image', label: t('palette.filterPhotos', locale) },
    { id: 'video', label: t('palette.filterVideos', locale) },
    { id: 'doc', label: t('palette.filterDocs', locale) },
    { id: 'folder', label: t('palette.filterFolders', locale) },
  ];

  return (
    <AnimatePresence>
      {commandPaletteOpen && (
        <motion.div
          variants={backdropVariants}
          initial="hidden"
          animate="visible"
          exit="exit"
          onClick={() => setCommandPaletteOpen(false)}
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-md flex items-start justify-center pt-[10vh] px-4"
        >
          <motion.div
            role="dialog"
            aria-label="Command Palette"
            variants={modalVariants}
            initial="hidden"
            animate="visible"
            exit="exit"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xl rounded-3xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-2xl border border-slate-200 dark:border-white/12 shadow-2xl overflow-hidden"
          >
            {/* Search input */}
            <div className="flex items-center gap-3 px-4 py-3.5 border-b border-slate-200/80 dark:border-white/10">
              <Search className="w-5 h-5 text-sky-500 shrink-0" />
              <input
                autoFocus
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={handleInputKeyDown}
                placeholder={t('palette.placeholder', locale)}
                className="flex-1 bg-transparent text-sm text-slate-900 dark:text-white placeholder:text-slate-400 outline-none"
              />
              <button
                type="button"
                onClick={() => setCommandPaletteOpen(false)}
                aria-label="Close"
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-white/10 text-slate-400 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Filter chips */}
            <div className="flex items-center gap-1.5 px-4 py-2 border-b border-slate-200/70 dark:border-white/5 overflow-x-auto">
              {filters.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setFilter(f.id)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer shrink-0 ${
                    filter === f.id
                      ? 'bg-sky-500/15 text-sky-600 dark:text-sky-300 border border-sky-500/30'
                      : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/5'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            {/* Results */}
            <div className="max-h-[52vh] overflow-y-auto p-2 space-y-0.5">
              {entries.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400 flex flex-col items-center gap-2">
                  <Folder className="w-6 h-6 opacity-40" />
                  <span>{t('palette.noResults', locale)}</span>
                </div>
              ) : (
                entries.map((entry, idx) => {
                  const active = idx === activeIndex;
                  return (
                    <button
                      key={entry.id}
                      type="button"
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={entry.run}
                      className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl text-left text-sm transition-colors cursor-pointer ${
                        active
                          ? 'bg-sky-500/15 text-sky-700 dark:text-sky-200'
                          : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/5'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="shrink-0">{entry.icon}</span>
                        <span className="font-medium truncate">{entry.label}</span>
                      </div>
                      {entry.sublabel && (
                        <span className="text-[11px] text-slate-400 shrink-0">
                          {entry.sublabel}
                        </span>
                      )}
                    </button>
                  );
                })
              )}
            </div>

            {/* Footer hint */}
            <div className="px-4 py-2 border-t border-slate-200/70 dark:border-white/5 bg-slate-50/70 dark:bg-white/[0.02] flex items-center justify-between text-[11px] text-slate-400">
              <span>{t('palette.hint', locale)}</span>
              <span>TeleCloud</span>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
