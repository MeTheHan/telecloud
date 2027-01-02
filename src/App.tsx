import { useEffect } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import { useDriveStore } from './store/useDriveStore';
import { t } from './lib/i18n';
import { AuthScreen } from './components/AuthScreen';
import { DriveLayout } from './components/DriveLayout';
import { TG_EASE, TG_SPRING } from './lib/motion';

export default function App() {
  const { authStep, isRestoringSession, theme, locale, setOnline, restoreSession } =
    useDriveStore();

  useEffect(() => {
    document.title = t('app.pageTitle', locale);
    document.documentElement.lang = locale;
  }, [locale]);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [theme]);

  useEffect(() => {
    const handleOnline = () => setOnline(true);
    const handleOffline = () => setOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    void restoreSession();
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [setOnline, restoreSession]);

  return (
    <MotionConfig reducedMotion="user">
      <AnimatePresence mode="wait">
        {isRestoringSession && authStep !== 'authenticated' ? (
          <motion.div
            key="splash"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="h-[100dvh] flex flex-col items-center justify-center gap-3 bg-slate-50 dark:bg-[#0b1120]"
          >
            <motion.img
              src="/pwa-192x192.png"
              alt="TeleCloud"
              initial={{ scale: 0.85 }}
              animate={{ scale: 1 }}
              transition={TG_SPRING}
              className="w-16 h-16 rounded-2xl shadow-xl shadow-sky-500/25"
            />
          </motion.div>
        ) : authStep === 'authenticated' ? (
          <motion.div
            key="drive"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.22, ease: TG_EASE }}
          >
            <DriveLayout />
          </motion.div>
        ) : (
          <motion.div
            key="auth"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.22, ease: TG_EASE }}
          >
            <AuthScreen />
          </motion.div>
        )}
      </AnimatePresence>
    </MotionConfig>
  );
}
