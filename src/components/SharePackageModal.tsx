import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Download, KeyRound, Lock, ShieldCheck, Upload, X } from 'lucide-react';
import { useDriveStore } from '../store/useDriveStore';
import { generateStrongPassphrase } from '../lib/sharePackage';
import { t } from '../lib/i18n';
import { backdropVariants, modalVariants } from '../lib/motion';

export type ShareModalState =
  | { mode: 'export'; itemId: string; itemName: string }
  | { mode: 'import' }
  | null;

interface SharePackageModalProps {
  state: ShareModalState;
  onClose: () => void;
}

export function SharePackageModal({ state, onClose }: SharePackageModalProps) {
  const { locale, exportEncryptedSharePackage, importEncryptedSharePackage, showToast } =
    useDriveStore();

  const [passphrase, setPassphrase] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (state) {
      setPassphrase('');
      setSelectedFile(null);
      setError(null);
    }
  }, [state]);

  const handleExport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!state || state.mode !== 'export') return;
    setBusy(true);
    setError(null);
    try {
      await exportEncryptedSharePackage(state.itemId, passphrase);
      showToast(t('share.exportedToast', locale));
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleImport = async (saveToCloud: boolean) => {
    if (!selectedFile) return;
    setBusy(true);
    setError(null);
    try {
      const buf = new Uint8Array(await selectedFile.arrayBuffer());
      const res = await importEncryptedSharePackage(buf, passphrase, saveToCloud);
      showToast(t('share.importedToast', locale, { name: res.name }));
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AnimatePresence>
      {state && (
        <motion.div
          variants={backdropVariants}
          initial="hidden"
          animate="visible"
          exit="exit"
          onClick={onClose}
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-md flex items-center justify-center p-4"
        >
          <motion.div
            role="dialog"
            aria-label={
              state.mode === 'export'
                ? t('share.exportTitle', locale)
                : t('share.importTitle', locale)
            }
            variants={modalVariants}
            initial="hidden"
            animate="visible"
            exit="exit"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-white/12 shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200/80 dark:border-white/10">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-emerald-500" />
                <h2 className="font-bold text-base text-slate-900 dark:text-white">
                  {state.mode === 'export'
                    ? t('share.exportTitle', locale)
                    : t('share.importTitle', locale)}
                </h2>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="p-2 min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {state.mode === 'export' ? (
              <form onSubmit={handleExport} className="p-5 space-y-4">
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  {t('share.exportDesc', locale)}
                </p>
                <div className="rounded-xl bg-slate-100 dark:bg-white/5 px-3.5 py-2.5 text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
                  {state.itemName} → {state.itemName}.tcv
                </div>
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                      {t('share.passphraseLabel', locale)}
                    </label>
                    <button
                      type="button"
                      onClick={() => setPassphrase(generateStrongPassphrase())}
                      className="flex items-center gap-1 text-[11px] font-semibold text-sky-500 hover:text-sky-400 cursor-pointer"
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                      <span>{t('share.generatePass', locale)}</span>
                    </button>
                  </div>
                  <input
                    type="text"
                    required
                    minLength={4}
                    value={passphrase}
                    onChange={(e) => setPassphrase(e.target.value)}
                    placeholder={t('share.passphrasePlaceholder', locale)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-white/10 text-sm font-mono outline-none focus:border-sky-500"
                  />
                </div>
                {error && <div className="text-xs text-rose-500 font-medium">{error}</div>}
                <motion.button
                  type="submit"
                  disabled={busy || passphrase.length < 4}
                  whileTap={{ scale: 0.97 }}
                  className="w-full flex items-center justify-center gap-2 py-3 rounded-2xl bg-gradient-to-r from-sky-500 to-indigo-500 text-white text-sm font-semibold shadow-md shadow-sky-500/20 disabled:opacity-50 cursor-pointer"
                >
                  <Lock className="w-4 h-4" />
                  <span>{t('share.exportButton', locale)}</span>
                </motion.button>
              </form>
            ) : (
              <div className="p-5 space-y-4">
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  {t('share.importDesc', locale)}
                </p>
                <input
                  ref={fileRef}
                  type="file"
                  accept=".tcv"
                  className="hidden"
                  onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
                />
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="w-full py-3 px-4 rounded-2xl border-2 border-dashed border-slate-300 dark:border-white/15 hover:border-sky-400 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  {selectedFile ? selectedFile.name : t('share.chooseFile', locale)}
                </button>
                <input
                  type="password"
                  value={passphrase}
                  onChange={(e) => setPassphrase(e.target.value)}
                  placeholder={t('share.passphrasePlaceholder', locale)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-white/10 text-sm outline-none focus:border-sky-500"
                />
                {error && <div className="text-xs text-rose-500 font-medium">{error}</div>}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <motion.button
                    type="button"
                    disabled={busy || !selectedFile || passphrase.length < 4}
                    whileTap={{ scale: 0.96 }}
                    onClick={() => void handleImport(false)}
                    className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-slate-200/80 dark:bg-white/10 text-xs font-semibold disabled:opacity-45 cursor-pointer"
                  >
                    <Download className="w-4 h-4 text-sky-500" />
                    <span>{t('share.decryptDownload', locale)}</span>
                  </motion.button>
                  <motion.button
                    type="button"
                    disabled={busy || !selectedFile || passphrase.length < 4}
                    whileTap={{ scale: 0.96 }}
                    onClick={() => void handleImport(true)}
                    className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-gradient-to-r from-sky-500 to-indigo-500 text-white text-xs font-semibold disabled:opacity-45 cursor-pointer"
                  >
                    <Upload className="w-4 h-4" />
                    <span>{t('share.decryptUpload', locale)}</span>
                  </motion.button>
                </div>
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
