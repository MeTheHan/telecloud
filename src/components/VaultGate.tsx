import { useState } from 'react';
import { motion } from 'framer-motion';
import { Lock, Shield } from 'lucide-react';
import { useDriveStore } from '../store/useDriveStore';
import { t } from '../lib/i18n';
import { TG_SPRING, TG_SPRING_BOUNCY } from '../lib/motion';

export function VaultGate() {
  const { locale, index, setupVault, unlockVaultSession } = useDriveStore();
  const isConfigured = Boolean(index.vaultConfig?.enabled);

  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [shakeCount, setShakeCount] = useState(0);
  const [busy, setBusy] = useState(false);

  const triggerShake = (msg: string) => {
    setError(msg);
    setShakeCount((c) => c + 1);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (isConfigured) {
      setBusy(true);
      try {
        await unlockVaultSession(password);
      } catch {
        triggerShake(t('vault.wrongPassword', locale));
      } finally {
        setBusy(false);
      }
      return;
    }

    if (password.length < 6) {
      triggerShake(t('vault.passwordShort', locale));
      return;
    }
    if (password !== confirm) {
      triggerShake(t('vault.passwordMismatch', locale));
      return;
    }
    setBusy(true);
    try {
      await setupVault(password);
    } catch (err) {
      triggerShake(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex-1 flex items-center justify-center p-6">
      <motion.div
        key={shakeCount}
        initial={{ opacity: 0, scale: 0.94, y: 12 }}
        animate={
          shakeCount > 0
            ? { opacity: 1, scale: 1, y: 0, x: [0, -10, 10, -7, 7, -3, 3, 0] }
            : { opacity: 1, scale: 1, y: 0 }
        }
        transition={shakeCount > 0 ? { duration: 0.42 } : TG_SPRING}
        className="w-full max-w-sm rounded-[28px] bg-white dark:bg-slate-900/90 border border-slate-200/80 dark:border-white/10 p-6 sm:p-7 shadow-2xl text-center backdrop-blur-xl"
      >
        <motion.div
          initial={{ scale: 0.7 }}
          animate={{ scale: 1 }}
          transition={TG_SPRING_BOUNCY}
          className="mx-auto w-16 h-16 rounded-2xl bg-gradient-to-br from-indigo-500/20 to-sky-500/20 text-indigo-500 dark:text-indigo-400 ring-1 ring-indigo-500/30 flex items-center justify-center mb-4 shadow-lg shadow-indigo-500/10"
        >
          {isConfigured ? <Lock className="w-7 h-7" /> : <Shield className="w-7 h-7" />}
        </motion.div>
        <h2 className="text-lg font-bold text-slate-900 dark:text-white">
          {t('vault.title', locale)}
        </h2>
        <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
          {isConfigured ? t('vault.unlockDesc', locale) : t('vault.setupDesc', locale)}
        </p>

        {error && (
          <motion.div
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            className="mt-3 rounded-2xl bg-rose-500/10 border border-rose-500/30 p-2.5 text-xs text-rose-500 dark:text-rose-300 font-medium"
          >
            {error}
          </motion.div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-3 text-left">
          <input
            type="password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={t('vault.passwordPlaceholder', locale)}
            className="w-full rounded-2xl bg-slate-100 dark:bg-slate-950/80 border border-slate-200 dark:border-white/10 px-4 py-3 text-sm focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 transition"
          />
          {!isConfigured && (
            <input
              type="password"
              required
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              placeholder={t('vault.confirmPlaceholder', locale)}
              className="w-full rounded-2xl bg-slate-100 dark:bg-slate-950/80 border border-slate-200 dark:border-white/10 px-4 py-3 text-sm focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 transition"
            />
          )}
          <motion.button
            type="submit"
            disabled={busy}
            whileTap={{ scale: 0.97 }}
            className="w-full rounded-2xl bg-gradient-to-r from-indigo-600 to-sky-600 hover:from-indigo-500 hover:to-sky-500 text-white font-semibold py-3 text-sm shadow-lg shadow-indigo-500/25 transition disabled:opacity-50 cursor-pointer"
          >
            {isConfigured ? t('vault.unlockButton', locale) : t('vault.createButton', locale)}
          </motion.button>
        </form>
      </motion.div>
    </div>
  );
}
