import { useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ChevronRight,
  Download,
  Eye,
  File,
  FileImage,
  FileText,
  Film,
  Folder,
  FolderInput,
  FolderPlus,
  LayoutGrid,
  List,
  Lock,
  Music,
  Pencil,
  Plus,
  RotateCcw,
  Star,
  Trash2,
  Upload,
} from 'lucide-react';
import type { DriveItem } from '../types/drive';
import { useDriveStore } from '../store/useDriveStore';
import { getBreadcrumbs, searchItems } from '../lib/indexSync';
import { t } from '../lib/i18n';
import {
  backdropVariants,
  itemVariants,
  modalVariants,
  TG_SPRING,
  TG_SPRING_BOUNCY,
  TG_SPRING_SOFT,
} from '../lib/motion';
import { VaultGate } from './VaultGate';

function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / 1024 ** i).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

function ItemIcon({ item, mime }: { item: DriveItem; mime: string }) {
  if (item.type === 'folder') {
    return <Folder className="w-6 h-6 text-sky-500 fill-sky-500/20" />;
  }
  if (mime.startsWith('image/')) return <FileImage className="w-6 h-6 text-emerald-500" />;
  if (mime.startsWith('video/')) return <Film className="w-6 h-6 text-purple-500" />;
  if (mime.startsWith('audio/')) return <Music className="w-6 h-6 text-pink-500" />;
  if (mime === 'application/pdf' || mime.startsWith('text/')) {
    return <FileText className="w-6 h-6 text-amber-500" />;
  }
  return <File className="w-6 h-6 text-slate-400" />;
}

