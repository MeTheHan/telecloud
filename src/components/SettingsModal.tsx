import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { CheckCircle2, Eye, EyeOff, LogOut, Moon, RefreshCw, Sun, X } from 'lucide-react';
import {
  getConfiguredApiCredentials,
  getCustomApiCredentialsOnly,
  saveCustomApiCredentials,
  useDriveStore,
} from '../store/useDriveStore';
import { t } from '../lib/i18n';
import { backdropVariants, sheetVariants, TG_SPRING } from '../lib/motion';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
}

export function SettingsModal({ open, onClose }: SettingsModalProps) {
  const {
    locale,
    theme,
    isSyncing,
    setLocale,
    setTheme,
    rebuildIndexFromChannel,
    logout,
    showToast,
  } = useDriveStore();

  const customOnly = getCustomApiCredentialsOnly();
  const hasBuiltIn = Boolean(getConfiguredApiCredentials()) && !customOnly;
  const [apiId, setApiId] = useState(customOnly ? String(customOnly.apiId) : '');
  const [apiHash, setApiHash] = useState(customOnly ? customOnly.apiHash : '');
  const [showHash, setShowHash] = useState(false);

  const handleRebuild = async () => {
    try {
      await rebuildIndexFromChannel();
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err));
    }
  };

  const handleSaveCreds = () => {
    const parsedId = Number(apiId);
    if (parsedId > 0 && apiHash.trim()) {
      saveCustomApiCredentials(parsedId, apiHash.trim());
    }
    onClose();
  };

  const handleResetCreds = () => {
    saveCustomApiCredentials(0, '');
    setApiId('');
    setApiHash('');
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          variants={backdropVariants}
          initial="hidden"
          animate="visible"
          exit="exit"
          onClick={onClose}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-md sm:p-4"
        >
          <motion.div
            variants={sheetVariants}
            initial="hidden"
            animate="visible"
            exit="exit"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-t-[28px] sm:rounded-[28px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-white/10 shadow-2xl overflow-hidden pb-safe"
          >
            {/* Mobile grab handle */}
            <div className="sm:hidden flex justify-center pt-2.5">
              <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700" />
            </div>

            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200/80 dark:border-white/10">
              <h2 className="font-bold text-base text-slate-900 dark:text-white">
                {t('settings.title', locale)}
              </h2>
              <motion.button
                type="button"
                whileTap={{ scale: 0.88 }}
                onClick={onClose}
                className="p-2 min-w-[44px] min-h-[44px] sm:min-w-[38px] sm:min-h-[38px] flex items-center justify-center rounded-xl hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer"
                aria-label="Close"
              >
                <X className="w-5 h-5" />
              </motion.button>
            </div>

            <div className="p-5 space-y-5 max-h-[78dvh] overflow-y-auto text-sm">
              {/* Language */}
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
                  {t('settings.language', locale)}
                </label>
                <div className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl bg-slate-100 dark:bg-slate-950/80 border border-slate-200/80 dark:border-white/10">
                  {(['tr', 'en', 'ja'] as const).map((lang) => {
                    const active = locale === lang;
                    const label = lang === 'tr' ? 'Türkçe' : lang === 'ja' ? '日本語' : 'English';
                    return (
                      <button
                        key={lang}
                        type="button"
                        onClick={() => setLocale(lang)}
                        className={`relative z-10 py-2 rounded-xl font-semibold text-sm transition cursor-pointer ${
                          active ? 'text-sky-600 dark:text-sky-400' : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {active && (
                          <motion.span
                            layoutId="settings-lang-pill"
                            transition={TG_SPRING}
                            className="absolute inset-0 -z-10 rounded-xl bg-white dark:bg-slate-800 shadow-sm"
                          />
                        )}
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Theme */}
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
                  {t('settings.theme', locale)}
                </label>
                <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-slate-100 dark:bg-slate-950/80 border border-slate-200/80 dark:border-white/10">
                  {(['light', 'dark'] as const).map((mode) => {
                    const active = theme === mode;
                    return (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setTheme(mode)}
                        className={`relative z-10 flex items-center justify-center gap-2 py-2 rounded-xl font-semibold text-sm transition cursor-pointer ${
                          active ? 'text-sky-600 dark:text-sky-400' : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {active && (
                          <motion.span
                            layoutId="settings-theme-pill"
                            transition={TG_SPRING}
                            className="absolute inset-0 -z-10 rounded-xl bg-white dark:bg-slate-800 shadow-sm"
                          />
                        )}
                        {mode === 'light' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
                        {t(mode === 'light' ? 'settings.themeLight' : 'settings.themeDark', locale)}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Recovery */}
              <div className="rounded-2xl bg-slate-100/90 dark:bg-white/5 border border-slate-200/60 dark:border-white/5 p-4 space-y-2.5">
                <div className="font-semibold text-xs text-slate-900 dark:text-white">
                  {t('settings.recoveryTitle', locale)}
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  {t('settings.recoveryDesc', locale)}
                </p>
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.96 }}
                  disabled={isSyncing}
                  onClick={handleRebuild}
                  className="flex items-center gap-2 px-3.5 py-2.5 min-h-[40px] rounded-xl bg-slate-900 dark:bg-slate-700 text-white text-xs font-semibold hover:opacity-90 disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                  {t('settings.rebuildButton', locale)}
                </motion.button>
              </div>

              {/* Advanced API Override (never exposes built-in env credentials) */}
              <div className="space-y-2.5 pt-2 border-t border-slate-200/80 dark:border-white/10">
                <div className="font-semibold text-xs text-slate-700 dark:text-slate-300">
                  {t('settings.advancedTitle', locale)}
                </div>

                {hasBuiltIn && (
                  <div className="flex items-center gap-2 rounded-xl bg-emerald-500/12 border border-emerald-500/25 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>{t('settings.builtInActive', locale)}</span>
                  </div>
                )}

                {customOnly && (
                  <div className="flex items-center justify-between gap-2 rounded-xl bg-sky-500/12 border border-sky-500/25 px-3 py-2 text-xs text-sky-700 dark:text-sky-300">
                    <span>{t('settings.customActive', locale)}</span>
                    <button
                      type="button"
                      onClick={handleResetCreds}
                      className="font-semibold underline hover:opacity-80 cursor-pointer"
                    >
                      {t('settings.resetCustomCreds', locale)}
                    </button>
                  </div>
                )}

                <p className="text-xs text-slate-500">{t('settings.advancedDesc', locale)}</p>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={apiId}
                    onChange={(e) => setApiId(e.target.value)}
                    placeholder={t('settings.advancedApiId', locale)}
                    className="rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-white/10 px-3 py-2 text-xs"
                  />
                  <div className="relative">
                    <input
                      type={showHash ? 'text' : 'password'}
                      value={apiHash}
                      onChange={(e) => setApiHash(e.target.value)}
                      placeholder={t('settings.advancedApiHash', locale)}
                      className="w-full rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-white/10 pl-3 pr-8 py-2 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => setShowHash((s) => !s)}
                      aria-label={showHash ? 'Hide API Hash' : 'Show API Hash'}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                    >
                      {showHash ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.96 }}
                  onClick={handleSaveCreds}
                  className="px-4 py-2 min-h-[38px] rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold cursor-pointer"
                >
                  {t('drive.save', locale)}
                </motion.button>
              </div>

              {/* Sign Out */}
              <motion.button
                type="button"
                whileTap={{ scale: 0.97 }}
                onClick={async () => {
                  onClose();
                  await logout();
                }}
                className="w-full flex items-center justify-center gap-2 py-3 min-h-[46px] rounded-2xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-500 font-semibold text-sm transition cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                {t('settings.logout', locale)}
              </motion.button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
