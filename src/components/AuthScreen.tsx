import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronUp,
  QrCode,
  Search,
  ShieldCheck,
  Smartphone,
  Sparkles,
} from 'lucide-react';
import {
  getConfiguredApiCredentials,
  getCustomApiCredentialsOnly,
  saveCustomApiCredentials,
  useDriveStore,
} from '../store/useDriveStore';
import { t } from '../lib/i18n';
import { COUNTRY_CODES, normalizePhoneNumber, type CountryCodeOption } from '../lib/phone';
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
  const [selectedCountry, setSelectedCountry] = useState<CountryCodeOption>(COUNTRY_CODES[0]);
  const [countryPickerOpen, setCountryPickerOpen] = useState(false);
  const [countryQuery, setCountryQuery] = useState('');
  const countryPickerRef = useRef<HTMLDivElement>(null);

  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);

  const [showAdvanced, setShowAdvanced] = useState(false);
  const customOnly = getCustomApiCredentialsOnly();
  const [apiId, setApiId] = useState(customOnly ? String(customOnly.apiId) : '');
  const [apiHash, setApiHash] = useState(customOnly ? customOnly.apiHash : '');
  const [hasCreds, setHasCreds] = useState(Boolean(getConfiguredApiCredentials()));
  const [qrImage, setQrImage] = useState<string | null>(null);

  useEffect(() => {
    if (!countryPickerOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (countryPickerRef.current && !countryPickerRef.current.contains(e.target as Node)) {
        setCountryPickerOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCountryPickerOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [countryPickerOpen]);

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

  const filteredCountries = COUNTRY_CODES.filter((c) => {
    const q = countryQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      c.code.toLowerCase().includes(q) ||
      c.dialCode.toLowerCase().includes(q) ||
      c.name.toLowerCase().includes(q)
    );
  });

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
        await startTelegramPhoneAuth(normalizePhoneNumber(phone, selectedCountry.dialCode));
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
          <div className="flex items-center gap-1 p-1 rounded-xl bg-white/10 border border-white/10 backdrop-blur">
            {(['tr', 'en', 'ja'] as const).map((lang) => {
              const active = locale === lang;
              return (
                <button
                  key={lang}
                  type="button"
                  onClick={() => setLocale(lang)}
                  className={`text-[11px] font-semibold px-2.5 py-1.5 min-h-[34px] rounded-lg transition cursor-pointer ${
                    active
                      ? 'bg-sky-500 text-white shadow-sm'
                      : 'text-slate-300 hover:text-white hover:bg-white/10'
                  }`}
                >
                  {lang === 'tr' ? 'TR' : lang === 'ja' ? '日本語' : 'EN'}
                </button>
              );
            })}
          </div>
        </div>

        {/* Main Glass Card with subtle top specular highlight */}
        <div className="relative rounded-[28px] bg-slate-900/78 border border-white/12 shadow-2xl shadow-black/60 p-6 sm:p-7 backdrop-blur-2xl">
          <div className="pointer-events-none absolute inset-x-8 top-0 h-px bg-gradient-to-r from-transparent via-sky-400/50 to-transparent" />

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

          {/* Primary Telegram Auth Tabs */}
          <div className="mt-5 relative grid grid-cols-2 gap-1 p-1 rounded-2xl bg-slate-950/80 border border-white/10">
            {(['phone', 'qr'] as const).map((modeKey) => {
              const active = tab === modeKey;
              return (
                <button
                  key={modeKey}
                  type="button"
                  onClick={() => setTab(modeKey)}
                  className={`relative z-10 flex items-center justify-center gap-1.5 py-2.5 min-h-[44px] rounded-xl text-sm font-medium transition-colors cursor-pointer ${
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
            {tab === 'phone' || authStep === 'password_required' ? (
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
                      {/* Custom Searchable Country Picker */}
                      <div ref={countryPickerRef} className="relative">
                        <button
                          type="button"
                          onClick={() => {
                            setCountryPickerOpen((o) => !o);
                            setCountryQuery('');
                          }}
                          aria-expanded={countryPickerOpen}
                          aria-haspopup="listbox"
                          className="h-full min-h-[46px] flex items-center gap-1.5 rounded-2xl bg-slate-950/85 border border-white/12 hover:border-sky-400/50 px-3 py-2.5 text-sm font-semibold text-white transition cursor-pointer whitespace-nowrap"
                        >
                          <span>{selectedCountry.label}</span>
                          <ChevronDown
                            className={`w-3.5 h-3.5 text-slate-400 transition-transform ${
                              countryPickerOpen ? 'rotate-180' : ''
                            }`}
                          />
                        </button>

                        <AnimatePresence>
                          {countryPickerOpen && (
                            <motion.div
                              initial={{ opacity: 0, y: 6, scale: 0.96 }}
                              animate={{ opacity: 1, y: 0, scale: 1 }}
                              exit={{ opacity: 0, y: 4, scale: 0.96 }}
                              transition={TG_SPRING}
                              className="absolute left-0 top-full mt-2 z-40 w-64 rounded-2xl bg-slate-900/98 backdrop-blur-2xl border border-white/15 shadow-2xl overflow-hidden"
                            >
                              <div className="flex items-center gap-2 px-3 py-2 border-b border-white/10">
                                <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                <input
                                  autoFocus
                                  type="text"
                                  value={countryQuery}
                                  onChange={(e) => setCountryQuery(e.target.value)}
                                  placeholder={t('auth.searchCountry', locale)}
                                  className="w-full bg-transparent text-xs text-white placeholder:text-slate-500 outline-none"
                                />
                              </div>
                              <div role="listbox" className="max-h-52 overflow-y-auto p-1">
                                {filteredCountries.map((c) => {
                                  const active = c.code === selectedCountry.code;
                                  return (
                                    <button
                                      key={c.code}
                                      type="button"
                                      role="option"
                                      aria-selected={active}
                                      onClick={() => {
                                        setSelectedCountry(c);
                                        setCountryPickerOpen(false);
                                      }}
                                      className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-xs transition cursor-pointer ${
                                        active
                                          ? 'bg-sky-500/20 text-sky-200 font-semibold'
                                          : 'text-slate-200 hover:bg-white/10'
                                      }`}
                                    >
                                      <span className="truncate">{c.name}</span>
                                      <span className="flex items-center gap-1 font-mono text-sky-300 shrink-0">
                                        {c.dialCode}
                                        {active && <Check className="w-3.5 h-3.5" />}
                                      </span>
                                    </button>
                                  );
                                })}
                              </div>
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>

                      <input
                        type="tel"
                        required
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder={t('auth.phonePlaceholder', locale)}
                        className="flex-1 min-w-0 min-h-[46px] rounded-2xl bg-slate-950/85 border border-white/12 px-4 py-3 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400 focus:ring-2 focus:ring-sky-500/25 transition"
                      />
                    </div>
                    <p className="mt-1.5 text-[11px] text-slate-400">
                      {t('auth.phoneHintShort', locale)}
                      {phone.trim().length >= 6 && (
                        <span className="ml-1.5 inline-block rounded-md bg-sky-500/15 px-1.5 py-0.5 font-mono text-sky-300">
                          {normalizePhoneNumber(phone, selectedCountry.dialCode)}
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
                      className="w-full rounded-2xl bg-slate-950/85 border border-white/12 px-4 py-3 text-center text-lg tracking-[0.35em] font-semibold text-white placeholder:text-slate-500 placeholder:tracking-normal focus:outline-none focus:border-sky-400 focus:ring-2 focus:ring-sky-500/25 transition"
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
                      className="w-full rounded-2xl bg-slate-950/85 border border-white/12 px-4 py-3 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400 focus:ring-2 focus:ring-sky-500/25 transition"
                    />
                  </div>
                )}

                {/* Primary Telegram CTA — signature gradient */}
                <motion.button
                  type="submit"
                  disabled={busy || !hasCreds}
                  whileHover={{ y: -1 }}
                  whileTap={{ scale: 0.97 }}
                  className="w-full min-h-[46px] rounded-2xl bg-gradient-to-r from-sky-500 via-blue-500 to-indigo-500 hover:from-sky-400 hover:to-indigo-400 text-white font-semibold py-3 text-sm shadow-lg shadow-sky-500/25 transition disabled:opacity-40 cursor-pointer"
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
                    whileHover={{ y: -1 }}
                    whileTap={{ scale: 0.97 }}
                    onClick={handleQrStart}
                    className="w-full min-h-[46px] rounded-2xl bg-gradient-to-r from-sky-500 via-blue-500 to-indigo-500 hover:from-sky-400 hover:to-indigo-400 text-white font-semibold py-3 text-sm shadow-lg shadow-sky-500/25 transition disabled:opacity-40 cursor-pointer"
                  >
                    {t('auth.qrStart', locale)}
                  </motion.button>
                )}
              </motion.div>
            )}
          </AnimatePresence>

          {/* Secondary Demo Mode Glass CTA */}
          <div className="my-5 flex items-center gap-3">
            <div className="h-px flex-1 bg-white/10" />
            <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-widest">
              Demo
            </span>
            <div className="h-px flex-1 bg-white/10" />
          </div>

          <div>
            <motion.button
              type="button"
              disabled={busy}
              whileTap={{ scale: 0.97 }}
              onClick={handleDemo}
              className="w-full min-h-[44px] flex items-center justify-center gap-2 rounded-2xl bg-white/[0.07] hover:bg-white/[0.12] border border-white/12 text-slate-100 font-semibold py-2.5 px-4 text-sm transition cursor-pointer disabled:opacity-50"
            >
              <Sparkles className="w-4 h-4 text-sky-400" />
              {t('auth.demoButton', locale)}
            </motion.button>
            <p className="mt-1.5 text-center text-[11px] text-slate-400">{t('auth.demoHint', locale)}</p>
          </div>

          {/* Collapsible Advanced Credentials (never pre-fills built-in env credentials) */}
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
                    {hasCreds && !customOnly && (
                      <div className="rounded-xl bg-emerald-500/12 border border-emerald-500/25 px-3 py-2 text-[11px] text-emerald-300">
                        {t('settings.builtInActive', locale)}
                      </div>
                    )}
                    <p className="text-xs text-slate-500">{t('settings.advancedDesc', locale)}</p>
                    <input
                      type="text"
                      value={apiId}
                      onChange={(e) => setApiId(e.target.value)}
                      placeholder={t('settings.advancedApiId', locale)}
                      className="w-full rounded-xl bg-slate-950/80 border border-white/10 px-3 py-2 text-xs text-white"
                    />
                    <input
                      type="password"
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
