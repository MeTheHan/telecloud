import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Download,
  HardDrive,
  Infinity as InfinityIcon,
  Laptop,
  Lock,
  RefreshCw,
  Search,
  Settings,
  Star,
  Trash2,
  WifiOff,
  X,
} from 'lucide-react';
import type { DriveSection } from '../types/drive';
import { useDriveStore } from '../store/useDriveStore';
import { usePwaInstall } from '../hooks/usePwaInstall';
import { fetchDaemonStatus, isTauriDesktop } from '../lib/daemonClient';
import { t } from '../lib/i18n';
import { TG_SPRING, TG_SPRING_SOFT } from '../lib/motion';
import { FileBrowser } from './FileBrowser';
import { MediaPreviewModal } from './MediaPreviewModal';
import { TransferDrawer } from './TransferDrawer';
import { SettingsModal } from './SettingsModal';
import { VirtualDrivePanel } from './VirtualDrivePanel';

export function DriveLayout() {
  const {
    locale,
    mode,
    user,
    index,
    activeSection,
    searchQuery,
    isOnline,
    isSyncing,
    toastMessage,
    setSection,
    setSearchQuery,
    syncNow,
  } = useDriveStore();

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [hasDesktopDrive, setHasDesktopDrive] = useState(() => isTauriDesktop());
  const pwa = usePwaInstall();

  useEffect(() => {
    if (hasDesktopDrive) return;
    let cancelled = false;
    fetchDaemonStatus().then((status) => {
      if (!cancelled && status) setHasDesktopDrive(true);
    });
    return () => {
      cancelled = true;
    };
  }, [hasDesktopDrive]);

  const activeItemCount = index.items.filter((i) => i.trashedAt === null).length;

  const navItems: Array<{ id: DriveSection; label: string; icon: React.ReactNode }> = [
    { id: 'files', label: t('nav.myFiles', locale), icon: <HardDrive className="w-[18px] h-[18px]" /> },
    { id: 'starred', label: t('nav.starred', locale), icon: <Star className="w-[18px] h-[18px]" /> },
    { id: 'vault', label: t('nav.vault', locale), icon: <Lock className="w-[18px] h-[18px]" /> },
    { id: 'trash', label: t('nav.trash', locale), icon: <Trash2 className="w-[18px] h-[18px]" /> },
    ...(hasDesktopDrive
      ? [{ id: 'vdrive' as const, label: t('nav.vdrive', locale), icon: <Laptop className="w-[18px] h-[18px]" /> }]
      : []),
  ];

  return (
    <div className="h-[100dvh] flex flex-col md:flex-row bg-slate-50 dark:bg-[#0b1120] text-slate-900 dark:text-slate-100 overflow-hidden">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:w-64 flex-col border-r border-slate-200/80 dark:border-white/10 bg-white/85 dark:bg-slate-900/60 backdrop-blur-xl p-4">
        <div className="flex items-center gap-3 px-2 mb-6">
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
              {mode === 'demo' ? t('drive.demoBadge', locale) : user?.firstName ?? 'Telegram'}
            </div>
          </div>
        </div>

        <nav className="space-y-1 flex-1">
          {navItems.map((item) => {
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
                    layoutId="desktop-nav-pill"
                    transition={TG_SPRING}
                    className="absolute inset-0 rounded-2xl bg-sky-500/12 dark:bg-sky-400/15 border border-sky-500/20 -z-10"
                  />
                )}
                {item.icon}
                <span>{item.label}</span>
              </motion.button>
            );
          })}
        </nav>

        {/* Unlimited Storage Pill */}
        <div className="mb-3 rounded-2xl bg-gradient-to-br from-sky-500/10 to-indigo-500/10 border border-sky-500/15 p-3.5">
          <div className="flex items-center justify-between text-xs font-semibold text-sky-700 dark:text-sky-300">
            <span className="flex items-center gap-1.5">
              <InfinityIcon className="w-4 h-4" />
              {t('drive.storageUnlimited', locale)}
            </span>
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            {t('drive.itemsCount', locale, { count: activeItemCount })}
          </div>
        </div>

        <motion.button
          type="button"
          whileTap={{ scale: 0.97 }}
          onClick={() => setSettingsOpen(true)}
          className="flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-sm font-semibold text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/5 transition cursor-pointer"
        >
          <Settings className="w-[18px] h-[18px]" />
          <span>{t('nav.settings', locale)}</span>
        </motion.button>
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0">
        {/* Top Glass Header */}
        <header className="pt-safe flex items-center gap-2.5 sm:gap-3 px-3.5 sm:px-6 py-3 border-b border-slate-200/80 dark:border-white/10 tg-glass z-20">
          <div className="flex md:hidden items-center shrink-0">
            <img
              src="/pwa-192x192.png"
              alt="TeleCloud"
              className="w-9 h-9 rounded-xl shadow shadow-sky-500/20"
            />
          </div>

          <div className="relative flex-1 max-w-xl">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('drive.searchPlaceholder', locale)}
              className="w-full rounded-2xl bg-slate-200/60 dark:bg-white/8 border border-transparent focus:border-sky-500/50 focus:bg-white dark:focus:bg-slate-900 pl-10 pr-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500/20 transition"
            />
          </div>

          <motion.button
            type="button"
            whileTap={{ scale: 0.92 }}
            onClick={() => void syncNow()}
            className="flex items-center gap-1.5 px-2.5 py-2 rounded-xl text-xs font-medium text-slate-500 dark:text-slate-400 hover:bg-slate-200/60 dark:hover:bg-white/8 transition cursor-pointer"
            title={isSyncing ? t('drive.syncing', locale) : t('drive.synced', locale)}
          >
            <RefreshCw className={`w-4 h-4 ${isSyncing ? 'animate-spin text-sky-500' : ''}`} />
            <span className="hidden sm:inline">
              {isSyncing ? t('drive.syncing', locale) : t('drive.synced', locale)}
            </span>
          </motion.button>

          <motion.button
            type="button"
            whileTap={{ scale: 0.9 }}
            onClick={() => setSettingsOpen(true)}
            className="md:hidden p-2 rounded-xl text-slate-500 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-white/10 cursor-pointer"
            aria-label={t('nav.settings', locale)}
          >
            <Settings className="w-5 h-5" />
          </motion.button>
        </header>

        {/* PWA Install Banner */}
        <AnimatePresence>
          {pwa.showBanner && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={TG_SPRING_SOFT}
              className="overflow-hidden border-b border-sky-500/20 bg-sky-500/10"
            >
              <div className="flex items-center justify-between gap-3 px-4 py-2 text-xs text-sky-800 dark:text-sky-200">
                <div className="flex items-center gap-2 min-w-0">
                  <Download className="w-4 h-4 shrink-0 text-sky-500" />
                  <span className="truncate font-medium">
                    {pwa.canInstall ? t('pwa.installTitle', locale) : t('pwa.iosHint', locale)}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {pwa.canInstall && (
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.94 }}
                      onClick={() => void pwa.promptInstall()}
                      className="px-3 py-1 rounded-xl bg-sky-600 text-white font-semibold cursor-pointer"
                    >
                      {t('pwa.installButton', locale)}
                    </motion.button>
                  )}
                  <button
                    type="button"
                    onClick={pwa.dismiss}
                    className="p-1 rounded-lg hover:bg-sky-500/20 cursor-pointer"
                    aria-label="Dismiss install banner"
                  >
                    <X className="w-3.5 h-3.5" />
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
              className="overflow-hidden bg-amber-500/15 text-amber-700 dark:text-amber-300 border-b border-amber-500/20"
            >
              <div className="flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold">
                <WifiOff className="w-3.5 h-3.5 shrink-0" />
                <span>{t('drive.offlineBanner', locale)}</span>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Animated Spring Toast */}
        <AnimatePresence>
          {toastMessage && (
            <motion.div
              initial={{ opacity: 0, y: -24, scale: 0.92 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -20, scale: 0.92 }}
              transition={TG_SPRING}
              className="fixed top-4 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-2xl bg-slate-900/95 dark:bg-white/95 text-white dark:text-slate-900 text-xs font-semibold shadow-2xl backdrop-blur max-w-[90vw] text-center"
            >
              {toastMessage}
            </motion.div>
          )}
        </AnimatePresence>

        {activeSection === 'vdrive' ? <VirtualDrivePanel /> : <FileBrowser />}
      </div>

      {/* Mobile Floating Glassmorphic Bottom Dock (Telegram iOS style) */}
      <div className="md:hidden fixed bottom-0 inset-x-0 z-30 px-3 pb-3 mb-safe pointer-events-none">
        <nav className="pointer-events-auto mx-auto max-w-md flex items-center justify-around tg-glass border border-slate-200/80 dark:border-white/12 rounded-[24px] shadow-2xl shadow-black/20 p-1.5">
          {navItems.map((item) => {
            const active = activeSection === item.id;
            return (
              <motion.button
                key={item.id}
                type="button"
                whileTap={{ scale: 0.9 }}
                onClick={() => setSection(item.id)}
                className={`relative flex-1 flex flex-col items-center gap-0.5 py-2 rounded-[18px] text-[10px] font-semibold transition-colors cursor-pointer ${
                  active ? 'text-sky-600 dark:text-sky-300' : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="mobile-nav-pill"
                    transition={TG_SPRING}
                    className="absolute inset-0 rounded-[18px] bg-sky-500/15 dark:bg-sky-400/18 -z-10"
                  />
                )}
                {item.icon}
                <span className="truncate max-w-[70px]">{item.label}</span>
              </motion.button>
            );
          })}
        </nav>
      </div>

      <TransferDrawer />
      <MediaPreviewModal />
      <SettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </div>
  );
}
