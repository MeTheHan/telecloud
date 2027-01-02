import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  ChevronRight,
  FilePlus2,
  Folder,
  FolderPlus,
  FolderUp,
  Info,
  LayoutGrid,
  List,
  Lock,
  MoreHorizontal,
  Plus,
  Star,
  Tag,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { DriveItem, SortField } from '../types/drive';
import { useDriveStore } from '../store/useDriveStore';
import { getBreadcrumbs, searchItems } from '../lib/indexSync';
import { getTagDisplay } from '../lib/tags';
import {
  extractFilesFromDataTransfer,
  extractFilesFromFileList,
  TELECLOUD_DRAG_MIME,
} from '../lib/folderUpload';
import { t } from '../lib/i18n';
import {
  backdropVariants,
  modalVariants,
  TG_SPRING,
  TG_SPRING_BOUNCY,
  TG_SPRING_SOFT,
} from '../lib/motion';
import { VaultGate } from './VaultGate';
import { FileCard, formatBytes, formatRelativeDate, ItemTypeIcon } from './FileCard';
import { ContextMenu } from './ContextMenu';
import { BulkActionBar } from './BulkActionBar';

interface FileBrowserProps {
  onNewNote?: () => void;
  onShareEncrypted?: (item: DriveItem) => void;
  externalOverlayOpen?: boolean;
}

