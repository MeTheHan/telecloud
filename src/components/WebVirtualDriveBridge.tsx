import { motion } from 'framer-motion';
import { Download, HardDrive, Laptop, RefreshCw, ShieldCheck, Sparkles } from 'lucide-react';
import { useDriveStore } from '../store/useDriveStore';
import { t } from '../lib/i18n';
import { TG_SPRING } from '../lib/motion';

interface WebVirtualDriveBridgeProps {
  isLocalOrigin: boolean;
  onRetryLocal?: () => void;
}

export function WebVirtualDriveBridge({
  isLocalOrigin,
  onRetryLocal,
}: WebVirtualDriveBridgeProps) {
  const locale = useDriveStore((s) => s.locale);

  const steps = [
    {
      icon: <Download className="w-5 h-5 text-sky-400" />,
      title: t('vdrive.webStep1Title', locale),
      desc: t('vdrive.webStep1Desc', locale),
    },
    {
      icon: <ShieldCheck className="w-5 h-5 text-indigo-400" />,
      title: t('vdrive.webStep2Title', locale),
      desc: t('vdrive.webStep2Desc', locale),
    },
    {
      icon: <HardDrive className="w-5 h-5 text-emerald-400" />,
      title: t('vdrive.webStep3Title', locale),
      desc: t('vdrive.webStep3Desc', locale),
    },
  ];

  return (
    <div className="h-full overflow-y-auto px-4 md:px-8 py-6 pb-28 md:pb-10">
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={TG_SPRING}
        className="max-w-3xl mx-auto space-y-6"
      >
        {/* Hero Card */}
        <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-slate-900 via-[#0d1935] to-slate-900 text-white border border-white/12 p-6 sm:p-8 shadow-2xl">
          <div className="pointer-events-none absolute -top-20 -right-16 w-64 h-64 rounded-full bg-sky-500/20 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-24 -left-16 w-64 h-64 rounded-full bg-indigo-500/20 blur-3xl" />

          <div className="relative z-10 flex flex-col sm:flex-row sm:items-center gap-5">
            <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-sky-400 via-blue-500 to-indigo-600 flex items-center justify-center shadow-xl shadow-sky-500/30 shrink-0">
              <Laptop className="w-8 h-8 text-white" />
            </div>
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-sky-500/20 border border-sky-400/30 text-[11px] font-semibold text-sky-300">
                <Sparkles className="w-3 h-3" />
                <span>Windows 10 / 11 · TeleCloud (T:)</span>
              </div>
              <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight">
                {t('vdrive.webTitle', locale)}
              </h1>
              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed max-w-xl">
                {t('vdrive.webSubtitle', locale)}
              </p>
            </div>
          </div>

          <div className="relative z-10 mt-6 flex flex-wrap items-center gap-3">
            <motion.a
              whileTap={{ scale: 0.96 }}
              href="https://github.com/MeTheHan/telecloud/releases"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-5 py-3 min-h-[44px] rounded-2xl bg-gradient-to-r from-sky-500 to-indigo-500 hover:from-sky-400 hover:to-indigo-400 text-white text-sm font-bold shadow-lg shadow-sky-500/25 transition-all"
            >
              <Download className="w-4 h-4" />
              <span>{t('vdrive.webDownloadBtn', locale)}</span>
            </motion.a>

            {isLocalOrigin && onRetryLocal && (
              <motion.button
                type="button"
                whileTap={{ scale: 0.96 }}
                onClick={onRetryLocal}
                className="inline-flex items-center gap-2 px-4 py-3 min-h-[44px] rounded-2xl bg-white/10 hover:bg-white/15 border border-white/15 text-sm font-semibold text-white transition-colors cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" />
                <span>{t('vdrive.retry', locale)}</span>
              </motion.button>
            )}
          </div>
        </div>

        {/* 3 Visual Steps */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          {steps.map((s) => (
            <div
              key={s.title}
              className="rounded-2xl bg-white/95 dark:bg-slate-900/70 border border-slate-200/80 dark:border-white/10 p-4 space-y-2.5 shadow-sm"
            >
              <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200/70 dark:border-white/10 flex items-center justify-center">
                {s.icon}
              </div>
              <h2 className="font-bold text-sm text-slate-900 dark:text-white">{s.title}</h2>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">{s.desc}</p>
            </div>
          ))}
        </div>

        {/* Browser sandbox info */}
        <div className="rounded-2xl bg-slate-100/80 dark:bg-white/[0.04] border border-slate-200/80 dark:border-white/10 px-4 py-3 text-xs text-slate-600 dark:text-slate-400">
          {t('vdrive.webBrowserNote', locale)}
        </div>
      </motion.div>
    </div>
  );
}
