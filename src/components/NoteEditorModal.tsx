import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { FileCode2, Loader2, Save, X } from 'lucide-react';
import { useDriveStore } from '../store/useDriveStore';
import { t } from '../lib/i18n';
import { backdropVariants, modalVariants } from '../lib/motion';

export interface NoteEditorTarget {
  itemId?: string;
  initialName: string;
  initialContent: string;
}

interface NoteEditorModalProps {
  target: NoteEditorTarget | null;
  onClose: () => void;
}

function renderMarkdownPreview(md: string): React.ReactNode {
  const lines = md.split(/\r?\n/);
  return (
    <div className="space-y-2 text-sm text-slate-800 dark:text-slate-200 leading-relaxed">
      {lines.map((line, i) => {
        if (line.startsWith('### ')) {
          return (
            <h3 key={i} className="text-base font-bold text-slate-900 dark:text-white pt-1">
              {line.slice(4)}
            </h3>
          );
        }
        if (line.startsWith('## ')) {
          return (
            <h2 key={i} className="text-lg font-bold text-slate-900 dark:text-white pt-1">
              {line.slice(3)}
            </h2>
          );
        }
        if (line.startsWith('# ')) {
          return (
            <h1 key={i} className="text-xl font-extrabold text-slate-900 dark:text-white pt-1">
              {line.slice(2)}
            </h1>
          );
        }
        if (line.startsWith('- ') || line.startsWith('* ')) {
          return (
            <div key={i} className="flex items-start gap-2 pl-2">
              <span className="text-sky-500 mt-0.5">•</span>
              <span>{line.slice(2)}</span>
            </div>
          );
        }
        if (line.startsWith('> ')) {
          return (
            <blockquote
              key={i}
              className="border-l-2 border-sky-500 pl-3 italic text-slate-600 dark:text-slate-400"
            >
              {line.slice(2)}
            </blockquote>
          );
        }
        if (!line.trim()) return <div key={i} className="h-2" />;
        return <p key={i}>{line}</p>;
      })}
    </div>
  );
}

export function NoteEditorModal({ target, onClose }: NoteEditorModalProps) {
  const { locale, saveTextFile, showToast } = useDriveStore();
  const [name, setName] = useState('');
  const [content, setContent] = useState('');
  const [mode, setMode] = useState<'edit' | 'split' | 'preview'>('split');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (target) {
      setName(target.initialName);
      setContent(target.initialContent);
      setMode(target.initialName.toLowerCase().endsWith('.md') ? 'split' : 'edit');
    }
  }, [target]);

  const handleSave = async () => {
    if (!target || saving) return;
    setSaving(true);
    try {
      const finalName = name.trim() || 'not.md';
      await saveTextFile({ itemId: target.itemId, name: finalName, content });
      showToast(t('note.savedToast', locale, { name: finalName }));
      onClose();
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  useEffect(() => {
    if (!target) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void handleSave();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const isMarkdown = name.trim().toLowerCase().endsWith('.md');

  return (
    <AnimatePresence>
      {target && (
        <motion.div
          variants={backdropVariants}
          initial="hidden"
          animate="visible"
          exit="exit"
          onClick={onClose}
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-md flex items-center justify-center p-3 sm:p-6"
        >
          <motion.div
            role="dialog"
            aria-label={target.itemId ? t('note.editTitle', locale) : t('note.newTitle', locale)}
            variants={modalVariants}
            initial="hidden"
            animate="visible"
            exit="exit"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-4xl h-[82dvh] rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-white/12 shadow-2xl flex flex-col overflow-hidden"
          >
            {/* Header */}
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-5 py-3.5 border-b border-slate-200/80 dark:border-white/10">
              <div className="flex items-center gap-2.5 flex-1 min-w-[200px]">
                <FileCode2 className="w-5 h-5 text-sky-500 shrink-0" />
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={t('note.filenamePlaceholder', locale)}
                  className="flex-1 min-w-0 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-white/10 text-sm font-semibold text-slate-900 dark:text-white outline-none focus:border-sky-500"
                />
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {isMarkdown && (
                  <div className="hidden sm:inline-flex p-0.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-xs font-semibold">
                    {(['edit', 'split', 'preview'] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setMode(m)}
                        className={`px-2.5 py-1 rounded-lg cursor-pointer transition ${
                          mode === m
                            ? 'bg-white dark:bg-slate-800 text-sky-600 dark:text-sky-300 shadow-sm'
                            : 'text-slate-500'
                        }`}
                      >
                        {t(
                          m === 'edit'
                            ? 'note.tabEdit'
                            : m === 'split'
                              ? 'note.tabSplit'
                              : 'note.tabPreview',
                          locale,
                        )}
                      </button>
                    ))}
                  </div>
                )}

                <motion.button
                  type="button"
                  disabled={saving}
                  whileTap={{ scale: 0.96 }}
                  onClick={() => void handleSave()}
                  className="flex items-center gap-1.5 px-4 py-2 min-h-[40px] rounded-xl bg-gradient-to-r from-sky-500 to-indigo-500 hover:from-sky-400 hover:to-indigo-400 text-white text-xs font-semibold shadow-md shadow-sky-500/20 disabled:opacity-50 cursor-pointer"
                >
                  {saving ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Save className="w-4 h-4" />
                  )}
                  <span>{t('drive.save', locale)}</span>
                </motion.button>

                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close"
                  className="p-2 min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Editor / Preview body */}
            <div className="flex-1 flex overflow-hidden">
              {(mode === 'edit' || mode === 'split' || !isMarkdown) && (
                <textarea
                  autoFocus
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  placeholder={t('note.contentPlaceholder', locale)}
                  className="flex-1 w-full h-full p-5 bg-transparent text-sm font-mono text-slate-900 dark:text-slate-100 placeholder:text-slate-400 outline-none resize-none leading-relaxed"
                />
              )}
              {isMarkdown && (mode === 'split' || mode === 'preview') && (
                <div
                  className={`flex-1 h-full overflow-y-auto p-5 bg-slate-50/70 dark:bg-slate-950/40 ${
                    mode === 'split' ? 'hidden sm:block border-l border-slate-200/80 dark:border-white/10' : ''
                  }`}
                >
                  {renderMarkdownPreview(content)}
                </div>
              )}
            </div>

            {/* Footer status */}
            <div className="px-5 py-2 border-t border-slate-200/80 dark:border-white/10 text-[11px] text-slate-400 flex items-center justify-between">
              <span>
                {content.split(/\r?\n/).length} lines · {content.length} chars
              </span>
              <span>Ctrl+S</span>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
