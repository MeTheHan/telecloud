import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowDownCircle,
  ArrowUpCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Pause,
  Play,
  X,
} from 'lucide-react';
import { useDriveStore } from '../store/useDriveStore';
import { t } from '../lib/i18n';
import { TG_SPRING, TG_SPRING_SOFT } from '../lib/motion';

export function TransferDrawer() {
  const {
    locale,
    transfers,
    pauseTransfer,
    resumeTransfer,
    cancelTransfer,
    clearFinishedTransfers,
  } = useDriveStore();
  const [collapsed, setCollapsed] = useState(false);

  const activeCount = transfers.filter(
    (j) => j.status === 'running' || j.status === 'queued' || j.status === 'flood_wait',
  ).length;

  return (
    <AnimatePresence>
      {transfers.length > 0 && (
        <motion.div
          initial={{ opacity: 0, y: 28, scale: 0.94 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 24, scale: 0.94 }}
          transition={TG_SPRING}
          className="fixed bottom-[152px] md:bottom-5 right-3 sm:right-5 z-40 w-[calc(100vw-1.5rem)] max-w-sm rounded-3xl tg-glass border border-slate-200/80 dark:border-white/10 shadow-2xl overflow-hidden"
        >
          <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200/60 dark:border-white/10">
            <button
              type="button"
              onClick={() => setCollapsed(!collapsed)}
              className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-100 cursor-pointer"
            >
              {activeCount > 0 && (
                <span className="w-2 h-2 rounded-full bg-sky-500 animate-pulse" />
              )}
              <span>
                {t('transfer.title', locale)} ({activeCount > 0 ? activeCount : transfers.length})
              </span>
              {collapsed ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>
            <motion.button
              type="button"
              whileTap={{ scale: 0.88 }}
              onClick={clearFinishedTransfers}
              className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
              aria-label="Clear finished transfers"
            >
              <X className="w-4 h-4" />
            </motion.button>
          </div>

          <AnimatePresence initial={false}>
            {!collapsed && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={TG_SPRING_SOFT}
                className="max-h-64 overflow-y-auto divide-y divide-slate-200/50 dark:divide-white/5"
              >
                {transfers.map((job) => {
                  const pct =
                    job.totalBytes > 0
                      ? Math.min(100, Math.round((job.transferredBytes / job.totalBytes) * 100))
                      : job.status === 'completed'
                        ? 100
                        : 0;
                  return (
                    <motion.div
                      key={job.id}
                      layout
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      className="px-4 py-3 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          {job.status === 'completed' ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                          ) : job.status === 'failed' ? (
                            <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0" />
                          ) : job.direction === 'upload' ? (
                            <ArrowUpCircle className="w-4 h-4 text-sky-500 shrink-0" />
                          ) : (
                            <ArrowDownCircle className="w-4 h-4 text-indigo-500 shrink-0" />
                          )}
                          <span className="truncate font-semibold text-slate-800 dark:text-slate-100">
                            {job.name}
                          </span>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          {job.status === 'running' && (
                            <motion.button
                              type="button"
                              whileTap={{ scale: 0.85 }}
                              onClick={() => pauseTransfer(job.id)}
                              className="p-1.5 rounded-lg hover:bg-slate-200/70 dark:hover:bg-white/10 cursor-pointer"
                              aria-label="Pause"
                            >
                              <Pause className="w-3.5 h-3.5" />
                            </motion.button>
                          )}
                          {job.status === 'paused' && (
                            <motion.button
                              type="button"
                              whileTap={{ scale: 0.85 }}
                              onClick={() => resumeTransfer(job.id)}
                              className="p-1.5 rounded-lg hover:bg-slate-200/70 dark:hover:bg-white/10 cursor-pointer"
                              aria-label="Resume"
                            >
                              <Play className="w-3.5 h-3.5" />
                            </motion.button>
                          )}
                          {(job.status === 'running' ||
                            job.status === 'paused' ||
                            job.status === 'queued' ||
                            job.status === 'flood_wait') && (
                            <motion.button
                              type="button"
                              whileTap={{ scale: 0.85 }}
                              onClick={() => cancelTransfer(job.id)}
                              className="p-1.5 rounded-lg hover:bg-rose-500/10 text-rose-500 cursor-pointer"
                              aria-label="Cancel"
                            >
                              <X className="w-3.5 h-3.5" />
                            </motion.button>
                          )}
                        </div>
                      </div>

                      <div className="mt-2 h-1.5 w-full rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden">
                        <motion.div
                          initial={{ width: 0 }}
                          animate={{ width: `${pct}%` }}
                          transition={{ duration: 0.25, ease: 'easeOut' }}
                          className={`h-full rounded-full ${
                            job.status === 'failed'
                              ? 'bg-rose-500'
                              : job.status === 'completed'
                                ? 'bg-emerald-500'
                                : 'bg-gradient-to-r from-sky-500 to-indigo-500'
                          }`}
                        />
                      </div>

                      <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                        <span>
                          {job.status === 'flood_wait'
                            ? t('transfer.floodWait', locale, { seconds: job.retryAfterSeconds ?? 1 })
                            : job.status === 'completed'
                              ? t('transfer.completed', locale)
                              : job.status === 'paused'
                                ? t('transfer.paused', locale)
                                : job.status === 'failed'
                                  ? job.error ?? t('transfer.failed', locale)
                                  : job.direction === 'upload'
                                    ? t('transfer.uploading', locale)
                                    : t('transfer.downloading', locale)}
                        </span>
                        <span className="font-semibold tabular-nums">{pct}%</span>
                      </div>
                    </motion.div>
                  );
                })}
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
