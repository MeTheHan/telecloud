import { useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  FolderSync,
  HardDrive,
  Info,
  Link2,
  Lock,
  LogOut,
  Plus,
  RefreshCw,
  Smartphone,
  Trash2,
  Unlink,
} from 'lucide-react';
import {
  clearDaemonCache,
  fetchDaemonStatus,
  isTauriDesktop,
  logoutDaemonTelegram,
  manageWatchFolder,
  mountVirtualDrive,
  setDaemonCacheLimit,
  startDaemonPhoneAuth,
  submitDaemonPassword,
  submitDaemonPhoneCode,
  triggerDaemonSync,
  unmountVirtualDrive,
  updateDaemonPrefs,
  type DesktopDaemonStatus,
} from '../lib/daemonClient';
import { t } from '../lib/i18n';
import { COUNTRY_CODES, normalizePhoneNumber } from '../lib/phone';
import { TG_SPRING, TG_SPRING_SOFT } from '../lib/motion';
import { useDriveStore } from '../store/useDriveStore';

const CACHE_PRESETS = [
  { label: '512 MB', bytes: 512 * 1024 * 1024 },
  { label: '1 GB', bytes: 1024 * 1024 * 1024 },
  { label: '2 GB', bytes: 2 * 1024 * 1024 * 1024 },
  { label: '5 GB', bytes: 5 * 1024 * 1024 * 1024 },
];

