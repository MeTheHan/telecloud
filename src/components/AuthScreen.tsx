import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  QrCode,
  ShieldCheck,
  Smartphone,
  Sparkles,
} from 'lucide-react';
import {
  getConfiguredApiCredentials,
  saveCustomApiCredentials,
  useDriveStore,
} from '../store/useDriveStore';
import { t } from '../lib/i18n';
import { COUNTRY_CODES, normalizePhoneNumber } from '../lib/phone';
import { TG_SPRING, TG_SPRING_SOFT } from '../lib/motion';

export function AuthScreen() {
  const {
    locale,
    authStep,
    authError,
    qrUrl,
    loginDemo,
    startTelegramPhoneAuth,
    submitTelegramCode,
    submitTelegramPassword,
    startTelegramQrAuth,
    resetAuthStep,
    setLocale,
  } = useDriveStore();

  const [tab, setTab] = useState<'phone' | 'qr'>('phone');
  const [dialCode, setDialCode] = useState('+90');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);

  const [showAdvanced, setShowAdvanced] = useState(false);
  const existingCreds = getConfiguredApiCredentials();
  const [apiId, setApiId] = useState(existingCreds ? String(existingCreds.apiId) : '');
  const [apiHash, setApiHash] = useState(existingCreds ? existingCreds.apiHash : '');
  const [hasCreds, setHasCreds] = useState(Boolean(existingCreds));
  const [qrImage, setQrImage] = useState<string | null>(null);

  useEffect(() => {
    if (!qrUrl) {
      setQrImage(null);
      return;
    }
    let cancelled = false;
    QRCode.toDataURL(qrUrl, { width: 220, margin: 2 })
      .then((dataUrl) => {
        if (!cancelled) setQrImage(dataUrl);
      })
      .catch(() => {
        if (!cancelled) setQrImage(null);
      });
    return () => {
      cancelled = true;
    };
  }, [qrUrl]);

  const handleSaveCreds = () => {
    const parsedId = Number(apiId);
    if (parsedId > 0 && apiHash.trim()) {
      saveCustomApiCredentials(parsedId, apiHash.trim());
      setHasCreds(true);
      setShowAdvanced(false);
    }
  };

  const handlePhoneSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (authStep === 'idle') {
        await startTelegramPhoneAuth(normalizePhoneNumber(phone, dialCode));
      } else if (authStep === 'phone_code_required') {
        await submitTelegramCode(code.trim());
      } else if (authStep === 'password_required') {
        await submitTelegramPassword(password);
      }
    } catch {
      // authError is set in store
    } finally {
      setBusy(false);
    }
  };

  const handleQrStart = async () => {
    setBusy(true);
    try {
      await startTelegramQrAuth();
    } catch {
      // authError is set in store
    } finally {
      setBusy(false);
    }
  };

  const handleDemo = async () => {
    setBusy(true);
    try {
      await loginDemo();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="relative min-h-[100dvh] flex flex-col items-center justify-center p-4 pt-safe pb-safe overflow-hidden bg-[#070d1a] text-slate-100">
      {/* Telegram-inspired ambient animated aurora mesh */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="tg-aurora-blob absolute -top-28 -left-24 w-96 h-96 rounded-full bg-sky-500/25 blur-3xl" />
        <div className="tg-aurora-blob-delayed absolute -bottom-32 -right-24 w-[28rem] h-[28rem] rounded-full bg-indigo-600/25 blur-3xl" />
        <div className="tg-aurora-blob absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-80 h-80 rounded-full bg-blue-500/10 blur-3xl" />
      </div>

      <motion.div
        initial={{ opacity: 0, y: 20, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={TG_SPRING_SOFT}
        className="relative z-10 w-full max-w-md"
      >
        {/* Top bar */}
        <div className="flex items-center justify-between mb-5 px-1">
          <div className="flex items-center gap-3">
            <motion.img
              src="/pwa-192x192.png"
              alt="TeleCloud"
              initial={{ scale: 0.8, rotate: -6 }}
              animate={{ scale: 1, rotate: 0 }}
              transition={TG_SPRING}
              className="w-11 h-11 rounded-[14px] shadow-lg shadow-sky-500/30 ring-1 ring-white/20"
            />
            <div>
              <span className="text-xl font-bold tracking-tight text-white block leading-none">
                {t('app.name', locale)}
              </span>
              <span className="text-[11px] text-sky-300/80 font-medium">
                {t('drive.storageUnlimited', locale)}
              </span>
            </div>
          </div>
          <motion.button
            type="button"
            whileTap={{ scale: 0.93 }}
            onClick={() => setLocale(locale === 'tr' ? 'en' : 'tr')}
            className="text-xs font-semibold px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/10 text-slate-100 backdrop-blur transition cursor-pointer"
          >
            {locale === 'tr' ? 'EN' : 'TR'}
          </motion.button>
        </div>

        {/* Main Glass Card */}
        <div className="rounded-[28px] bg-slate-900/75 border border-white/10 shadow-2xl shadow-black/50 p-6 sm:p-7 backdrop-blur-2xl">
          <div className="flex items-center justify-between gap-2">
            <h1 className="text-2xl font-bold tracking-tight text-white">{t('auth.title', locale)}</h1>
            {authStep !== 'idle' && (
              <motion.button
                type="button"
                whileTap={{ scale: 0.92 }}
                onClick={resetAuthStep}
                className="flex items-center gap-1 text-xs font-medium text-sky-400 hover:text-sky-300 px-2 py-1 rounded-lg hover:bg-white/5 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                {t('auth.back', locale)}
              </motion.button>
            )}
          </div>
          <p className="mt-1.5 text-sm text-slate-400 leading-relaxed">{t('auth.subtitle', locale)}</p>

          <AnimatePresence>
            {!hasCreds && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                className="overflow-hidden"
              >
                <div className="mt-4 rounded-2xl bg-amber-500/10 border border-amber-400/30 p-3.5 text-xs text-amber-200 leading-relaxed">
                  {t('auth.setupBanner', locale)}
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Demo Mode CTA */}
          <div className="mt-5">
            <motion.button
              type="button"
              disabled={busy}
              whileHover={{ y: -1 }}
              whileTap={{ scale: 0.97 }}
              onClick={handleDemo}
              className="w-full flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-sky-500 via-blue-500 to-indigo-500 hover:from-sky-400 hover:to-indigo-400 text-white font-semibold py-3 px-4 shadow-lg shadow-sky-500/25 transition cursor-pointer disabled:opacity-50"
            >
              <Sparkles className="w-4 h-4" />
              {t('auth.demoButton', locale)}
            </motion.button>
            <p className="mt-1.5 text-center text-xs text-slate-400">{t('auth.demoHint', locale)}</p>
          </div>

          <div className="my-5 flex items-center gap-3">
            <div className="h-px flex-1 bg-white/10" />
            <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-widest">
              Telegram
            </span>
            <div className="h-px flex-1 bg-white/10" />
          </div>

          {/* Telegram-style sliding spring pill tabs */}
          <div className="relative grid grid-cols-2 gap-1 p-1 rounded-2xl bg-slate-950/80 border border-white/10">
            {(['phone', 'qr'] as const).map((modeKey) => {
              const active = tab === modeKey;
              return (
                <button
                  key={modeKey}
                  type="button"
                  onClick={() => setTab(modeKey)}
                  className={`relative z-10 flex items-center justify-center gap-1.5 py-2 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
                    active ? 'text-white' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="auth-tab-pill"
                      transition={TG_SPRING}
                      className="absolute inset-0 -z-10 rounded-xl bg-gradient-to-r from-sky-500/25 to-indigo-500/25 border border-sky-400/30 shadow-sm"
                    />
                  )}
                  {modeKey === 'phone' ? (
                    <>
                      <Smartphone className="w-4 h-4" />
                      {t('auth.phoneTab', locale)}
                    </>
                  ) : (
                    <>
                      <QrCode className="w-4 h-4" />
                      {t('auth.qrTab', locale)}
                    </>
                  )}
                </button>
              );
            })}
          </div>

          <AnimatePresence>
            {authError && (
              <motion.div
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                className="mt-4 rounded-2xl bg-rose-500/15 border border-rose-500/30 p-3 text-xs text-rose-200"
              >
                {authError}
              </motion.div>
            )}
          </AnimatePresence>

          <AnimatePresence mode="wait">
            {tab === 'phone' ? (
              <motion.form
                key={`phone-${authStep}`}
                initial={{ opacity: 0, x: 12 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -12 }}
                transition={TG_SPRING_SOFT}
                onSubmit={handlePhoneSubmit}
                className="mt-4 space-y-3"
              >
                {authStep === 'idle' && (
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1.5">
                      {t('auth.phoneLabel', locale)}
                    </label>
                    <div className="flex gap-2">
                      <select
                        aria-label="Country code"
                        value={dialCode}
                        onChange={(e) => setDialCode(e.target.value)}
                        className="rounded-2xl bg-slate-950/80 border border-white/10 px-2.5 py-3 text-sm text-white focus:outline-none focus:border-sky-400"
                      >
                        {COUNTRY_CODES.map((c) => (
                          <option key={c.code} value={c.dialCode} className="bg-slate-900">
                            {c.label}
                          </option>
                        ))}
                      </select>
                      <input
                        type="tel"
                        required
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder={t('auth.phonePlaceholder', locale)}
                        className="flex-1 min-w-0 rounded-2xl bg-slate-950/80 border border-white/10 px-4 py-3 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400 focus:ring-2 focus:ring-sky-500/20 transition"
                      />
                    </div>
                    <p className="mt-1.5 text-[11px] text-slate-400 leading-relaxed">
                      {t('auth.phoneHint', locale)}
                      {phone.trim().length >= 6 && (
                        <span className="ml-1.5 inline-block rounded-md bg-sky-500/15 px-1.5 py-0.5 font-mono text-sky-300">
                          {normalizePhoneNumber(phone, dialCode)}
                        </span>
                      )}
                    </p>
                  </div>
                )}

                {authStep === 'phone_code_required' && (
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1.5">
                      {t('auth.codeLabel', locale)}
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      autoFocus
                      required
                      value={code}
                      onChange={(e) => setCode(e.target.value)}
                      placeholder={t('auth.codePlaceholder', locale)}
                      className="w-full rounded-2xl bg-slate-950/80 border border-white/10 px-4 py-3 text-center text-lg tracking-[0.35em] font-semibold text-white placeholder:text-slate-500 placeholder:tracking-normal focus:outline-none focus:border-sky-400 focus:ring-2 focus:ring-sky-500/20 transition"
                    />
                  </div>
                )}

                {authStep === 'password_required' && (
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1.5">
                      {t('auth.passwordLabel', locale)}
                    </label>
                    <input
                      type="password"
                      autoFocus
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={t('auth.passwordPlaceholder', locale)}
                      className="w-full rounded-2xl bg-slate-950/80 border border-white/10 px-4 py-3 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400 focus:ring-2 focus:ring-sky-500/20 transition"
                    />
                  </div>
                )}

                <motion.button
                  type="submit"
                  disabled={busy || !hasCreds}
                  whileTap={{ scale: 0.97 }}
                  className="w-full rounded-2xl bg-white/10 hover:bg-white/15 border border-white/10 text-white font-semibold py-3 text-sm transition disabled:opacity-40 cursor-pointer"
                >
                  {busy
                    ? '...'
                    : authStep === 'idle'
                      ? t('auth.sendCode', locale)
                      : authStep === 'phone_code_required'
                        ? t('auth.verifyCode', locale)
                        : t('auth.verifyPassword', locale)}
                </motion.button>
              </motion.form>
            ) : (
              <motion.div
                key="qr-tab"
                initial={{ opacity: 0, x: -12 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 12 }}
                transition={TG_SPRING_SOFT}
                className="mt-4 text-center space-y-3"
              >
                <p className="text-xs text-slate-400 leading-relaxed">{t('auth.qrHint', locale)}</p>
                {qrUrl ? (
                  <motion.div
                    initial={{ scale: 0.88, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    transition={TG_SPRING}
                    className="rounded-3xl bg-white p-3.5 inline-flex flex-col items-center shadow-xl"
                  >
                    {qrImage ? (
                      <img src={qrImage} alt="Telegram QR Login" className="w-52 h-52 rounded-xl" />
                    ) : (
                      <div className="text-slate-900 text-xs font-mono break-all max-w-full p-2">
                        {qrUrl}
                      </div>
                    )}
                  </motion.div>
                ) : (
                  <motion.button
                    type="button"
                    disabled={busy || !hasCreds}
                    whileTap={{ scale: 0.97 }}
                    onClick={handleQrStart}
                    className="w-full rounded-2xl bg-white/10 hover:bg-white/15 border border-white/10 text-white font-semibold py-3 text-sm transition disabled:opacity-40 cursor-pointer"
                  >
                    {t('auth.qrStart', locale)}
                  </motion.button>
                )}
              </motion.div>
            )}
          </AnimatePresence>

          {/* Collapsible Advanced Credentials */}
          <div className="mt-5 pt-4 border-t border-white/10">
            <button
              type="button"
              onClick={() => setShowAdvanced(!showAdvanced)}
              className="w-full flex items-center justify-between text-xs text-slate-400 hover:text-slate-200 transition cursor-pointer"
            >
              <span>{t('settings.advancedTitle', locale)}</span>
              {showAdvanced ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>

            <AnimatePresence>
              {showAdvanced && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={TG_SPRING_SOFT}
                  className="overflow-hidden"
                >
                  <div className="mt-3 space-y-2.5">
                    <p className="text-xs text-slate-500">{t('settings.advancedDesc', locale)}</p>
                    <input
                      type="text"
                      value={apiId}
                      onChange={(e) => setApiId(e.target.value)}
                      placeholder={t('settings.advancedApiId', locale)}
                      className="w-full rounded-xl bg-slate-950/80 border border-white/10 px-3 py-2 text-xs text-white"
                    />
                    <input
                      type="text"
                      value={apiHash}
                      onChange={(e) => setApiHash(e.target.value)}
                      placeholder={t('settings.advancedApiHash', locale)}
                      className="w-full rounded-xl bg-slate-950/80 border border-white/10 px-3 py-2 text-xs text-white"
                    />
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.97 }}
                      onClick={handleSaveCreds}
                      className="w-full rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold py-2.5 transition cursor-pointer"
                    >
                      {t('drive.save', locale)}
                    </motion.button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>

        <div className="mt-4 flex items-center justify-center gap-1.5 text-xs text-slate-400">
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
          <span>{t('app.tagline', locale)}</span>
        </div>
      </motion.div>
    </div>
  );
}