export function FileBrowser() {
  const {
    locale,
    index,
    currentFolderId,
    activeSection,
    searchQuery,
    viewMode,
    vaultKey,
    vaultMetaMap,
    setCurrentFolderId,
    setViewMode,
    setPreviewItemId,
    lockVault,
    createFolder,
    renameItem,
    moveItem,
    toggleStar,
    trashItem,
    restoreItem,
    permanentlyDeleteItem,
    uploadFiles,
    downloadItem,
    showToast,
  } = useDriveStore();

  const fileInputRef = useRef<HTMLInputElement>(null);
  const dragDepthRef = useRef(0);
  const [isDragging, setIsDragging] = useState(false);
  const [folderModalOpen, setFolderModalOpen] = useState(false);
  const [folderName, setFolderName] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [movingId, setMovingId] = useState<string | null>(null);

  if (activeSection === 'vault' && !vaultKey) {
    return <VaultGate />;
  }

  const getDisplayName = (item: DriveItem) => vaultMetaMap[item.id]?.name ?? item.name;
  const getDisplayMime = (item: DriveItem) => vaultMetaMap[item.id]?.mimeType ?? item.mimeType;

  const resolvedNameMap = new Map<string, string>(
    Object.entries(vaultMetaMap).map(([id, meta]) => [id, meta.name]),
  );

  const isSearching = Boolean(searchQuery.trim());
  let visibleItems: DriveItem[];
  if (isSearching) {
    visibleItems = searchItems(index, searchQuery, Boolean(vaultKey), resolvedNameMap);
  } else if (activeSection === 'trash') {
    visibleItems = index.items.filter(
      (i) => i.trashedAt !== null && (!i.isVault || Boolean(vaultKey)),
    );
  } else if (activeSection === 'starred') {
    visibleItems = index.items.filter(
      (i) => i.trashedAt === null && i.starred && (!i.isVault || Boolean(vaultKey)),
    );
  } else if (activeSection === 'vault') {
    visibleItems = index.items.filter(
      (i) => i.trashedAt === null && i.isVault && i.parentId === currentFolderId,
    );
  } else {
    visibleItems = index.items.filter(
      (i) => i.trashedAt === null && !i.isVault && i.parentId === currentFolderId,
    );
  }

  visibleItems = [...visibleItems].sort((a, b) => {
    if (a.type !== b.type) return a.type === 'folder' ? -1 : 1;
    return getDisplayName(a).localeCompare(getDisplayName(b));
  });

  const breadcrumbs =
    !isSearching && (activeSection === 'files' || activeSection === 'vault')
      ? getBreadcrumbs(index, currentFolderId, resolvedNameMap)
      : [];

  const movingItemObj = movingId ? index.items.find((i) => i.id === movingId) ?? null : null;
  const moveDestinationFolders = movingItemObj
    ? index.items.filter(
        (i) =>
          i.type === 'folder' &&
          i.trashedAt === null &&
          i.isVault === movingItemObj.isVault &&
          i.id !== movingItemObj.id,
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

  const openItem = (item: DriveItem) => {
    if (activeSection === 'trash') return;
    if (item.type === 'folder') setCurrentFolderId(item.id);
    else setPreviewItemId(item.id);
  };

  const canModifyCurrentSection = activeSection === 'files' || activeSection === 'vault';

  return (
    <div
      className="flex-1 flex flex-col min-h-0 relative"
      onDragEnter={(e) => {
        e.preventDefault();
        if (!canModifyCurrentSection) return;
        dragDepthRef.current++;
        setIsDragging(true);
      }}
      onDragOver={(e) => {
        e.preventDefault();
      }}
      onDragLeave={(e) => {
        e.preventDefault();
        dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
        if (dragDepthRef.current === 0) setIsDragging(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        dragDepthRef.current = 0;
        setIsDragging(false);
        if (canModifyCurrentSection) {
          void handleFilesSelected(e.dataTransfer.files);
        }
      }}
    >
      <AnimatePresence>
        {isDragging && (
          <motion.div
            initial={{ opacity: 0, scale: 0.98 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.98 }}
            transition={TG_SPRING}
            className="absolute inset-3 z-30 rounded-[28px] border-2 border-dashed border-sky-500 bg-sky-500/12 backdrop-blur-md flex flex-col items-center justify-center gap-2 pointer-events-none"
          >
            <Upload className="w-10 h-10 text-sky-500 animate-bounce" />
            <div className="text-sky-600 dark:text-sky-300 font-bold text-base">
              {t('drive.dropHere', locale)}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 sm:px-6 py-3 border-b border-slate-200/80 dark:border-white/10">
        {/* Breadcrumbs */}
        <div className="flex items-center gap-1 text-sm font-semibold overflow-x-auto no-scrollbar">
          <button
            type="button"
            onClick={() => setCurrentFolderId('root')}
            className="hover:text-sky-500 transition shrink-0 cursor-pointer"
          >
            {activeSection === 'vault'
              ? t('nav.vault', locale)
              : activeSection === 'starred'
                ? t('nav.starred', locale)
                : activeSection === 'trash'
                  ? t('nav.trash', locale)
                  : t('drive.root', locale)}
          </button>
          {breadcrumbs.map((crumb) => (
            <div key={crumb.id} className="flex items-center gap-1 shrink-0">
              <ChevronRight className="w-4 h-4 text-slate-400" />
              <button
                type="button"
                onClick={() => setCurrentFolderId(crumb.id)}
                className="hover:text-sky-500 transition cursor-pointer"
              >
                {crumb.name}
              </button>
            </div>
          ))}
        </div>

        {/* Actions */}
        <div className="flex items-center gap-2">
          {activeSection === 'vault' && (
            <motion.button
              type="button"
              whileTap={{ scale: 0.94 }}
              onClick={lockVault}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-500/12 text-indigo-600 dark:text-indigo-300 text-xs font-semibold hover:bg-indigo-500/20 transition cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5" />
              {t('vault.lockButton', locale)}
            </motion.button>
          )}

          {canModifyCurrentSection && (
            <>
              <motion.button
                type="button"
                whileTap={{ scale: 0.94 }}
                onClick={() => setFolderModalOpen(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-200/80 dark:bg-white/10 hover:bg-slate-300/70 dark:hover:bg-white/15 text-xs font-semibold transition cursor-pointer"
              >
                <FolderPlus className="w-4 h-4" />
                <span>{t('drive.newFolder', locale)}</span>
              </motion.button>
              <motion.button
                type="button"
                whileTap={{ scale: 0.94 }}
                onClick={() => fileInputRef.current?.click()}
                className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 hover:from-sky-400 hover:to-blue-500 text-white text-xs font-semibold shadow-md shadow-sky-500/20 transition cursor-pointer"
              >
                <Upload className="w-4 h-4" />
                <span>{t('drive.upload', locale)}</span>
              </motion.button>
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
            </>
          )}

          {/* Animated Grid/List toggle */}
          <div className="hidden sm:flex items-center rounded-xl bg-slate-200/70 dark:bg-white/8 p-0.5">
            {(['grid', 'list'] as const).map((vm) => {
              const active = viewMode === vm;
              return (
                <button
                  key={vm}
                  type="button"
                  onClick={() => setViewMode(vm)}
                  className={`relative z-10 p-1.5 rounded-lg transition-colors cursor-pointer ${
                    active ? 'text-slate-900 dark:text-white' : 'text-slate-500'
                  }`}
                  aria-label={vm === 'grid' ? 'Grid view' : 'List view'}
                >
                  {active && (
                    <motion.span
                      layoutId="view-mode-pill"
                      transition={TG_SPRING}
                      className="absolute inset-0 -z-10 rounded-lg bg-white dark:bg-slate-700 shadow-sm"
                    />
                  )}
                  {vm === 'grid' ? (
                    <LayoutGrid className="w-3.5 h-3.5" />
                  ) : (
                    <List className="w-3.5 h-3.5" />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* File Grid / List */}
      <div className="flex-1 overflow-y-auto p-4 sm:p-6 pb-28 md:pb-8">
        <AnimatePresence mode="wait">
          {visibleItems.length === 0 ? (
            <motion.div
              key="empty"
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              transition={TG_SPRING_SOFT}
              className="h-full min-h-[280px] flex flex-col items-center justify-center text-center text-slate-400"
            >
              <motion.div
                animate={{ y: [0, -6, 0] }}
                transition={{ duration: 3.5, repeat: Infinity, ease: 'easeInOut' }}
                className="w-16 h-16 rounded-3xl bg-slate-200/70 dark:bg-white/6 flex items-center justify-center mb-3"
              >
                <Folder className="w-8 h-8 text-sky-500/70" />
              </motion.div>
              <div className="font-semibold text-slate-700 dark:text-slate-200">
                {activeSection === 'trash'
                  ? t('drive.emptyTrash', locale)
                  : activeSection === 'starred'
                    ? t('drive.emptyStarred', locale)
                    : t('drive.emptyFolder', locale)}
              </div>
              {canModifyCurrentSection && (
                <p className="mt-1 text-xs max-w-xs text-slate-500 dark:text-slate-400">
                  {t('drive.emptyHint', locale)}
                </p>
              )}
            </motion.div>
          ) : viewMode === 'grid' ? (
            <motion.div
              key={`grid-${activeSection}-${currentFolderId}`}
              layout
              className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 sm:gap-4"
            >
              <AnimatePresence>
                {visibleItems.map((item, idx) => {
                  const name = getDisplayName(item);
                  const mime = getDisplayMime(item);
                  return (
                    <motion.div
                      key={item.id}
                      layout
                      custom={idx}
                      variants={itemVariants}
                      initial="hidden"
                      animate="visible"
                      exit="exit"
                      whileHover={{ y: -3 }}
                      onDoubleClick={() => openItem(item)}
                      className="group rounded-3xl bg-white dark:bg-slate-900/80 border border-slate-200/80 dark:border-white/8 p-3.5 hover:border-sky-500/40 hover:shadow-xl hover:shadow-sky-500/5 transition-shadow flex flex-col justify-between gap-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <motion.button
                          type="button"
                          whileTap={{ scale: 0.92 }}
                          onClick={() => openItem(item)}
                          className="p-2.5 rounded-2xl bg-slate-100 dark:bg-white/6 cursor-pointer"
                        >
                          <ItemIcon item={item} mime={mime} />
                        </motion.button>
                        {activeSection !== 'trash' && (
                          <motion.button
                            type="button"
                            whileTap={{ scale: 1.35 }}
                            transition={TG_SPRING_BOUNCY}
                            onClick={() => void toggleStar(item.id).catch(handleError)}
                            className={`p-1.5 rounded-xl transition cursor-pointer ${
                              item.starred
                                ? 'text-amber-400'
                                : 'text-slate-300 dark:text-slate-600 hover:text-amber-400'
                            }`}
                            aria-label={t(item.starred ? 'action.unstar' : 'action.star', locale)}
                          >
                            <Star className={`w-4 h-4 ${item.starred ? 'fill-amber-400' : ''}`} />
                          </motion.button>
                        )}
                      </div>

                      <div>
                        <button
                          type="button"
                          onClick={() => openItem(item)}
                          className="text-left text-sm font-semibold text-slate-900 dark:text-slate-100 truncate block w-full hover:text-sky-500 cursor-pointer"
                          title={name}
                        >
                          {name}
                        </button>
                        <div className="mt-0.5 text-[11px] text-slate-400">
                          {item.type === 'folder' ? t('drive.folderType', locale) : formatBytes(item.size)}
                        </div>
                      </div>

                      <div className="flex items-center justify-end gap-0.5 pt-1.5 border-t border-slate-100 dark:border-white/6">
                        {activeSection === 'trash' ? (
                          <>
                            <motion.button
                              type="button"
                              whileTap={{ scale: 0.85 }}
                              onClick={() => void restoreItem(item.id).catch(handleError)}
                              className="p-1.5 rounded-xl hover:bg-emerald-500/10 text-emerald-500 cursor-pointer"
                              title={t('action.restore', locale)}
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                            </motion.button>
                            <motion.button
                              type="button"
                              whileTap={{ scale: 0.85 }}
                              onClick={() => void permanentlyDeleteItem(item.id).catch(handleError)}
                              className="p-1.5 rounded-xl hover:bg-rose-500/10 text-rose-500 cursor-pointer"
                              title={t('action.deleteForever', locale)}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </motion.button>
                          </>
                        ) : (
                          <>
                            {item.type === 'file' && (
                              <>
                                <motion.button
                                  type="button"
                                  whileTap={{ scale: 0.85 }}
                                  onClick={() => setPreviewItemId(item.id)}
                                  className="p-1.5 rounded-xl hover:bg-slate-100 dark:hover:bg-white/10 text-slate-500 cursor-pointer"
                                  title={t('action.preview', locale)}
                                >
                                  <Eye className="w-3.5 h-3.5" />
                                </motion.button>
                                <motion.button
                                  type="button"
                                  whileTap={{ scale: 0.85 }}
                                  onClick={() => void downloadItem(item.id)}
                                  className="p-1.5 rounded-xl hover:bg-sky-500/10 text-sky-500 cursor-pointer"
                                  title={t('action.download', locale)}
                                >
                                  <Download className="w-3.5 h-3.5" />
                                </motion.button>
                              </>
                            )}
                            <motion.button
                              type="button"
                              whileTap={{ scale: 0.85 }}
                              onClick={() => setMovingId(item.id)}
                              className="p-1.5 rounded-xl hover:bg-slate-100 dark:hover:bg-white/10 text-slate-500 cursor-pointer"
                              title={t('action.move', locale)}
                            >
                              <FolderInput className="w-3.5 h-3.5" />
                            </motion.button>
                            <motion.button
                              type="button"
                              whileTap={{ scale: 0.85 }}
                              onClick={() => {
                                setRenamingId(item.id);
                                setRenameValue(name);
                              }}
                              className="p-1.5 rounded-xl hover:bg-slate-100 dark:hover:bg-white/10 text-slate-500 cursor-pointer"
                              title={t('action.rename', locale)}
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </motion.button>
                            <motion.button
                              type="button"
                              whileTap={{ scale: 0.85 }}
                              onClick={() => void trashItem(item.id).catch(handleError)}
                              className="p-1.5 rounded-xl hover:bg-rose-500/10 text-rose-500 cursor-pointer"
                              title={t('action.trash', locale)}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </motion.button>
                          </>
                        )}
                      </div>
                    </motion.div>
                  );
                })}
              </AnimatePresence>
            </motion.div>
          ) : (
            <motion.div
              key={`list-${activeSection}-${currentFolderId}`}
              layout
              className="rounded-3xl bg-white dark:bg-slate-900/80 border border-slate-200/80 dark:border-white/8 divide-y divide-slate-100 dark:divide-white/6 overflow-hidden"
            >
              <AnimatePresence>
                {visibleItems.map((item, idx) => {
                  const name = getDisplayName(item);
                  const mime = getDisplayMime(item);
                  return (
                    <motion.div
                      key={item.id}
                      layout
                      custom={idx}
                      variants={itemVariants}
                      initial="hidden"
                      animate="visible"
                      exit="exit"
                      className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-slate-50 dark:hover:bg-white/5 transition"
                    >
                      <button
                        type="button"
                        onClick={() => openItem(item)}
                        className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer"
                      >
                        <ItemIcon item={item} mime={mime} />
                        <span className="text-sm font-semibold truncate">{name}</span>
                      </button>
                      <span className="text-xs text-slate-400 hidden sm:inline tabular-nums">
                        {item.type === 'folder' ? '—' : formatBytes(item.size)}
                      </span>
                      <div className="flex items-center gap-0.5">
                        {activeSection === 'trash' ? (
                          <>
                            <button
                              type="button"
                              onClick={() => void restoreItem(item.id).catch(handleError)}
                              className="p-1.5 rounded-xl hover:bg-emerald-500/10 text-emerald-500 cursor-pointer"
                              title={t('action.restore', locale)}
                            >
                              <RotateCcw className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void permanentlyDeleteItem(item.id).catch(handleError)}
                              className="p-1.5 rounded-xl hover:bg-rose-500/10 text-rose-500 cursor-pointer"
                              title={t('action.deleteForever', locale)}
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => void toggleStar(item.id).catch(handleError)}
                              className={`p-1.5 rounded-xl hover:bg-slate-200/70 dark:hover:bg-white/10 cursor-pointer ${
                                item.starred ? 'text-amber-400' : 'text-slate-400'
                              }`}
                              title={t(item.starred ? 'action.unstar' : 'action.star', locale)}
                            >
                              <Star className={`w-4 h-4 ${item.starred ? 'fill-amber-400' : ''}`} />
                            </button>
                            {item.type === 'file' && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => setPreviewItemId(item.id)}
                                  className="p-1.5 rounded-xl hover:bg-slate-200/70 dark:hover:bg-white/10 text-slate-500 cursor-pointer"
                                  title={t('action.preview', locale)}
                                >
                                  <Eye className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void downloadItem(item.id)}
                                  className="p-1.5 rounded-xl hover:bg-sky-500/10 text-sky-500 cursor-pointer"
                                  title={t('action.download', locale)}
                                >
                                  <Download className="w-4 h-4" />
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              onClick={() => setMovingId(item.id)}
                              className="p-1.5 rounded-xl hover:bg-slate-200/70 dark:hover:bg-white/10 text-slate-500 cursor-pointer"
                              title={t('action.move', locale)}
                            >
                              <FolderInput className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setRenamingId(item.id);
                                setRenameValue(name);
                              }}
                              className="p-1.5 rounded-xl hover:bg-slate-200/70 dark:hover:bg-white/10 text-slate-500 cursor-pointer"
                              title={t('action.rename', locale)}
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void trashItem(item.id).catch(handleError)}
                              className="p-1.5 rounded-xl hover:bg-rose-500/10 text-rose-500 cursor-pointer"
                              title={t('action.trash', locale)}
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </>
                        )}
                      </div>
                    </motion.div>
                  );
                })}
              </AnimatePresence>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Mobile Telegram-style Floating Action Button */}
      {canModifyCurrentSection && (
        <motion.button
          type="button"
          whileHover={{ scale: 1.05 }}
          whileTap={{ scale: 0.9 }}
          transition={TG_SPRING_BOUNCY}
          onClick={() => fileInputRef.current?.click()}
          className="md:hidden fixed right-4 bottom-24 mb-safe z-30 w-14 h-14 rounded-full bg-gradient-to-br from-sky-500 to-indigo-600 text-white shadow-xl shadow-sky-500/35 flex items-center justify-center cursor-pointer"
          aria-label={t('drive.upload', locale)}
        >
          <Plus className="w-6 h-6" />
        </motion.button>
      )}

      {/* Create Folder Modal */}
      <AnimatePresence>
        {folderModalOpen && (
          <motion.div
            variants={backdropVariants}
            initial="hidden"
            animate="visible"
            exit="exit"
            onClick={() => setFolderModalOpen(false)}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-sm p-4"
          >
            <motion.form
              variants={modalVariants}
              initial="hidden"
              animate="visible"
              exit="exit"
              onClick={(e) => e.stopPropagation()}
              onSubmit={handleCreateFolder}
              className="w-full max-w-xs rounded-[24px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-white/10 p-5 space-y-4 shadow-2xl"
            >
              <h3 className="font-bold text-base">{t('drive.newFolder', locale)}</h3>
              <input
                type="text"
                autoFocus
                required
                value={folderName}
                onChange={(e) => setFolderName(e.target.value)}
                placeholder={t('drive.folderNamePlaceholder', locale)}
                className="w-full rounded-2xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-white/10 px-3.5 py-2.5 text-sm focus:outline-none focus:border-sky-500"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setFolderModalOpen(false)}
                  className="px-3.5 py-2 rounded-xl text-xs font-semibold text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer"
                >
                  {t('drive.cancel', locale)}
                </button>
                <motion.button
                  type="submit"
                  whileTap={{ scale: 0.95 }}
                  className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold cursor-pointer"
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
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-sm p-4"
          >
            <motion.form
              variants={modalVariants}
              initial="hidden"
              animate="visible"
              exit="exit"
              onClick={(e) => e.stopPropagation()}
              onSubmit={handleRenameSubmit}
              className="w-full max-w-xs rounded-[24px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-white/10 p-5 space-y-4 shadow-2xl"
            >
              <h3 className="font-bold text-base">{t('action.rename', locale)}</h3>
              <input
                type="text"
                autoFocus
                required
                value={renameValue}
                onChange={(e) => setRenameValue(e.target.value)}
                className="w-full rounded-2xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-white/10 px-3.5 py-2.5 text-sm focus:outline-none focus:border-sky-500"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setRenamingId(null)}
                  className="px-3.5 py-2 rounded-xl text-xs font-semibold text-slate-500 cursor-pointer"
                >
                  {t('drive.cancel', locale)}
                </button>
                <motion.button
                  type="submit"
                  whileTap={{ scale: 0.95 }}
                  className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold cursor-pointer"
                >
                  {t('drive.save', locale)}
                </motion.button>
              </div>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Move Modal */}
      <AnimatePresence>
        {movingItemObj && (
          <motion.div
            variants={backdropVariants}
            initial="hidden"
            animate="visible"
            exit="exit"
            onClick={() => setMovingId(null)}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-sm p-4"
          >
            <motion.div
              variants={modalVariants}
              initial="hidden"
              animate="visible"
              exit="exit"
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-xs rounded-[24px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-white/10 p-5 space-y-3 shadow-2xl"
            >
              <h3 className="font-bold text-base">{t('action.move', locale)}</h3>
              <div className="max-h-56 overflow-y-auto space-y-1">
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await moveItem(movingItemObj.id, 'root');
                      setMovingId(null);
                    } catch (err) {
                      handleError(err);
                    }
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl hover:bg-slate-100 dark:hover:bg-white/10 text-sm font-medium text-left cursor-pointer"
                >
                  <Folder className="w-4 h-4 text-sky-500" />
                  <span>{t('drive.root', locale)}</span>
                </button>
                {moveDestinationFolders.map((folder) => (
                  <button
                    key={folder.id}
                    type="button"
                    onClick={async () => {
                      try {
                        await moveItem(movingItemObj.id, folder.id);
                        setMovingId(null);
                      } catch (err) {
                        handleError(err);
                      }
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl hover:bg-slate-100 dark:hover:bg-white/10 text-sm font-medium text-left cursor-pointer"
                  >
                    <Folder className="w-4 h-4 text-sky-500" />
                    <span className="truncate">{getDisplayName(folder)}</span>
                  </button>
                ))}
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setMovingId(null)}
                  className="px-3.5 py-2 rounded-xl text-xs font-semibold text-slate-500 cursor-pointer"
                >
                  {t('drive.cancel', locale)}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