function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  if (mb < 1024) return `${mb.toFixed(mb < 10 ? 1 : 0)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}

export function VirtualDrivePanel() {
  const { locale, usingDaemonBridge, logout, showToast } = useDriveStore();
  const [status, setStatus] = useState<DesktopDaemonStatus | null>(null);
  const [selectedLetter, setSelectedLetter] = useState('T');
  const [busy, setBusy] = useState(false);
  const [authStep, setAuthStep] = useState<'idle' | 'code' | 'password'>('idle');
  const [dialCode, setDialCode] = useState('+90');
  const [phoneInput, setPhoneInput] = useState('');
  const [codeInput, setCodeInput] = useState('');
  const [pwdInput, setPwdInput] = useState('');
  const [watchPathInput, setWatchPathInput] = useState('');
  const [watchRemoteInput, setWatchRemoteInput] = useState('');

  const refresh = useCallback(async () => {
    const next = await fetchDaemonStatus();
    setStatus(next);
    if (next?.mount.driveLetter) {
      setSelectedLetter(next.mount.driveLetter);
    } else if (next?.mount.availableDriveLetters?.length) {
      setSelectedLetter((prev) =>
        next.mount.availableDriveLetters.includes(prev)
          ? prev
          : next.mount.availableDriveLetters[0],
      );
    }
  }, []);

  const isDesktopApp = isTauriDesktop();

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Inside TeleCloud Desktop (.exe), auto-poll until the embedded sidecar finishes booting
  useEffect(() => {
    if (!isDesktopApp || status) return;
    const timer = setInterval(() => {
      void refresh();
    }, 500);
    return () => clearInterval(timer);
  }, [isDesktopApp, status, refresh]);

  if (!status) {
    return (
      <div className="flex-1 flex items-center justify-center p-6">
        <div className="max-w-md rounded-[28px] bg-white dark:bg-slate-900/85 border border-slate-200 dark:border-white/10 p-6 text-center space-y-3 shadow-xl">
          <HardDrive
            className={`w-10 h-10 mx-auto text-sky-500 ${isDesktopApp ? 'animate-pulse' : ''}`}
          />
          <h2 className="text-lg font-bold">
            {isDesktopApp ? t('vdrive.startingTitle', locale) : t('vdrive.title', locale)}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            {isDesktopApp ? t('vdrive.startingDesc', locale) : t('vdrive.offlineDaemonHint', locale)}
          </p>
          {!isDesktopApp && (
            <code className="block rounded-xl bg-slate-100 dark:bg-slate-950 px-3 py-2 text-xs font-mono text-sky-600 dark:text-sky-400">
              npm run drive:daemon
            </code>
          )}
          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            onClick={() => void refresh()}
            className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[42px] rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isDesktopApp ? 'animate-spin' : ''}`} />
            {t('vdrive.retry', locale)}
          </motion.button>
        </div>
      </div>
    );
  }

  const { mount, cache } = status;
  const cachePct = cache.maxBytes > 0 ? Math.min(100, Math.round((cache.usedBytes / cache.maxBytes) * 100)) : 0;
  const show50MbWarning =
    mount.platform === 'win32' &&
    mount.fileSizeLimitBytes !== null &&
    mount.fileSizeLimitBytes < 4_000_000_000;

  const handleMountToggle = async () => {
    setBusy(true);
    try {
      const nextMount = mount.mounted
        ? await unmountVirtualDrive()
        : await mountVirtualDrive(selectedLetter);
      setStatus((prev) => (prev ? { ...prev, mount: nextMount } : prev));
      showToast(
        nextMount.mounted
          ? t('vdrive.mountedToast', locale, { letter: nextMount.driveLetter ?? selectedLetter })
          : t('vdrive.unmountedToast', locale),
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleTogglePref = async (patch: {
    autostart?: boolean;
    autoMount?: boolean;
    preferredDriveLetter?: string;
  }) => {
    setBusy(true);
    try {
      const updated = await updateDaemonPrefs({
        ...patch,
        preferredDriveLetter: patch.preferredDriveLetter ?? selectedLetter,
      });
      setStatus((prev) =>
        prev
          ? {
              ...prev,
              autostart: updated.autostart,
              autoMount: updated.autoMount,
              preferredDriveLetter: updated.preferredDriveLetter,
            }
          : prev,
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleLimitChange = async (bytes: number) => {
    setBusy(true);
    try {
      const nextCache = await setDaemonCacheLimit(bytes);
      setStatus((prev) => (prev ? { ...prev, cache: nextCache } : prev));
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleClearCache = async () => {
    setBusy(true);
    try {
      const res = await clearDaemonCache();
      setStatus((prev) => (prev ? { ...prev, cache: res.cache } : prev));
      showToast(t('vdrive.cacheClearedToast', locale, { count: res.cleared }));
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleCopyCommand = async () => {
    try {
      await navigator.clipboard.writeText(mount.raiseLimitCommand);
      showToast(t('vdrive.copiedToast', locale));
    } catch {
      // ignore clipboard restrictions in headless tests
    }
  };

  const handleDaemonAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (authStep === 'idle') {
        await startDaemonPhoneAuth(normalizePhoneNumber(phoneInput, dialCode));
        setAuthStep('code');
      } else if (authStep === 'code') {
        const res = await submitDaemonPhoneCode(codeInput.trim());
        if (res.step === 'password_required') {
          setAuthStep('password');
        } else {
          setAuthStep('idle');
          setCodeInput('');
          await refresh();
          showToast(t('vdrive.connectedToast', locale));
        }
      } else {
        await submitDaemonPassword(pwdInput);
        setAuthStep('idle');
        setPwdInput('');
        await refresh();
        showToast(t('vdrive.connectedToast', locale));
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleDaemonLogout = async () => {
    setBusy(true);
    try {
      if (usingDaemonBridge) {
        await logout();
        return;
      }
      await logoutDaemonTelegram();
      await refresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleAddWatchFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!watchPathInput.trim()) return;
    setBusy(true);
    try {
      const res = await manageWatchFolder({
        action: 'add',
        localPath: watchPathInput.trim(),
        remoteFolderName: watchRemoteInput.trim() || undefined,
      });
      setStatus((prev) => (prev ? { ...prev, watchFolders: res.watchFolders } : prev));
      setWatchPathInput('');
      setWatchRemoteInput('');
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleToggleWatchFolder = async (id: string, enabled: boolean) => {
    setBusy(true);
    try {
      const res = await manageWatchFolder({ action: 'toggle', id, enabled });
      setStatus((prev) => (prev ? { ...prev, watchFolders: res.watchFolders } : prev));
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveWatchFolder = async (id: string) => {
    setBusy(true);
    try {
      const res = await manageWatchFolder({ action: 'remove', id });
      setStatus((prev) => (prev ? { ...prev, watchFolders: res.watchFolders } : prev));
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-6 pb-28 md:pb-8">
      <motion.div
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={TG_SPRING_SOFT}
        className="max-w-2xl mx-auto space-y-5"
      >
        {/* Hero Mount Card */}
        <div className="rounded-[28px] bg-white dark:bg-slate-900/85 border border-slate-200/80 dark:border-white/10 p-6 shadow-xl">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div
                className={`w-14 h-14 rounded-2xl flex items-center justify-center shadow-lg ${
                  mount.mounted
                    ? 'bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-emerald-500/25'
                    : 'bg-gradient-to-br from-sky-500 to-indigo-600 text-white shadow-sky-500/25'
                }`}
              >
                <HardDrive className="w-7 h-7" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                  {t('vdrive.title', locale)}
                </h2>
                <div className="mt-0.5 flex items-center gap-1.5 text-xs">
                  {mount.mounted ? (
                    <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-semibold">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {t('vdrive.statusMounted', locale, { letter: mount.driveLetter ?? selectedLetter })}
                    </span>
                  ) : (
                    <span className="text-slate-500 dark:text-slate-400">
                      {t('vdrive.statusDisconnected', locale)}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {!mount.mounted && mount.availableDriveLetters.length > 0 && (
                <select
                  aria-label="Drive letter"
                  value={selectedLetter}
                  onChange={(e) => setSelectedLetter(e.target.value)}
                  className="rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-white/10 px-3 py-2 text-sm font-bold"
                >
                  {mount.availableDriveLetters.map((letter) => (
                    <option key={letter} value={letter}>
                      {letter}:
                    </option>
                  ))}
                </select>
              )}

              <motion.button
                type="button"
                disabled={busy}
                whileTap={{ scale: 0.96 }}
                onClick={handleMountToggle}
                className={`flex items-center gap-2 px-4 py-2.5 rounded-2xl text-sm font-semibold text-white shadow-lg transition cursor-pointer disabled:opacity-50 ${
                  mount.mounted
                    ? 'bg-rose-600 hover:bg-rose-500 shadow-rose-500/20'
                    : 'bg-gradient-to-r from-sky-500 to-indigo-600 hover:from-sky-400 hover:to-indigo-500 shadow-sky-500/25'
                }`}
              >
                {mount.mounted ? (
                  <>
                    <Unlink className="w-4 h-4" />
                    {t('vdrive.unmountButton', locale, { letter: mount.driveLetter ?? selectedLetter })}
                  </>
                ) : (
                  <>
                    <Link2 className="w-4 h-4" />
                    {t('vdrive.mountButton', locale, { letter: selectedLetter })}
                  </>
                )}
              </motion.button>
            </div>
          </div>

          <div className="mt-4 pt-4 border-t border-slate-100 dark:border-white/8 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span className="font-mono">{mount.webdavUrl}</span>
            <motion.button
              type="button"
              whileTap={{ scale: 0.94 }}
              onClick={async () => {
                await triggerDaemonSync();
                await refresh();
              }}
              className="inline-flex items-center gap-1.5 text-sky-600 dark:text-sky-400 font-semibold hover:underline cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              {t('vdrive.syncNow', locale)}
            </motion.button>
          </div>
        </div>

        {/* Real Telegram Account Connection Card */}
        <div className="rounded-[28px] bg-white dark:bg-slate-900/85 border border-slate-200/80 dark:border-white/10 p-6 shadow-xl space-y-4">
          {status.mode === 'telegram' && status.authenticated ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center">
                  <CheckCircle2 className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-sm font-bold text-slate-900 dark:text-white">
                    {t('vdrive.accountLive', locale, { name: status.user?.firstName ?? 'Telegram' })}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    TeleCloud Drive · {t('drive.storageUnlimited', locale)}
                  </div>
                </div>
              </div>
              <motion.button
                type="button"
                disabled={busy}
                whileTap={{ scale: 0.95 }}
                onClick={handleDaemonLogout}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-500 text-xs font-semibold cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                {t('vdrive.disconnectTelegram', locale)}
              </motion.button>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-sky-500/15 text-sky-500 flex items-center justify-center shrink-0">
                  <Smartphone className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    {t('vdrive.connectTitle', locale)}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {t('vdrive.connectDesc', locale)}
                  </p>
                </div>
              </div>

              <form onSubmit={handleDaemonAuthSubmit} className="flex flex-col sm:flex-row gap-2">
                {authStep === 'idle' && (
                  <div className="flex flex-1 gap-2">
                    <select
                      aria-label="Country code"
                      value={dialCode}
                      onChange={(e) => setDialCode(e.target.value)}
                      className="rounded-2xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-white/10 px-2.5 py-2.5 text-sm focus:outline-none focus:border-sky-500"
                    >
                      {COUNTRY_CODES.map((c) => (
                        <option key={c.code} value={c.dialCode}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                    <input
                      type="tel"
                      required
                      value={phoneInput}
                      onChange={(e) => setPhoneInput(e.target.value)}
                      placeholder={t('auth.phonePlaceholder', locale)}
                      className="flex-1 min-w-0 rounded-2xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-white/10 px-4 py-2.5 text-sm focus:outline-none focus:border-sky-500"
                    />
                  </div>
                )}
                {authStep === 'code' && (
                  <input
                    type="text"
                    inputMode="numeric"
                    autoFocus
                    required
                    value={codeInput}
                    onChange={(e) => setCodeInput(e.target.value)}
                    placeholder={t('auth.codePlaceholder', locale)}
                    className="flex-1 rounded-2xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-white/10 px-4 py-2.5 text-sm tracking-widest font-semibold focus:outline-none focus:border-sky-500"
                  />
                )}
                {authStep === 'password' && (
                  <input
                    type="password"
                    autoFocus
                    required
                    value={pwdInput}
                    onChange={(e) => setPwdInput(e.target.value)}
                    placeholder={t('auth.passwordPlaceholder', locale)}
                    className="flex-1 rounded-2xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-white/10 px-4 py-2.5 text-sm focus:outline-none focus:border-sky-500"
                  />
                )}
                <motion.button
                  type="submit"
                  disabled={busy}
                  whileTap={{ scale: 0.96 }}
                  className="px-5 py-2.5 rounded-2xl bg-gradient-to-r from-sky-500 to-indigo-600 text-white text-xs font-bold shadow-md shadow-sky-500/20 cursor-pointer disabled:opacity-50"
                >
                  {authStep === 'idle'
                    ? t('auth.sendCode', locale)
                    : authStep === 'code'
                      ? t('auth.verifyCode', locale)
                      : t('auth.verifyPassword', locale)}
                </motion.button>
              </form>
              {authStep === 'idle' && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                  {t('auth.phoneHint', locale)}
                  {phoneInput.trim().length >= 6 && (
                    <span className="ml-1.5 inline-block rounded-md bg-sky-500/15 px-1.5 py-0.5 font-mono text-sky-600 dark:text-sky-300">
                      {normalizePhoneNumber(phoneInput, dialCode)}
                    </span>
                  )}
                </p>
              )}
            </div>
          )}
        </div>

        {/* Smart SSD Cache Card */}
        <div className="rounded-[28px] bg-white dark:bg-slate-900/85 border border-slate-200/80 dark:border-white/10 p-6 shadow-xl space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="font-bold text-sm text-slate-900 dark:text-white">
                {t('vdrive.cacheTitle', locale)}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {formatBytes(cache.usedBytes)} / {formatBytes(cache.maxBytes)}
                {cache.dirtyCount > 0 ? ` · ${cache.dirtyCount} ↑` : ''}
              </p>
            </div>
            <motion.button
              type="button"
              disabled={busy}
              whileTap={{ scale: 0.95 }}
              onClick={handleClearCache}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-white/8 hover:bg-slate-200 dark:hover:bg-white/12 text-xs font-semibold cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5 text-rose-500" />
              {t('vdrive.clearCache', locale)}
            </motion.button>
          </div>

          <div className="h-2.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
            <motion.div
              initial={{ width: 0 }}
              animate={{ width: `${cachePct}%` }}
              transition={TG_SPRING}
              className="h-full rounded-full bg-gradient-to-r from-sky-500 to-indigo-500"
            />
          </div>

          <div className="grid grid-cols-4 gap-2">
            {CACHE_PRESETS.map((preset) => {
              const active = cache.maxBytes === preset.bytes;
              return (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => void handleLimitChange(preset.bytes)}
                  className={`relative py-2 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                    active
                      ? 'border-sky-500 bg-sky-500/12 text-sky-600 dark:text-sky-300'
                      : 'border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/5'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <Lock className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
            <span>{t('vdrive.vaultDiskNote', locale)}</span>
          </div>
        </div>

        {/* Startup & Auto-Mount Controls (Windows Desktop) */}
        {mount.platform === 'win32' && (
          <div className="rounded-[28px] bg-white dark:bg-slate-900/85 border border-slate-200/80 dark:border-white/10 p-6 shadow-xl space-y-4">
            <h3 className="font-bold text-sm text-slate-900 dark:text-white">
              {t('vdrive.startupTitle', locale)}
            </h3>

            <label className="flex items-center justify-between gap-4 cursor-pointer">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                  {t('vdrive.autostartLabel', locale)}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  {t('vdrive.autostartDesc', locale)}
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={Boolean(status.autostart)}
                disabled={busy}
                onClick={() => void handleTogglePref({ autostart: !status.autostart })}
                className={`relative w-11 h-6 rounded-full transition-colors shrink-0 cursor-pointer disabled:opacity-50 ${
                  status.autostart ? 'bg-sky-500' : 'bg-slate-300 dark:bg-slate-700'
                }`}
              >
                <span
                  className={`block w-5 h-5 rounded-full bg-white shadow-sm transform transition-transform ${
                    status.autostart ? 'translate-x-5.5' : 'translate-x-0.5'
                  }`}
                />
              </button>
            </label>

            <label className="flex items-center justify-between gap-4 cursor-pointer pt-2 border-t border-slate-200/70 dark:border-white/10">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                  {t('vdrive.autoMountLabel', locale)}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  {t('vdrive.autoMountDesc', locale)}
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={Boolean(status.autoMount)}
                disabled={busy}
                onClick={() => void handleTogglePref({ autoMount: !status.autoMount })}
                className={`relative w-11 h-6 rounded-full transition-colors shrink-0 cursor-pointer disabled:opacity-50 ${
                  status.autoMount ? 'bg-sky-500' : 'bg-slate-300 dark:bg-slate-700'
                }`}
              >
                <span
                  className={`block w-5 h-5 rounded-full bg-white shadow-sm transform transition-transform ${
                    status.autoMount ? 'translate-x-5.5' : 'translate-x-0.5'
                  }`}
                />
              </button>
            </label>
          </div>
        )}

        {/* Auto-Sync Watch Folders Card */}
        <div className="rounded-[28px] bg-white dark:bg-slate-900/85 border border-slate-200/80 dark:border-white/10 p-6 shadow-xl space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center shrink-0">
              <FolderSync className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-sm text-slate-900 dark:text-white">
                {t('watch.title', locale)}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                {t('watch.desc', locale)}
              </p>
            </div>
          </div>

          <form onSubmit={handleAddWatchFolder} className="grid grid-cols-1 sm:grid-cols-[1fr_180px_auto] gap-2">
            <input
              type="text"
              value={watchPathInput}
              onChange={(e) => setWatchPathInput(e.target.value)}
              placeholder={t('watch.pathPlaceholder', locale)}
              className="rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-white/10 px-3 py-2 text-xs font-mono outline-none focus:border-sky-500"
            />
            <input
              type="text"
              value={watchRemoteInput}
              onChange={(e) => setWatchRemoteInput(e.target.value)}
              placeholder={t('watch.remotePlaceholder', locale)}
              className="rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-white/10 px-3 py-2 text-xs outline-none focus:border-sky-500"
            />
            <motion.button
              type="submit"
              disabled={busy || !watchPathInput.trim()}
              whileTap={{ scale: 0.96 }}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-gradient-to-r from-sky-500 to-indigo-500 hover:from-sky-400 hover:to-indigo-400 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{t('watch.addButton', locale)}</span>
            </motion.button>
          </form>

          {status.watchFolders && status.watchFolders.length > 0 ? (
            <div className="space-y-2">
              {status.watchFolders.map((wf) => (
                <div
                  key={wf.id}
                  className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-2xl bg-slate-100/80 dark:bg-white/[0.04] border border-slate-200/70 dark:border-white/10"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                      Yedekler/{wf.remoteFolderName}
                    </div>
                    <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                      {wf.localPath}
                    </div>
                    <div className="text-[10.5px] mt-0.5 flex items-center gap-2">
                      <span
                        className={
                          wf.enabled
                            ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                            : 'text-slate-400'
                        }
                      >
                        {wf.enabled ? t('watch.active', locale) : t('watch.paused', locale)}
                      </span>
                      <span className="text-slate-400">· {wf.syncedCount}</span>
                      {wf.lastError && <span className="text-rose-400 truncate">{wf.lastError}</span>}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={wf.enabled}
                      disabled={busy}
                      onClick={() => void handleToggleWatchFolder(wf.id, !wf.enabled)}
                      className={`relative w-10 h-5 rounded-full transition-colors cursor-pointer ${
                        wf.enabled ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-700'
                      }`}
                    >
                      <span
                        className={`block w-4 h-4 rounded-full bg-white shadow-sm transform transition-transform ${
                          wf.enabled ? 'translate-x-5' : 'translate-x-0.5'
                        }`}
                      />
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleRemoveWatchFolder(wf.id)}
                      aria-label="Remove watch folder"
                      className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-500/15 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-slate-500 dark:text-slate-400">{t('watch.empty', locale)}</p>
          )}
        </div>

        {/* Transparent Unlimited Storage & Privacy Explainer */}
        <div className="rounded-[24px] bg-white dark:bg-slate-900/75 border border-slate-200/80 dark:border-white/10 p-5 space-y-2.5 shadow-lg">
          <div className="flex items-center gap-2 text-sky-600 dark:text-sky-400 font-bold text-xs">
            <Info className="w-4 h-4 shrink-0" />
            <span>{t('vdrive.storageInfoTitle', locale)}</span>
          </div>
          <ul className="space-y-1.5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed list-disc pl-4">
            <li>{t('vdrive.storageInfo1', locale)}</li>
            <li>{t('vdrive.storageInfo2', locale)}</li>
            <li>{t('vdrive.storageInfo3', locale)}</li>
            <li>{t('vdrive.storageInfo4', locale)}</li>
          </ul>
        </div>

        {/* Windows 50 MB WebClient Limit Helper */}
        {show50MbWarning && (
          <div className="rounded-[24px] bg-amber-500/10 border border-amber-500/30 p-5 space-y-2.5">
            <div className="flex items-center gap-2 text-amber-700 dark:text-amber-300 font-bold text-xs">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{t('vdrive.limitTitle', locale)}</span>
            </div>
            <p className="text-xs text-amber-800/90 dark:text-amber-200/90 leading-relaxed">
              {t('vdrive.limitDesc', locale)}
            </p>
            <div className="flex items-center gap-2">
              <code className="flex-1 truncate rounded-xl bg-slate-950/80 text-amber-200 px-3 py-2 text-[11px] font-mono">
                {mount.raiseLimitCommand}
              </code>
              <motion.button
                type="button"
                whileTap={{ scale: 0.94 }}
                onClick={handleCopyCommand}
                className="shrink-0 flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-500 text-slate-950 text-xs font-bold cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                {t('vdrive.copyCmd', locale)}
              </motion.button>
            </div>
          </div>
        )}
      </motion.div>
    </div>
  );
}
