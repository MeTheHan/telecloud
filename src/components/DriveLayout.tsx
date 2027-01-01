import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Clock,
  CopyCheck,
  Download,
  Folder,
  HardDrive,
  Image as ImageIcon,
  Laptop,
  Lock,
  Menu,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  Star,
  Trash2,
  WifiOff,
  X,
} from 'lucide-react';
import type { DriveItem, DriveSection } from '../types/drive';
import { useDriveStore } from '../store/useDriveStore';
import { usePwaInstall } from '../hooks/usePwaInstall';
import { fetchDaemonStatus, isTauriDesktop } from '../lib/daemonClient';
import {
  checkForAppUpdate,
  dismissUpdateVersion,
  invokeDesktopUpdate,
  type AppUpdateInfo,
} from '../lib/updateChecker';
import { t } from '../lib/i18n';
import { backdropVariants, modalVariants, sheetVariants, TG_SPRING, TG_SPRING_SOFT } from '../lib/motion';
import { FileBrowser } from './FileBrowser';
import { MediaGalleryView } from './MediaGalleryView';
import { RecentView } from './RecentView';
import { MediaPreviewModal } from './MediaPreviewModal';
import { FileDetailsDrawer } from './FileDetailsDrawer';
import { TransferDrawer } from './TransferDrawer';
import { SettingsModal } from './SettingsModal';
import { VirtualDrivePanel } from './VirtualDrivePanel';
import { WebVirtualDriveBridge } from './WebVirtualDriveBridge';
import { StorageBreakdownWidget } from './StorageBreakdownWidget';
import { CommandPalette } from './CommandPalette';
import { NoteEditorModal, type NoteEditorTarget } from './NoteEditorModal';
import { DuplicatesModal } from './DuplicatesModal';
import { SharePackageModal, type ShareModalState } from './SharePackageModal';

function isLocalHostOrigin(): boolean {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname;
  return host === 'localhost' || host === '127.0.0.1' || host === '::1';
}