export function FileBrowser({
  onNewNote,
  onShareEncrypted,
  externalOverlayOpen = false,
}: FileBrowserProps = {}) {
  const {
    locale,
    index,
    currentFolderId,
    activeSection,
    searchQuery,
    activeTagFilter,
    viewMode,
    sortBy,
    sortDir,
    selectedIds,
    vaultKey,
    vaultMetaMap,
    setCurrentFolderId,
    setActiveTagFilter,
    setViewMode,
    setSort,
    toggleSelectItem,
    selectRange,
    selectAll,
    clearSelection,
    setPreviewItemId,
    lockVault,
    createFolder,
    renameItem,
    moveItem,
    batchMove,
    trashItem,
    batchTrash,
    emptyTrash,
    uploadFiles,
    uploadFolderEntries,
    showToast,
  } = useDriveStore();

  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const dragDepthRef = useRef(0);
  const [isDragging, setIsDragging] = useState(false);
  const [focusedIndex, setFocusedIndex] = useState<number>(-1);
  const [dropListTargetId, setDropListTargetId] = useState<string | null>(null);
  const [folderModalOpen, setFolderModalOpen] = useState(false);
  const [folderName, setFolderName] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [movingIds, setMovingIds] = useState<string[] | null>(null);
  const [emptyTrashConfirmOpen, setEmptyTrashConfirmOpen] = useState(false);
  const [fabOpen, setFabOpen] = useState(false);
  const [menuState, setMenuState] = useState<{
    item: DriveItem;
    pos: { x: number; y: number };
  } | null>(null);

  const getDisplayName = (item: DriveItem) => vaultMetaMap[item.id]?.name ?? item.name;
  const getDisplayMime = (item: DriveItem) => vaultMetaMap[item.id]?.mimeType ?? item.mimeType;
  const getDisplayTags = (item: DriveItem) => vaultMetaMap[item.id]?.tags ?? item.tags ?? [];

  const availableTags = useMemo(() => {
    const set = new Set<string>();
    for (const item of index.items) {
      if (item.trashedAt !== null) continue;
      if (item.isVault && !vaultKey) continue;
      for (const tid of vaultMetaMap[item.id]?.tags ?? item.tags ?? []) {
        set.add(tid);
      }
    }
    return Array.from(set);
  }, [index.items, vaultKey, vaultMetaMap]);

  const resolvedNameMap = useMemo(
    () =>
      new Map<string, string>(Object.entries(vaultMetaMap).map(([id, meta]) => [id, meta.name])),
    [vaultMetaMap],
  );

  const isSearching = Boolean(searchQuery.trim());

  const visibleItems = useMemo(() => {
    let list: DriveItem[];
    if (isSearching) {
      list = searchItems(index, searchQuery, Boolean(vaultKey), resolvedNameMap);
    } else if (activeSection === 'trash') {
      list = index.items.filter((i) => i.trashedAt !== null && (!i.isVault || Boolean(vaultKey)));
    } else if (activeSection === 'starred') {
      list = index.items.filter(
        (i) => i.trashedAt === null && i.starred && (!i.isVault || Boolean(vaultKey)),
      );
    } else if (activeSection === 'vault') {
      list = index.items.filter(
        (i) => i.trashedAt === null && i.isVault && i.parentId === currentFolderId,
      );
    } else {
      list = index.items.filter(
        (i) => i.trashedAt === null && !i.isVault && i.parentId === currentFolderId,
      );
    }

    if (activeTagFilter) {
      list = list.filter((i) => getDisplayTags(i).includes(activeTagFilter));
    }

    const dir = sortDir === 'asc' ? 1 : -1;
    return [...list].sort((a, b) => {
      // Keep folders grouped first when sorting by name
      if (sortBy === 'name' && a.type !== b.type) {
        return a.type === 'folder' ? -1 : 1;
      }
      if (sortBy === 'size') return (a.size - b.size) * dir;
      if (sortBy === 'updatedAt') return (a.updatedAt - b.updatedAt) * dir;
      if (sortBy === 'type') {
        const ta = a.type === 'folder' ? '0-folder' : getDisplayMime(a);
        const tb = b.type === 'folder' ? '0-folder' : getDisplayMime(b);
        return ta.localeCompare(tb) * dir;
      }
      return getDisplayName(a).localeCompare(getDisplayName(b)) * dir;
    });
  }, [
    isSearching,
    index,
    searchQuery,
    vaultKey,
    resolvedNameMap,
    activeSection,
    currentFolderId,
    activeTagFilter,
    sortBy,
    sortDir,
    vaultMetaMap,
  ]);

  const orderedIds = useMemo(() => visibleItems.map((i) => i.id), [visibleItems]);

  useEffect(() => {
    setFocusedIndex(-1);
  }, [activeSection, currentFolderId, searchQuery]);

  // Listen for Ctrl+K CommandPalette quick actions (Upload Files, Upload Folder, New Folder, New Note)
  useEffect(() => {
    const onQuickAction = (e: Event) => {
      const detail = (e as CustomEvent<string>).detail;
      if (detail === 'upload-files') fileInputRef.current?.click();
      else if (detail === 'upload-folder') folderInputRef.current?.click();
      else if (detail === 'new-folder') setFolderModalOpen(true);
      else if (detail === 'new-note') onNewNote?.();
    };
    window.addEventListener('telecloud:quick-action', onQuickAction);
    return () => window.removeEventListener('telecloud:quick-action', onQuickAction);
  }, [onNewNote]);

  // Keyboard navigation & shortcuts: Arrow keys, Enter, Delete, Ctrl+A, Escape
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      const state = useDriveStore.getState();
      const hasOverlay =
        externalOverlayOpen ||
        state.commandPaletteOpen ||
        Boolean(state.previewItemId) ||
        Boolean(state.detailsItemId) ||
        Boolean(menuState) ||
        folderModalOpen ||
        Boolean(renamingId) ||
        Boolean(movingIds) ||
        emptyTrashConfirmOpen;
      if (hasOverlay) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
        if (orderedIds.length > 0) {
          e.preventDefault();
          selectAll(orderedIds);
        }
        return;
      }
      if (e.key === 'Escape') {
        if (selectedIds.length > 0) clearSelection();
        setFocusedIndex(-1);
        return;
      }
      if (visibleItems.length === 0) return;

      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
        e.preventDefault();
        setFocusedIndex((prev) => (prev < 0 ? 0 : Math.min(visibleItems.length - 1, prev + 1)));
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
        e.preventDefault();
        setFocusedIndex((prev) => (prev <= 0 ? 0 : prev - 1));
      } else if (e.key === 'Enter' && focusedIndex >= 0 && visibleItems[focusedIndex]) {
        e.preventDefault();
        const focused = visibleItems[focusedIndex];
        if (focused.trashedAt === null) {
          if (focused.type === 'folder') setCurrentFolderId(focused.id);
          else setPreviewItemId(focused.id);
        }
      } else if (e.key === 'Delete' && activeSection !== 'trash') {
        if (selectedIds.length > 0) {
          e.preventDefault();
          void batchTrash(selectedIds).catch((err) =>
            showToast(err instanceof Error ? err.message : String(err)),
          );
        } else if (focusedIndex >= 0 && visibleItems[focusedIndex]) {
          e.preventDefault();
          void trashItem(visibleItems[focusedIndex].id).catch((err) =>
            showToast(err instanceof Error ? err.message : String(err)),
          );
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    orderedIds,
    visibleItems,
    focusedIndex,
    selectedIds,
    activeSection,
    selectAll,
    clearSelection,
    setCurrentFolderId,
    setPreviewItemId,
    batchTrash,
    trashItem,
    showToast,
    menuState,
    folderModalOpen,
    renamingId,
    movingIds,
    emptyTrashConfirmOpen,
    externalOverlayOpen,
  ]);

  if (activeSection === 'vault' && !vaultKey) {
    return <VaultGate />;
  }

  const folderChildCounts = new Map<string, number>();
  for (const it of index.items) {
    if (it.trashedAt === null) {
      folderChildCounts.set(it.parentId, (folderChildCounts.get(it.parentId) ?? 0) + 1);
    }
  }

  const lockedVaultTrashCount =
    activeSection === 'trash' && !vaultKey
      ? index.items.filter((i) => i.trashedAt !== null && i.isVault).length
      : 0;

  const breadcrumbs =
    !isSearching && (activeSection === 'files' || activeSection === 'vault')
      ? getBreadcrumbs(index, currentFolderId, resolvedNameMap)
      : [];

  const movingReferenceItem =
    movingIds && movingIds.length > 0
      ? (index.items.find((i) => i.id === movingIds[0]) ?? null)
      : null;
  const movingIdSet = new Set(movingIds ?? []);
  const moveDestinationFolders = movingReferenceItem
    ? index.items.filter(
        (i) =>
          i.type === 'folder' &&
          i.trashedAt === null &&
          i.isVault === movingReferenceItem.isVault &&
          !movingIdSet.has(i.id),
      )
    : [];

  const handleError = (err: unknown) => {
    showToast(err instanceof Error ? err.message : String(err));
  };

  const handleCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!folderName.trim()) return;
    try {
      await createFolder(folderName);
      setFolderName('');
      setFolderModalOpen(false);
    } catch (err) {
      handleError(err);
    }
  };

  const handleRenameSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renamingId || !renameValue.trim()) return;
    try {
      await renameItem(renamingId, renameValue);
      setRenamingId(null);
      setRenameValue('');
    } catch (err) {
      handleError(err);
    }
  };

  const handleMoveTo = async (destParentId: string) => {
    if (!movingIds || movingIds.length === 0) return;
    try {
      if (movingIds.length === 1) {
        await moveItem(movingIds[0], destParentId);
      } else {
        await batchMove(movingIds, destParentId);
      }
      setMovingIds(null);
    } catch (err) {
      handleError(err);
    }
  };

  const handleConfirmEmptyTrash = async () => {
    try {
      const res = await emptyTrash();
      setEmptyTrashConfirmOpen(false);
      if (res.skippedLockedVaultCount > 0) {
        showToast(
          t('trash.emptiedWithSkippedToast', locale, {
            count: res.deletedCount,
            skipped: res.skippedLockedVaultCount,
          }),
        );
      } else if (res.deletedCount > 0) {
        showToast(t('trash.emptiedToast', locale, { count: res.deletedCount }));
      }
    } catch (err) {
      handleError(err);
    }
  };

  const handleFilesSelected = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    try {
      await uploadFiles(files);
    } catch (err) {
      handleError(err);
    }
  };

  const handleFolderFilesSelected = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    try {
      const entries = extractFilesFromFileList(files);
      const res = await uploadFolderEntries(entries);
      if (res.fileCount > 0 && res.rootFolderName) {
        showToast(
          t('drive.folderUploadStarted', locale, {
            name: res.rootFolderName,
            count: res.fileCount,
          }),
        );
      }
    } catch (err) {
      handleError(err);
    }
  };

  const handleDropOntoFolder = async (draggedId: string, targetFolderId: string) => {
    const targetFolder = index.items.find((i) => i.id === targetFolderId);
    if (!targetFolder || targetFolder.type !== 'folder') return;
    const idsToMove =
      selectedIds.length > 0 && selectedIds.includes(draggedId)
        ? selectedIds.filter((id) => id !== targetFolderId)
        : [draggedId];
    if (idsToMove.length === 0) return;
    try {
      if (idsToMove.length === 1) {
        await moveItem(idsToMove[0], targetFolderId);
      } else {
        await batchMove(idsToMove, targetFolderId);
      }
      showToast(
        t('drive.movedToFolder', locale, {
          count: idsToMove.length,
          folder: getDisplayName(targetFolder),
        }),
      );
    } catch (err) {
      handleError(err);
    }
  };

  const canUploadHere = activeSection === 'files' || activeSection === 'vault';
  const selectionMode = selectedIds.length > 0;

  const handleItemSelect = (id: string, e: React.MouseEvent) => {
    if (e.shiftKey && selectedIds.length > 0) {
      selectRange(orderedIds, id);
    } else {
      toggleSelectItem(id);
    }
  };

  const handleActivateItem = (item: DriveItem) => {
    if (item.trashedAt !== null) return;
    if (item.type === 'folder') {
      setCurrentFolderId(item.id);
    } else {
      setPreviewItemId(item.id);
    }
  };

  const sortOptions: Array<{ field: SortField; label: string }> = [
    { field: 'name', label: t('sort.name', locale) },
    { field: 'updatedAt', label: t('sort.updatedAt', locale) },
    { field: 'size', label: t('sort.size', locale) },
    { field: 'type', label: t('sort.type', locale) },
  ];

  const SortArrow = ({ field }: { field: SortField }) =>
    sortBy === field ? (
      sortDir === 'asc' ? (
        <ArrowUp className="w-3.5 h-3.5 text-sky-500" />
      ) : (
        <ArrowDown className="w-3.5 h-3.5 text-sky-500" />
      )
    ) : (
      <ArrowUpDown className="w-3 h-3 opacity-35" />
    );

  const isExternalFileDrag = (e: React.DragEvent) =>
    !e.dataTransfer.types.includes(TELECLOUD_DRAG_MIME) &&
    e.dataTransfer.types.includes('Files');

  return (
    <div
      className="relative h-full flex flex-col"
      onDragEnter={(e) => {
        if (!canUploadHere || !isExternalFileDrag(e)) return;
        e.preventDefault();
        dragDepthRef.current++;
        setIsDragging(true);
      }}
      onDragOver={(e) => {
        if (!canUploadHere || !isExternalFileDrag(e)) return;
        e.preventDefault();
      }}
      onDragLeave={(e) => {
        if (!canUploadHere || !isExternalFileDrag(e)) return;
        e.preventDefault();
        dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
        if (dragDepthRef.current === 0) setIsDragging(false);
      }}
      onDrop={(e) => {
        if (!canUploadHere || !isExternalFileDrag(e)) return;
        e.preventDefault();
        dragDepthRef.current = 0;
        setIsDragging(false);
        void extractFilesFromDataTransfer(e.dataTransfer).then(async (entries) => {
          if (entries.length === 0) return;
          const hasFolders = entries.some((en) => en.relativePath.includes('/'));
          try {
            if (hasFolders) {
              const res = await uploadFolderEntries(entries);
              if (res.fileCount > 0 && res.rootFolderName) {
                showToast(
                  t('drive.folderUploadStarted', locale, {
                    name: res.rootFolderName,
                    count: res.fileCount,
                  }),
                );
              }
            } else {
              await uploadFiles(entries.map((en) => en.file));
            }
          } catch (err) {
            handleError(err);
          }
        });
      }}
    >
      {/* Hidden File & Folder Inputs */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          void handleFilesSelected(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={folderInputRef}
        type="file"
        multiple
        {...({ webkitdirectory: '', directory: '' } as React.InputHTMLAttributes<HTMLInputElement>)}
        className="hidden"
        onChange={(e) => {
          void handleFolderFilesSelected(e.target.files);
          e.target.value = '';
        }}
      />

      {/* Toolbar: Breadcrumbs + Sort + View Mode + Desktop Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 md:px-6 py-3 border-b border-slate-200/70 dark:border-white/5">
        <div className="flex items-center gap-1 text-sm font-medium min-w-0 overflow-x-auto">
          {isSearching ? (
            <span className="text-slate-500 dark:text-slate-400 truncate">
              &ldquo;{searchQuery}&rdquo; ({visibleItems.length})
            </span>
          ) : activeSection === 'trash' ? (
            <span className="font-bold text-slate-900 dark:text-white">
              {t('nav.trash', locale)}
            </span>
          ) : activeSection === 'starred' ? (
            <span className="font-bold text-slate-900 dark:text-white">
              {t('nav.starred', locale)}
            </span>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setCurrentFolderId('root')}
                className="px-2 py-1 rounded-lg hover:bg-slate-200/70 dark:hover:bg-white/10 transition-colors cursor-pointer shrink-0 font-semibold"
              >
                {activeSection === 'vault' ? t('nav.vault', locale) : t('drive.root', locale)}
              </button>
              {breadcrumbs.map((crumb) => (
                <div key={crumb.id} className="flex items-center gap-1 shrink-0">
                  <ChevronRight className="w-4 h-4 text-slate-400" />
                  <button
                    type="button"
                    translate="no"
                    onClick={() => setCurrentFolderId(crumb.id)}
                    className="notranslate px-2 py-1 rounded-lg hover:bg-slate-200/70 dark:hover:bg-white/10 transition-colors cursor-pointer max-w-[140px] truncate"
                  >
                    {crumb.name}
                  </button>
                </div>
              ))}
            </>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {activeSection === 'vault' && (
            <motion.button
              type="button"
              whileTap={{ scale: 0.94 }}
              onClick={lockVault}
              className="flex items-center gap-1.5 px-3 py-2 min-h-[40px] sm:min-h-[34px] rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-300 text-xs font-semibold hover:bg-amber-500/25 transition-colors cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t('vault.lockButton', locale)}</span>
            </motion.button>
          )}

          {activeSection === 'trash' && visibleItems.length > 0 && (
            <motion.button
              type="button"
              whileTap={{ scale: 0.94 }}
              onClick={() => setEmptyTrashConfirmOpen(true)}
              className="flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] sm:min-h-[34px] rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-600 dark:text-rose-300 text-xs font-semibold transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{t('trash.emptyButton', locale)}</span>
            </motion.button>
          )}

          {/* Desktop Upload, New Note & New Folder (hidden on mobile where unified + FAB lives) */}
          {canUploadHere && (
            <div className="hidden md:flex items-center gap-1.5">
              {onNewNote && (
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.95 }}
                  onClick={onNewNote}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-200/80 dark:bg-white/10 hover:bg-slate-200 dark:hover:bg-white/15 text-xs font-semibold transition-colors cursor-pointer"
                >
                  <FilePlus2 className="w-4 h-4 text-sky-500" />
                  <span>{t('note.newButton', locale)}</span>
                </motion.button>
              )}
              <motion.button
                type="button"
                whileTap={{ scale: 0.95 }}
                onClick={() => setFolderModalOpen(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-200/80 dark:bg-white/10 hover:bg-slate-200 dark:hover:bg-white/15 text-xs font-semibold transition-colors cursor-pointer"
              >
                <FolderPlus className="w-4 h-4" />
                <span>{t('drive.newFolder', locale)}</span>
              </motion.button>
              <motion.button
                type="button"
                whileTap={{ scale: 0.95 }}
                onClick={() => folderInputRef.current?.click()}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-200/80 dark:bg-white/10 hover:bg-slate-200 dark:hover:bg-white/15 text-xs font-semibold transition-colors cursor-pointer"
              >
                <FolderUp className="w-4 h-4 text-indigo-400" />
                <span>{t('drive.uploadFolder', locale)}</span>
              </motion.button>
              <motion.button
                type="button"
                whileTap={{ scale: 0.95 }}
                onClick={() => fileInputRef.current?.click()}
                className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-sky-500 to-indigo-500 hover:from-sky-400 hover:to-indigo-400 text-white text-xs font-semibold shadow-md shadow-sky-500/25 transition-all cursor-pointer"
              >
                <Upload className="w-4 h-4" />
                <span>{t('drive.upload', locale)}</span>
              </motion.button>
            </div>
          )}

          {/* Sort selector (desktop + mobile) */}
          <div className="flex items-center rounded-xl bg-slate-200/70 dark:bg-white/5 border border-slate-200/80 dark:border-white/10 overflow-hidden">
            <select
              aria-label={t('sort.label', locale)}
              value={sortBy}
              onChange={(e) => setSort(e.target.value as SortField, sortDir)}
              className="bg-transparent text-xs font-medium text-slate-700 dark:text-slate-200 pl-2.5 pr-1 py-2 sm:py-1.5 min-h-[44px] sm:min-h-[32px] outline-none cursor-pointer"
            >
              {sortOptions.map((o) => (
                <option key={o.field} value={o.field} className="bg-white dark:bg-slate-900">
                  {o.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setSort(sortBy)}
              aria-label="Toggle sort direction"
              className="px-2 py-2 sm:py-1.5 min-w-[44px] min-h-[44px] sm:min-w-[32px] sm:min-h-[32px] flex items-center justify-center hover:bg-slate-300/60 dark:hover:bg-white/10 cursor-pointer"
            >
              <SortArrow field={sortBy} />
            </button>
          </div>

          {/* Grid / List View Toggle (now visible on BOTH mobile & desktop) */}
          <div className="relative flex rounded-xl bg-slate-200/70 dark:bg-white/5 p-0.5 border border-slate-200/80 dark:border-white/10">
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              className={`relative z-10 p-2 sm:p-1.5 min-w-[44px] min-h-[44px] sm:min-w-[30px] sm:min-h-[30px] flex items-center justify-center rounded-lg cursor-pointer transition-colors ${
                viewMode === 'grid'
                  ? 'text-sky-600 dark:text-sky-300'
                  : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
              aria-label="Grid view"
            >
              {viewMode === 'grid' && (
                <motion.span
                  layoutId="view-mode-pill"
                  transition={TG_SPRING}
                  className="absolute inset-0 -z-10 rounded-lg bg-white dark:bg-slate-800 shadow-sm"
                />
              )}
              <LayoutGrid className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`relative z-10 p-2 sm:p-1.5 min-w-[44px] min-h-[44px] sm:min-w-[30px] sm:min-h-[30px] flex items-center justify-center rounded-lg cursor-pointer transition-colors ${
                viewMode === 'list'
                  ? 'text-sky-600 dark:text-sky-300'
                  : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
              aria-label="List view"
            >
              {viewMode === 'list' && (
                <motion.span
                  layoutId="view-mode-pill"
                  transition={TG_SPRING}
                  className="absolute inset-0 -z-10 rounded-lg bg-white dark:bg-slate-800 shadow-sm"
                />
              )}
              <List className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Color Tag Filter Bar (visible whenever tags exist or a tag filter is active) */}
      {(availableTags.length > 0 || activeTagFilter) && activeSection !== 'trash' && (
        <div className="flex items-center gap-1.5 px-4 md:px-6 py-2 border-b border-slate-200/60 dark:border-white/5 overflow-x-auto">
          <Tag className="w-3.5 h-3.5 text-slate-400 shrink-0 mr-0.5" />
          <button
            type="button"
            onClick={() => setActiveTagFilter(null)}
            className={`px-2.5 py-1 rounded-xl text-[11px] font-semibold transition-colors cursor-pointer shrink-0 ${
              activeTagFilter === null
                ? 'bg-sky-500/15 text-sky-600 dark:text-sky-300 border border-sky-500/30'
                : 'text-slate-500 dark:text-slate-400 hover:bg-slate-200/60 dark:hover:bg-white/5'
            }`}
          >
            {t('tags.all', locale)}
          </button>
          {availableTags.map((tid) => {
            const td = getTagDisplay(tid, locale);
            const active = activeTagFilter === tid;
            return (
              <button
                key={tid}
                type="button"
                onClick={() => setActiveTagFilter(active ? null : tid)}
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-[11px] font-semibold border transition-all cursor-pointer shrink-0 ${
                  active
                    ? td.pill
                    : 'border-slate-200/70 dark:border-white/10 text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-white/5'
                }`}
              >
                <span className={`w-2 h-2 rounded-full ${td.dot}`} />
                <span>{td.label}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Honest Trash Info Banner */}
      {activeSection === 'trash' && (
        <div className="mx-4 md:mx-6 mt-3 px-3.5 py-2.5 rounded-2xl bg-slate-200/60 dark:bg-white/5 border border-slate-200/80 dark:border-white/10 flex items-start gap-2.5 text-xs text-slate-600 dark:text-slate-300">
          <Info className="w-4 h-4 text-sky-500 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <p>{t('trash.honestBanner', locale)}</p>
            {lockedVaultTrashCount > 0 && (
              <p className="text-amber-600 dark:text-amber-300 font-medium">
                {t('trash.lockedVaultNote', locale, { count: lockedVaultTrashCount })}
              </p>
            )}
          </div>
        </div>
      )}

      {/* Drag & Drop Overlay */}
      <AnimatePresence>
        {isDragging && (
          <motion.div
            variants={backdropVariants}
            initial="hidden"
            animate="visible"
            exit="exit"
            className="absolute inset-3 z-30 rounded-3xl border-2 border-dashed border-sky-400 bg-sky-500/10 backdrop-blur-md flex flex-col items-center justify-center gap-3 pointer-events-none"
          >
            <motion.div
              animate={{ y: [0, -6, 0] }}
              transition={{ repeat: Infinity, duration: 1.4, ease: 'easeInOut' }}
              className="w-16 h-16 rounded-2xl bg-gradient-to-br from-sky-400 to-indigo-500 flex items-center justify-center text-white shadow-xl shadow-sky-500/30"
            >
              <Upload className="w-8 h-8" />
            </motion.div>
            <p className="text-base font-bold text-sky-600 dark:text-sky-300">
              {t('drive.dropHere', locale)}
            </p>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Content */}
      <div className="flex-1 overflow-y-auto px-4 md:px-6 py-4 pb-32 md:pb-24">
        {visibleItems.length === 0 ? (
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={TG_SPRING_SOFT}
            className="h-full min-h-[260px] flex flex-col items-center justify-center text-center px-6"
          >
            <motion.div
              animate={{ y: [0, -5, 0] }}
              transition={{ repeat: Infinity, duration: 3.4, ease: 'easeInOut' }}
              className="w-16 h-16 rounded-3xl bg-gradient-to-br from-sky-500/15 to-indigo-500/15 border border-sky-500/20 flex items-center justify-center mb-4"
            >
              {activeSection === 'trash' ? (
                <Trash2 className="w-8 h-8 text-slate-400" />
              ) : activeSection === 'starred' ? (
                <Star className="w-8 h-8 text-amber-400" />
              ) : (
                <Folder className="w-8 h-8 text-sky-500" />
              )}
            </motion.div>
            <p className="font-semibold text-slate-700 dark:text-slate-200">
              {activeSection === 'trash'
                ? t('drive.emptyTrash', locale)
                : activeSection === 'starred'
                  ? t('drive.emptyStarred', locale)
                  : t('drive.emptyFolder', locale)}
            </p>
            {canUploadHere && (
              <>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-xs">
                  {t('drive.emptyHint', locale)}
                </p>
                <div className="mt-4 flex items-center gap-2">
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.95 }}
                    onClick={() => fileInputRef.current?.click()}
                    className="flex items-center gap-1.5 px-4 py-2.5 min-h-[42px] rounded-xl bg-gradient-to-r from-sky-500 to-indigo-500 text-white text-xs font-semibold shadow-md shadow-sky-500/25 cursor-pointer"
                  >
                    <Upload className="w-4 h-4" />
                    <span>{t('drive.upload', locale)}</span>
                  </motion.button>
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.95 }}
                    onClick={() => setFolderModalOpen(true)}
                    className="flex items-center gap-1.5 px-4 py-2.5 min-h-[42px] rounded-xl bg-slate-200/80 dark:bg-white/10 text-xs font-semibold cursor-pointer"
                  >
                    <FolderPlus className="w-4 h-4" />
                    <span>{t('drive.newFolder', locale)}</span>
                  </motion.button>
                </div>
              </>
            )}
          </motion.div>
        ) : viewMode === 'grid' ? (
          <motion.div
            key={`${activeSection}-${currentFolderId}-grid`}
            className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 sm:gap-4"
          >
            <AnimatePresence mode="popLayout">
              {visibleItems.map((item, idx) => (
                <FileCard
                  key={item.id}
                  item={item}
                  index={idx}
                  displayName={getDisplayName(item)}
                  mime={getDisplayMime(item)}
                  folderChildCount={folderChildCounts.get(item.id) ?? 0}
                  selected={selectedIds.includes(item.id)}
                  focused={idx === focusedIndex}
                  selectionMode={selectionMode}
                  onActivate={() => handleActivateItem(item)}
                  onSelect={(e) => handleItemSelect(item.id, e)}
                  onOpenMenu={(pos) => setMenuState({ item, pos })}
                  onDropItemOntoFolder={(draggedId, folderId) =>
                    void handleDropOntoFolder(draggedId, folderId)
                  }
                />
              ))}
            </AnimatePresence>
          </motion.div>
        ) : (
          /* Sortable List View Table */
          <div className="rounded-2xl border border-slate-200/80 dark:border-white/10 bg-white/95 dark:bg-slate-900/65 overflow-hidden shadow-sm">
            {/* Desktop sortable header */}
            <div className="hidden sm:grid sm:grid-cols-[36px_minmax(0,1fr)_120px_96px_110px_44px] items-center gap-2 px-3.5 py-2.5 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 border-b border-slate-200/80 dark:border-white/10 bg-slate-50/80 dark:bg-white/[0.03]">
              <button
                type="button"
                onClick={() =>
                  selectedIds.length === orderedIds.length
                    ? clearSelection()
                    : selectAll(orderedIds)
                }
                aria-label={t('action.select', locale)}
                className="w-6 h-6 flex items-center justify-center rounded-md hover:bg-slate-200/70 dark:hover:bg-white/10 cursor-pointer"
              >
                <span
                  className={`w-4 h-4 rounded border flex items-center justify-center ${
                    selectedIds.length === orderedIds.length && orderedIds.length > 0
                      ? 'bg-sky-500 border-sky-400 text-white'
                      : 'border-slate-300 dark:border-white/25'
                  }`}
                >
                  {selectedIds.length === orderedIds.length && orderedIds.length > 0 && (
                    <Check className="w-3 h-3 stroke-[3]" />
                  )}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setSort('name')}
                className="flex items-center gap-1 text-left hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                <span>{t('table.name', locale)}</span>
                <SortArrow field="name" />
              </button>
              <button
                type="button"
                onClick={() => setSort('type')}
                className="flex items-center gap-1 text-left hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                <span>{t('table.type', locale)}</span>
                <SortArrow field="type" />
              </button>
              <button
                type="button"
                onClick={() => setSort('size')}
                className="flex items-center gap-1 text-left hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                <span>{t('table.size', locale)}</span>
                <SortArrow field="size" />
              </button>
              <button
                type="button"
                onClick={() => setSort('updatedAt')}
                className="flex items-center gap-1 text-left hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                <span>{t('table.modified', locale)}</span>
                <SortArrow field="updatedAt" />
              </button>
              <span />
            </div>

            <div className="divide-y divide-slate-200/70 dark:divide-white/5">
              {visibleItems.map((item, idx) => {
                const name = getDisplayName(item);
                const mime = getDisplayMime(item);
                const isSelected = selectedIds.includes(item.id);
                const isRowDropTarget = dropListTargetId === item.id;
                const canDropRow = item.type === 'folder' && item.trashedAt === null;
                const typeLabel =
                  item.type === 'folder'
                    ? t('drive.folderType', locale)
                    : (mime.split('/')[1]?.toUpperCase() ?? 'FILE').slice(0, 12);

                return (
                  <div
                    key={item.id}
                    draggable={item.trashedAt === null}
                    onDragStart={(e) => {
                      e.dataTransfer.setData(TELECLOUD_DRAG_MIME, item.id);
                      e.dataTransfer.effectAllowed = 'move';
                    }}
                    onDragOver={(e) => {
                      if (!canDropRow) return;
                      if (e.dataTransfer.types.includes(TELECLOUD_DRAG_MIME)) {
                        e.preventDefault();
                        e.stopPropagation();
                        setDropListTargetId(item.id);
                      }
                    }}
                    onDragLeave={() => {
                      if (dropListTargetId === item.id) setDropListTargetId(null);
                    }}
                    onDrop={(e) => {
                      if (!canDropRow) return;
                      const draggedId = e.dataTransfer.getData(TELECLOUD_DRAG_MIME);
                      setDropListTargetId(null);
                      if (draggedId && draggedId !== item.id) {
                        e.preventDefault();
                        e.stopPropagation();
                        void handleDropOntoFolder(draggedId, item.id);
                      }
                    }}
                    onClick={(e) => {
                      if (e.ctrlKey || e.metaKey || e.shiftKey || selectionMode) {
                        handleItemSelect(item.id, e);
                      } else {
                        handleActivateItem(item);
                      }
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      setMenuState({ item, pos: { x: e.clientX, y: e.clientY } });
                    }}
                    className={`group flex sm:grid sm:grid-cols-[36px_minmax(0,1fr)_120px_96px_110px_44px] items-center gap-2.5 sm:gap-2 px-3.5 py-2.5 transition-colors cursor-pointer ${
                      isRowDropTarget
                        ? 'bg-sky-500/20 ring-1 ring-inset ring-sky-400'
                        : isSelected
                          ? 'bg-sky-500/10'
                          : idx === focusedIndex
                            ? 'bg-sky-500/[0.08] ring-1 ring-inset ring-sky-400/50'
                            : 'hover:bg-slate-100/70 dark:hover:bg-white/[0.04]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleItemSelect(item.id, e);
                      }}
                      aria-label={isSelected ? t('action.deselect', locale) : t('action.select', locale)}
                      className="min-w-[44px] min-h-[44px] sm:min-w-[28px] sm:min-h-[28px] flex items-center justify-center cursor-pointer"
                    >
                      <span
                        className={`w-4 h-4 rounded border flex items-center justify-center ${
                          isSelected
                            ? 'bg-sky-500 border-sky-400 text-white'
                            : 'border-slate-300 dark:border-white/25'
                        }`}
                      >
                        {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                      </span>
                    </button>

                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <div className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-white/5 flex items-center justify-center shrink-0">
                        <ItemTypeIcon item={item} mime={mime} size="sm" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span
                            translate="no"
                            className="notranslate font-medium text-sm text-slate-900 dark:text-slate-100 truncate"
                          >
                            {name}
                          </span>
                          {item.starred && (
                            <Star className="w-3.5 h-3.5 text-amber-400 fill-amber-400 shrink-0" />
                          )}
                          {getDisplayTags(item)
                            .slice(0, 3)
                            .map((tid) => {
                              const td = getTagDisplay(tid, locale);
                              return (
                                <span
                                  key={tid}
                                  title={td.label}
                                  className={`w-2 h-2 rounded-full shrink-0 ${td.dot}`}
                                />
                              );
                            })}
                        </div>
                        <div className="sm:hidden text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {item.type === 'folder'
                            ? t('drive.itemsCount', locale, {
                                count: folderChildCounts.get(item.id) ?? 0,
                              })
                            : `${formatBytes(item.size)} · ${formatRelativeDate(item.updatedAt, locale)}`}
                        </div>
                      </div>
                    </div>

                    <span className="hidden sm:block text-xs text-slate-500 dark:text-slate-400 truncate">
                      {typeLabel}
                    </span>
                    <span className="hidden sm:block text-xs text-slate-500 dark:text-slate-400">
                      {item.type === 'folder' ? '—' : formatBytes(item.size)}
                    </span>
                    <span className="hidden sm:block text-xs text-slate-500 dark:text-slate-400">
                      {formatRelativeDate(item.updatedAt, locale)}
                    </span>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        const r = e.currentTarget.getBoundingClientRect();
                        setMenuState({ item, pos: { x: r.right - 220, y: r.bottom + 6 } });
                      }}
                      aria-label={t('action.more', locale)}
                      className="min-w-[44px] min-h-[44px] sm:min-w-[32px] sm:min-h-[32px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-200/70 dark:hover:bg-white/10 transition-colors cursor-pointer"
                    >
                      <MoreHorizontal className="w-4 h-4" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Unified Expandable Mobile FAB (replaces duplicate Upload CTA) */}
      {canUploadHere && (
        <div className="md:hidden fixed right-4 bottom-[84px] mb-safe z-30 flex flex-col items-end gap-2">
          <AnimatePresence>
            {fabOpen && (
              <>
                {onNewNote && (
                  <motion.button
                    type="button"
                    initial={{ opacity: 0, y: 12, scale: 0.9 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 8, scale: 0.9 }}
                    transition={TG_SPRING}
                    onClick={() => {
                      setFabOpen(false);
                      onNewNote();
                    }}
                    className="flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-white/15 shadow-xl text-xs font-semibold text-slate-900 dark:text-white cursor-pointer"
                  >
                    <FilePlus2 className="w-4 h-4 text-amber-500" />
                    <span>{t('note.newButton', locale)}</span>
                  </motion.button>
                )}
                <motion.button
                  type="button"
                  initial={{ opacity: 0, y: 12, scale: 0.9 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 8, scale: 0.9 }}
                  transition={TG_SPRING}
                  onClick={() => {
                    setFabOpen(false);
                    setFolderModalOpen(true);
                  }}
                  className="flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-white/15 shadow-xl text-xs font-semibold text-slate-900 dark:text-white cursor-pointer"
                >
                  <FolderPlus className="w-4 h-4 text-sky-500" />
                  <span>{t('drive.newFolder', locale)}</span>
                </motion.button>
                <motion.button
                  type="button"
                  initial={{ opacity: 0, y: 12, scale: 0.9 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 8, scale: 0.9 }}
                  transition={TG_SPRING}
                  onClick={() => {
                    setFabOpen(false);
                    folderInputRef.current?.click();
                  }}
                  className="flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-white/15 shadow-xl text-xs font-semibold text-slate-900 dark:text-white cursor-pointer"
                >
                  <FolderUp className="w-4 h-4 text-emerald-500" />
                  <span>{t('drive.uploadFolder', locale)}</span>
                </motion.button>
                <motion.button
                  type="button"
                  initial={{ opacity: 0, y: 12, scale: 0.9 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 8, scale: 0.9 }}
                  transition={TG_SPRING}
                  onClick={() => {
                    setFabOpen(false);
                    fileInputRef.current?.click();
                  }}
                  className="flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-white/15 shadow-xl text-xs font-semibold text-slate-900 dark:text-white cursor-pointer"
                >
                  <Upload className="w-4 h-4 text-indigo-500" />
                  <span>{t('drive.upload', locale)}</span>
                </motion.button>
              </>
            )}
          </AnimatePresence>

          <motion.button
            type="button"
            initial={{ scale: 0, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            whileTap={{ scale: 0.9 }}
            transition={TG_SPRING_BOUNCY}
            onClick={() => setFabOpen((o) => !o)}
            className="w-14 h-14 rounded-2xl bg-gradient-to-br from-sky-400 via-sky-500 to-indigo-600 text-white shadow-xl shadow-sky-500/35 flex items-center justify-center cursor-pointer ring-1 ring-white/25"
            aria-label={t('drive.upload', locale)}
          >
            <motion.span animate={{ rotate: fabOpen ? 45 : 0 }} transition={TG_SPRING}>
              {fabOpen ? <X className="w-6 h-6" /> : <Plus className="w-6 h-6" />}
            </motion.span>
          </motion.button>
        </div>
      )}

      {/* Custom Context Menu / Mobile Action Sheet */}
      <ContextMenu
        item={menuState?.item ?? null}
        position={menuState?.pos ?? null}
        onClose={() => setMenuState(null)}
        onRename={(item) => {
          setRenamingId(item.id);
          setRenameValue(getDisplayName(item));
        }}
        onMove={(item) => setMovingIds([item.id])}
        onOpenFolder={(folderId) => setCurrentFolderId(folderId)}
        onShareEncrypted={onShareEncrypted}
      />

      {/* Multi-select Floating Bulk Action Bar */}
      <BulkActionBar items={visibleItems} onRequestBatchMove={(ids) => setMovingIds(ids)} />

      {/* New Folder Modal */}
      <AnimatePresence>
        {folderModalOpen && (
          <motion.div
            variants={backdropVariants}
            initial="hidden"
            animate="visible"
            exit="exit"
            onClick={() => setFolderModalOpen(false)}
            className="fixed inset-0 z-50 bg-black/55 backdrop-blur-md flex items-center justify-center p-4"
          >
            <motion.form
              variants={modalVariants}
              initial="hidden"
              animate="visible"
              exit="exit"
              onClick={(e) => e.stopPropagation()}
              onSubmit={handleCreateFolder}
              className="w-full max-w-sm rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-white/10 p-5 space-y-4 shadow-2xl"
            >
              <h3 className="font-bold text-base">{t('drive.newFolder', locale)}</h3>
              <input
                autoFocus
                type="text"
                value={folderName}
                onChange={(e) => setFolderName(e.target.value)}
                placeholder={t('drive.folderNamePlaceholder', locale)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-white/10 text-sm outline-none focus:border-sky-500"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setFolderModalOpen(false)}
                  className="px-3.5 py-2 rounded-xl text-sm text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer"
                >
                  {t('drive.cancel', locale)}
                </button>
                <motion.button
                  type="submit"
                  whileTap={{ scale: 0.96 }}
                  className="px-4 py-2 rounded-xl bg-gradient-to-r from-sky-500 to-indigo-500 hover:from-sky-400 hover:to-indigo-400 text-white text-sm font-semibold shadow-md shadow-sky-500/20 cursor-pointer"
                >
                  {t('drive.create', locale)}
                </motion.button>
              </div>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Rename Modal */}
      <AnimatePresence>
        {renamingId && (
          <motion.div
            variants={backdropVariants}
            initial="hidden"
            animate="visible"
            exit="exit"
            onClick={() => setRenamingId(null)}
            className="fixed inset-0 z-50 bg-black/55 backdrop-blur-md flex items-center justify-center p-4"
          >
            <motion.form
              variants={modalVariants}
              initial="hidden"
              animate="visible"
              exit="exit"
              onClick={(e) => e.stopPropagation()}
              onSubmit={handleRenameSubmit}
              className="w-full max-w-sm rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-white/10 p-5 space-y-4 shadow-2xl"
            >
              <h3 className="font-bold text-base">{t('action.rename', locale)}</h3>
              <input
                autoFocus
                type="text"
                value={renameValue}
                onChange={(e) => setRenameValue(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-white/10 text-sm outline-none focus:border-sky-500"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setRenamingId(null)}
                  className="px-3.5 py-2 rounded-xl text-sm text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer"
                >
                  {t('drive.cancel', locale)}
                </button>
                <motion.button
                  type="submit"
                  whileTap={{ scale: 0.96 }}
                  className="px-4 py-2 rounded-xl bg-gradient-to-r from-sky-500 to-indigo-500 hover:from-sky-400 hover:to-indigo-400 text-white text-sm font-semibold shadow-md shadow-sky-500/20 cursor-pointer"
                >
                  {t('drive.save', locale)}
                </motion.button>
              </div>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Move / Batch Move Modal */}
      <AnimatePresence>
        {movingIds && movingReferenceItem && (
          <motion.div
            variants={backdropVariants}
            initial="hidden"
            animate="visible"
            exit="exit"
            onClick={() => setMovingIds(null)}
            className="fixed inset-0 z-50 bg-black/55 backdrop-blur-md flex items-center justify-center p-4"
          >
            <motion.div
              variants={modalVariants}
              initial="hidden"
              animate="visible"
              exit="exit"
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-white/10 p-5 space-y-3 shadow-2xl"
            >
              <h3 className="font-bold text-base">
                {movingIds.length > 1
                  ? t('bulk.moveTitle', locale, { count: movingIds.length })
                  : `${t('action.move', locale)}: ${getDisplayName(movingReferenceItem)}`}
              </h3>
              <div className="space-y-1 max-h-60 overflow-y-auto">
                <button
                  type="button"
                  onClick={() => handleMoveTo('root')}
                  className="w-full flex items-center gap-2 px-3 py-2.5 min-h-[42px] rounded-xl hover:bg-slate-100 dark:hover:bg-white/10 text-sm cursor-pointer"
                >
                  <Folder className="w-4 h-4 text-sky-500" />
                  <span>{t('drive.root', locale)}</span>
                </button>
                {moveDestinationFolders.map((folder) => (
                  <button
                    key={folder.id}
                    type="button"
                    onClick={() => handleMoveTo(folder.id)}
                    className="w-full flex items-center gap-2 px-3 py-2.5 min-h-[42px] rounded-xl hover:bg-slate-100 dark:hover:bg-white/10 text-sm cursor-pointer"
                  >
                    <Folder className="w-4 h-4 text-sky-500" />
                    <span className="truncate">{getDisplayName(folder)}</span>
                  </button>
                ))}
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setMovingIds(null)}
                  className="px-3.5 py-2 rounded-xl text-sm text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer"
                >
                  {t('drive.cancel', locale)}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Empty Trash Confirmation Modal */}
      <AnimatePresence>
        {emptyTrashConfirmOpen && (
          <motion.div
            variants={backdropVariants}
            initial="hidden"
            animate="visible"
            exit="exit"
            onClick={() => setEmptyTrashConfirmOpen(false)}
            className="fixed inset-0 z-50 bg-black/55 backdrop-blur-md flex items-center justify-center p-4"
          >
            <motion.div
              variants={modalVariants}
              initial="hidden"
              animate="visible"
              exit="exit"
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-white/10 p-5 space-y-4 shadow-2xl"
            >
              <div className="space-y-1.5">
                <h3 className="font-bold text-base text-slate-900 dark:text-white">
                  {t('trash.confirmTitle', locale)}
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {t('trash.confirmDesc', locale)}
                </p>
                {lockedVaultTrashCount > 0 && (
                  <p className="text-xs text-amber-600 dark:text-amber-300 font-medium pt-1">
                    {t('trash.lockedVaultNote', locale, { count: lockedVaultTrashCount })}
                  </p>
                )}
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEmptyTrashConfirmOpen(false)}
                  className="px-3.5 py-2 rounded-xl text-sm text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer"
                >
                  {t('drive.cancel', locale)}
                </button>
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.96 }}
                  onClick={handleConfirmEmptyTrash}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-sm font-semibold shadow-md shadow-rose-500/20 cursor-pointer"
                >
                  {t('trash.emptyButton', locale)}
                </motion.button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