export function DriveLayout() {
  const {
    locale,
    mode,
    user,
    index,
    vaultMetaMap,
    activeSection,
    searchQuery,
    isOnline,
    isSyncing,
    toastMessage,
    setSection,
    setSearchQuery,
    setCommandPaletteOpen,
    renameItem,
    moveItem,
    showToast,
    syncNow,
  } = useDriveStore();

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [moreSheetOpen, setMoreSheetOpen] = useState(false);
  const [noteTarget, setNoteTarget] = useState<NoteEditorTarget | null>(null);
  const [duplicatesOpen, setDuplicatesOpen] = useState(false);
  const [shareModalState, setShareModalState] = useState<ShareModalState>(null);
  const [drawerRenaming, setDrawerRenaming] = useState<DriveItem | null>(null);
  const [drawerRenameVal, setDrawerRenameVal] = useState('');
  const [drawerMoving, setDrawerMoving] = useState<DriveItem | null>(null);
  const [hasDesktopDrive, setHasDesktopDrive] = useState(() => isTauriDesktop());
  const [updateInfo, setUpdateInfo] = useState<AppUpdateInfo | null>(null);
  const [installingUpdate, setInstallingUpdate] = useState(false);
  const pwa = usePwaInstall();

  useEffect(() => {
    if (!isOnline) return;
    let cancelled = false;
    void checkForAppUpdate().then((info) => {
      if (!cancelled && info) setUpdateInfo(info);
    });
    return () => {
      cancelled = true;
    };
  }, [isOnline]);

  const localOrTauri = isTauriDesktop() || isLocalHostOrigin();

  const probeLocalDaemon = useCallback(() => {
    if (!isTauriDesktop() && !isLocalHostOrigin()) return;
    void fetchDaemonStatus().then((status) => {
      if (status) setHasDesktopDrive(true);
    });
  }, []);

  useEffect(() => {
    if (hasDesktopDrive || !localOrTauri) return;
    let cancelled = false;
    fetchDaemonStatus().then((status) => {
      if (!cancelled && status) setHasDesktopDrive(true);
    });
    return () => {
      cancelled = true;
    };
  }, [hasDesktopDrive, localOrTauri]);

  const mainNavItems: Array<{ id: DriveSection; label: string; icon: React.ReactNode }> = [
    {
      id: 'files',
      label: t('nav.myFiles', locale),
      icon: <HardDrive className="w-[18px] h-[18px]" />,
    },
    {
      id: 'recent',
      label: t('nav.recent', locale),
      icon: <Clock className="w-[18px] h-[18px]" />,
    },
    {
      id: 'media',
      label: t('nav.media', locale),
      icon: <ImageIcon className="w-[18px] h-[18px]" />,
    },
    {
      id: 'starred',
      label: t('nav.starred', locale),
      icon: <Star className="w-[18px] h-[18px]" />,
    },
  ];

  const systemNavItems: Array<{ id: DriveSection; label: string; icon: React.ReactNode }> = [
    {
      id: 'vault',
      label: t('nav.vault', locale),
      icon: <Lock className="w-[18px] h-[18px]" />,
    },
    {
      id: 'trash',
      label: t('nav.trash', locale),
      icon: <Trash2 className="w-[18px] h-[18px]" />,
    },
    {
      id: 'vdrive',
      label: t('nav.vdrive', locale),
      icon: <Laptop className="w-[18px] h-[18px]" />,
    },
  ];

  const mobilePrimaryTabs: Array<{ id: DriveSection; label: string; icon: React.ReactNode }> = [
    {
      id: 'files',
      label: t('nav.mobileFiles', locale),
      icon: <HardDrive className="w-[18px] h-[18px]" />,
    },
    {
      id: 'media',
      label: t('nav.mobileMedia', locale),
      icon: <ImageIcon className="w-[18px] h-[18px]" />,
    },
    {
      id: 'recent',
      label: t('nav.mobileRecent', locale),
      icon: <Clock className="w-[18px] h-[18px]" />,
    },
    {
      id: 'vault',
      label: t('nav.vault', locale),
      icon: <Lock className="w-[18px] h-[18px]" />,
    },
  ];

  const isMoreSectionActive =
    activeSection === 'starred' || activeSection === 'trash' || activeSection === 'vdrive';

  const renderSidebarButton = (item: { id: DriveSection; label: string; icon: React.ReactNode }) => {
    const active = activeSection === item.id;
    return (
      <motion.button
        key={item.id}
        type="button"
        whileTap={{ scale: 0.97 }}
        onClick={() => setSection(item.id)}
        className={`relative w-full flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-sm font-semibold transition-colors cursor-pointer ${
          active
            ? 'text-sky-600 dark:text-sky-300'
            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100/70 dark:hover:bg-white/5'
        }`}
      >
        {active && (
          <motion.span
            layoutId="sidebar-active-pill"
            transition={TG_SPRING}
            className="absolute inset-0 rounded-2xl bg-sky-500/12 dark:bg-sky-400/15 border border-sky-500/20 -z-10"
          />
        )}
        {item.icon}
        <span className="truncate">{item.label}</span>
      </motion.button>
    );
  };

  return (
    <div className="h-[100dvh] flex flex-col md:flex-row bg-slate-50 dark:bg-[#0b1120] text-slate-900 dark:text-slate-100 overflow-hidden">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:w-64 flex-col border-r border-slate-200/80 dark:border-white/10 bg-white/85 dark:bg-slate-900/60 backdrop-blur-xl p-4">
        <div className="flex items-center gap-3 px-2 mb-5">
          <img
            src="/pwa-192x192.png"
            alt="TeleCloud"
            className="w-10 h-10 rounded-[12px] shadow-md shadow-sky-500/20 ring-1 ring-black/5 dark:ring-white/15"
          />
          <div className="min-w-0">
            <div className="font-bold text-sm leading-tight tracking-tight truncate">
              {t('app.name', locale)}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {mode === 'demo' ? t('drive.demoBadge', locale) : (user?.firstName ?? 'Telegram')}
            </div>
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto space-y-5 pr-0.5">
          <div className="space-y-1">
            <div className="px-3 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
              {t('nav.groupMain', locale)}
            </div>
            {mainNavItems.map(renderSidebarButton)}
          </div>

          <div className="space-y-1">
            <div className="px-3 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
              {t('nav.groupSystem', locale)}
            </div>
            {systemNavItems.map(renderSidebarButton)}
          </div>
        </nav>

        {/* Interactive Storage Breakdown Widget */}
        <div className="mt-3 mb-2">
          <StorageBreakdownWidget onOpenDuplicates={() => setDuplicatesOpen(true)} />
        </div>

        <motion.button
          type="button"
          whileTap={{ scale: 0.97 }}
          onClick={() => setSettingsOpen(true)}
          className="flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-sm font-semibold text-slate-600 dark:text-slate-400 hover:bg-slate-100/80 dark:hover:bg-white/5 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
        >
          <Settings className="w-[18px] h-[18px]" />
          <span>{t('nav.settings', locale)}</span>
        </motion.button>
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Top Bar (with safe-area inset for notched mobile PWAs) */}
        <header className="pt-safe flex items-center gap-2.5 px-3.5 md:px-6 min-h-14 py-2 border-b border-slate-200/80 dark:border-white/10 tg-glass z-20">
          <img
            src="/pwa-192x192.png"
            alt="TeleCloud"
            className="md:hidden w-8 h-8 rounded-[10px] shadow-sm shadow-sky-500/20 shrink-0"
          />

          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('drive.searchPlaceholder', locale)}
              className="w-full pl-9 pr-16 py-2 min-h-[44px] sm:min-h-[36px] rounded-2xl bg-slate-200/60 dark:bg-white/[0.06] border border-transparent focus:border-sky-500/70 focus:bg-white dark:focus:bg-slate-900 text-sm outline-none transition-all"
            />
            {searchQuery ? (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-full hover:bg-slate-300/60 dark:hover:bg-white/10 cursor-pointer"
                aria-label="Clear search"
              >
                <X className="w-3.5 h-3.5 text-slate-400" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setCommandPaletteOpen(true)}
                className="hidden sm:inline-flex items-center gap-0.5 absolute right-2.5 top-1/2 -translate-y-1/2 px-1.5 py-0.5 rounded-md bg-slate-300/60 dark:bg-white/10 text-[10px] font-bold text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                title="Ctrl+K"
              >
                ⌘K
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 ml-auto shrink-0">
            {mode === 'demo' && (
              <span className="hidden sm:inline-flex items-center px-2.5 py-1 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-300 text-xs font-semibold">
                {t('drive.demoBadge', locale)}
              </span>
            )}
            <motion.button
              type="button"
              whileTap={{ scale: 0.9 }}
              onClick={() => void syncNow()}
              disabled={!isOnline || isSyncing}
              className="flex items-center gap-1.5 px-2.5 py-2 min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-[34px] justify-center rounded-xl text-xs font-medium text-slate-500 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-white/10 disabled:opacity-50 transition-colors cursor-pointer"
              title={isSyncing ? t('drive.syncing', locale) : t('drive.synced', locale)}
            >
              <RefreshCw className={`w-4 h-4 ${isSyncing ? 'animate-spin text-sky-400' : ''}`} />
              <span className="hidden sm:inline">
                {isSyncing ? t('drive.syncing', locale) : t('drive.synced', locale)}
              </span>
            </motion.button>
            <motion.button
              type="button"
              whileTap={{ scale: 0.9 }}
              onClick={() => setSettingsOpen(true)}
              className="md:hidden min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-white/10 cursor-pointer"
              aria-label={t('nav.settings', locale)}
            >
              <Settings className="w-5 h-5" />
            </motion.button>
          </div>
        </header>

        {/* In-App New Release Update Notification Banner */}
        <AnimatePresence>
          {updateInfo && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={TG_SPRING_SOFT}
              className="overflow-hidden border-b border-indigo-500/25 bg-gradient-to-r from-indigo-500/15 via-sky-500/12 to-emerald-500/15"
            >
              <div className="px-4 py-2 flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <Download className="w-4 h-4 text-indigo-400 shrink-0" />
                  <span className="font-semibold text-slate-800 dark:text-slate-100 truncate">
                    {t('update.available', locale, { version: updateInfo.version })}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {isTauriDesktop() && updateInfo.isDirectWindowsExe ? (
                    <button
                      type="button"
                      disabled={installingUpdate}
                      onClick={async () => {
                        setInstallingUpdate(true);
                        try {
                          await invokeDesktopUpdate(updateInfo.downloadUrl);
                        } catch (err) {
                          setInstallingUpdate(false);
                          showToast(err instanceof Error ? err.message : String(err));
                          window.open(updateInfo.releaseUrl, '_blank', 'noopener,noreferrer');
                        }
                      }}
                      className="px-3 py-1 rounded-xl bg-gradient-to-r from-sky-500 to-indigo-500 hover:from-sky-400 hover:to-indigo-400 text-white font-semibold transition-all cursor-pointer disabled:opacity-60"
                    >
                      {installingUpdate
                        ? t('update.installing', locale)
                        : t('update.download', locale)}
                    </button>
                  ) : (
                    <a
                      href={isTauriDesktop() ? updateInfo.downloadUrl : updateInfo.releaseUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3 py-1 rounded-xl bg-gradient-to-r from-sky-500 to-indigo-500 hover:from-sky-400 hover:to-indigo-400 text-white font-semibold transition-all"
                    >
                      {t('update.download', locale)}
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      dismissUpdateVersion(updateInfo.version);
                      setUpdateInfo(null);
                    }}
                    className="p-1 rounded-lg hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
                    aria-label="Dismiss update"
                  >
                    <X className="w-3.5 h-3.5 text-slate-500" />
                  </button>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* PWA Install Banner (mobile/desktop when installable) */}
        <AnimatePresence>
          {pwa.showBanner && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={TG_SPRING_SOFT}
              className="overflow-hidden border-b border-sky-500/20 bg-gradient-to-r from-sky-500/12 via-indigo-500/10 to-sky-500/12"
            >
              <div className="px-4 py-2 flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <Download className="w-4 h-4 text-sky-500 shrink-0" />
                  <span className="font-medium text-slate-800 dark:text-slate-100 truncate">
                    {pwa.canInstall ? t('pwa.installTitle', locale) : t('pwa.iosHint', locale)}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {pwa.canInstall && (
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.94 }}
                      onClick={() => void pwa.promptInstall()}
                      className="px-3 py-1 rounded-xl bg-sky-500 hover:bg-sky-400 text-white font-semibold cursor-pointer"
                    >
                      {t('pwa.installButton', locale)}
                    </motion.button>
                  )}
                  <button
                    type="button"
                    onClick={pwa.dismiss}
                    className="p-1 rounded-lg hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
                    aria-label="Dismiss"
                  >
                    <X className="w-3.5 h-3.5 text-slate-500" />
                  </button>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Offline Banner */}
        <AnimatePresence>
          {!isOnline && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              className="overflow-hidden bg-amber-500/15 border-b border-amber-500/30"
            >
              <div className="px-4 py-2 text-xs text-amber-700 dark:text-amber-300 flex items-center gap-2">
                <WifiOff className="w-4 h-4 shrink-0" />
                <span>{t('drive.offlineBanner', locale)}</span>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Active Module Workspace */}
        <main className="flex-1 overflow-hidden">
          {activeSection === 'vdrive' ? (
            hasDesktopDrive ? (
              <VirtualDrivePanel />
            ) : (
              <WebVirtualDriveBridge
                isLocalOrigin={localOrTauri}
                onRetryLocal={localOrTauri ? probeLocalDaemon : undefined}
              />
            )
          ) : activeSection === 'media' ? (
            <MediaGalleryView />
          ) : activeSection === 'recent' ? (
            <RecentView />
          ) : (
            <FileBrowser
              externalOverlayOpen={Boolean(noteTarget) || duplicatesOpen || Boolean(shareModalState)}
              onNewNote={() =>
                setNoteTarget({
                  initialName: 'not.md',
                  initialContent: '',
                })
              }
              onShareEncrypted={(item) =>
                setShareModalState({
                  mode: 'export',
                  itemId: item.id,
                  itemName: vaultMetaMap[item.id]?.name ?? item.name,
                })
              }
            />
          )}
        </main>

        {/* Telegram-Style Floating Pill Mobile Bottom Navigation (5 targets) */}
        <nav className="md:hidden fixed bottom-0 inset-x-0 z-20 px-3 pb-safe pointer-events-none">
          <div className="mb-2 mx-auto max-w-md rounded-[22px] tg-glass border border-slate-200/80 dark:border-white/12 shadow-xl shadow-black/15 dark:shadow-black/40 p-1.5 flex items-center justify-around pointer-events-auto">
            {mobilePrimaryTabs.map((item) => {
              const active = activeSection === item.id;
              return (
                <motion.button
                  key={item.id}
                  type="button"
                  whileTap={{ scale: 0.92 }}
                  onClick={() => setSection(item.id)}
                  className={`relative flex-1 flex flex-col items-center justify-center py-1.5 min-h-[46px] rounded-2xl text-[10.5px] font-semibold transition-colors cursor-pointer ${
                    active ? 'text-sky-600 dark:text-sky-300' : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="mobile-tab-pill"
                      transition={TG_SPRING}
                      className="absolute inset-0 rounded-2xl bg-sky-500/15 dark:bg-sky-400/18 -z-10"
                    />
                  )}
                  {item.icon}
                  <span className="mt-0.5 truncate max-w-[60px]">{item.label}</span>
                </motion.button>
              );
            })}

            <motion.button
              type="button"
              whileTap={{ scale: 0.92 }}
              onClick={() => setMoreSheetOpen(true)}
              className={`relative flex-1 flex flex-col items-center justify-center py-1.5 min-h-[46px] rounded-2xl text-[10.5px] font-semibold transition-colors cursor-pointer ${
                isMoreSectionActive
                  ? 'text-sky-600 dark:text-sky-300'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {isMoreSectionActive && (
                <motion.span
                  layoutId="mobile-tab-pill"
                  transition={TG_SPRING}
                  className="absolute inset-0 rounded-2xl bg-sky-500/15 dark:bg-sky-400/18 -z-10"
                />
              )}
              <Menu className="w-[18px] h-[18px]" />
              <span className="mt-0.5 truncate max-w-[60px]">{t('nav.mobileMore', locale)}</span>
            </motion.button>
          </div>
        </nav>
      </div>

      {/* Mobile "More" Bottom Sheet */}
      <AnimatePresence>
        {moreSheetOpen && (
          <motion.div
            variants={backdropVariants}
            initial="hidden"
            animate="visible"
            exit="exit"
            onClick={() => setMoreSheetOpen(false)}
            className="md:hidden fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-end"
          >
            <motion.div
              variants={sheetVariants}
              initial="hidden"
              animate="visible"
              exit="exit"
              onClick={(e) => e.stopPropagation()}
              className="w-full rounded-t-[28px] bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-white/10 p-4 pb-safe space-y-3 shadow-2xl"
            >
              <div className="flex justify-center">
                <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700" />
              </div>

              <div className="space-y-1">
                {[
                  {
                    id: 'starred' as const,
                    label: t('nav.starred', locale),
                    icon: <Star className="w-5 h-5 text-amber-400" />,
                  },
                  {
                    id: 'trash' as const,
                    label: t('nav.trash', locale),
                    icon: <Trash2 className="w-5 h-5 text-rose-400" />,
                  },
                  {
                    id: 'vdrive' as const,
                    label: t('nav.vdrive', locale),
                    icon: <Laptop className="w-5 h-5 text-sky-400" />,
                  },
                ].map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => {
                      setMoreSheetOpen(false);
                      setSection(entry.id);
                    }}
                    className="w-full flex items-center gap-3 px-4 py-3 min-h-[48px] rounded-2xl text-sm font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer"
                  >
                    {entry.icon}
                    <span>{entry.label}</span>
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    setMoreSheetOpen(false);
                    setDuplicatesOpen(true);
                  }}
                  className="w-full flex items-center gap-3 px-4 py-3 min-h-[48px] rounded-2xl text-sm font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer"
                >
                  <CopyCheck className="w-5 h-5 text-sky-400" />
                  <span>{t('dup.title', locale)}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMoreSheetOpen(false);
                    setShareModalState({ mode: 'import' });
                  }}
                  className="w-full flex items-center gap-3 px-4 py-3 min-h-[48px] rounded-2xl text-sm font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer"
                >
                  <ShieldCheck className="w-5 h-5 text-emerald-400" />
                  <span>{t('palette.openSharePkg', locale)}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMoreSheetOpen(false);
                    setSettingsOpen(true);
                  }}
                  className="w-full flex items-center gap-3 px-4 py-3 min-h-[48px] rounded-2xl text-sm font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer"
                >
                  <Settings className="w-5 h-5 text-slate-400" />
                  <span>{t('nav.settings', locale)}</span>
                </button>
              </div>

              <StorageBreakdownWidget
                onOpenDuplicates={() => {
                  setMoreSheetOpen(false);
                  setDuplicatesOpen(true);
                }}
              />
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Spring Floating Toast */}
      <AnimatePresence>
        {toastMessage && (
          <motion.div
            initial={{ opacity: 0, y: -24, scale: 0.92 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -16, scale: 0.94 }}
            transition={TG_SPRING}
            className="fixed top-4 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-2xl bg-slate-900/95 dark:bg-white/95 text-white dark:text-slate-900 text-xs font-semibold shadow-2xl border border-white/10 dark:border-black/10 backdrop-blur-xl max-w-[90vw] text-center"
          >
            {toastMessage}
          </motion.div>
        )}
      </AnimatePresence>

      <MediaPreviewModal onEditNote={(target) => setNoteTarget(target)} />
      <FileDetailsDrawer
        onRename={(item) => {
          setDrawerRenaming(item);
          setDrawerRenameVal(vaultMetaMap[item.id]?.name ?? item.name);
        }}
        onMove={(item) => setDrawerMoving(item)}
      />
      <TransferDrawer />
      <SettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />
      <CommandPalette
        onOpenSettings={() => setSettingsOpen(true)}
        onNewNote={() => setNoteTarget({ initialName: 'not.md', initialContent: '' })}
        onOpenDuplicates={() => setDuplicatesOpen(true)}
        onOpenShareImport={() => setShareModalState({ mode: 'import' })}
      />
      <NoteEditorModal target={noteTarget} onClose={() => setNoteTarget(null)} />
      <DuplicatesModal open={duplicatesOpen} onClose={() => setDuplicatesOpen(false)} />
      <SharePackageModal state={shareModalState} onClose={() => setShareModalState(null)} />

      {/* Shared Rename modal for FileDetailsDrawer */}
      <AnimatePresence>
        {drawerRenaming && (
          <motion.div
            variants={backdropVariants}
            initial="hidden"
            animate="visible"
            exit="exit"
            onClick={() => setDrawerRenaming(null)}
            className="fixed inset-0 z-50 bg-black/55 backdrop-blur-md flex items-center justify-center p-4"
          >
            <motion.form
              variants={modalVariants}
              initial="hidden"
              animate="visible"
              exit="exit"
              onClick={(e) => e.stopPropagation()}
              onSubmit={async (e) => {
                e.preventDefault();
                if (!drawerRenameVal.trim()) return;
                try {
                  await renameItem(drawerRenaming.id, drawerRenameVal);
                  setDrawerRenaming(null);
                } catch (err) {
                  showToast(err instanceof Error ? err.message : String(err));
                }
              }}
              className="w-full max-w-sm rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-white/10 p-5 space-y-4 shadow-2xl"
            >
              <h3 className="font-bold text-base">{t('action.rename', locale)}</h3>
              <input
                autoFocus
                type="text"
                value={drawerRenameVal}
                onChange={(e) => setDrawerRenameVal(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-white/10 text-sm outline-none focus:border-sky-500"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setDrawerRenaming(null)}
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
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Shared Move modal for FileDetailsDrawer */}
      <AnimatePresence>
        {drawerMoving && (
          <motion.div
            variants={backdropVariants}
            initial="hidden"
            animate="visible"
            exit="exit"
            onClick={() => setDrawerMoving(null)}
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
                {t('action.move', locale)}: {vaultMetaMap[drawerMoving.id]?.name ?? drawerMoving.name}
              </h3>
              <div className="space-y-1 max-h-60 overflow-y-auto">
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await moveItem(drawerMoving.id, 'root');
                      setDrawerMoving(null);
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
                  .filter(
                    (f) =>
                      f.type === 'folder' &&
                      f.trashedAt === null &&
                      f.isVault === drawerMoving.isVault &&
                      f.id !== drawerMoving.id,
                  )
                  .map((folder) => (
                    <button
                      key={folder.id}
                      type="button"
                      onClick={async () => {
                        try {
                          await moveItem(drawerMoving.id, folder.id);
                          setDrawerMoving(null);
                        } catch (err) {
                          showToast(err instanceof Error ? err.message : String(err));
                        }
                      }}
                      className="w-full flex items-center gap-2 px-3 py-2.5 min-h-[44px] rounded-xl hover:bg-slate-100 dark:hover:bg-white/10 text-sm cursor-pointer"
                    >
                      <Folder className="w-4 h-4 text-sky-500" />
                      <span className="truncate">{vaultMetaMap[folder.id]?.name ?? folder.name}</span>
                    </button>
                  ))}
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setDrawerMoving(null)}
                  className="px-3.5 py-2 rounded-xl text-sm text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer"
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
