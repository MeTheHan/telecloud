import type { Locale } from '../types/drive';

export interface PresetTag {
  id: string;
  labelTr: string;
  labelEn: string;
  labelJa: string;
  dot: string;
  pill: string;
}

export const PRESET_TAGS: PresetTag[] = [
  {
    id: 'work',
    labelTr: 'İş',
    labelEn: 'Work',
    labelJa: '仕事',
    dot: 'bg-sky-400',
    pill: 'bg-sky-500/15 text-sky-600 dark:text-sky-300 border-sky-500/30',
  },
  {
    id: 'personal',
    labelTr: 'Kişisel',
    labelEn: 'Personal',
    labelJa: '個人',
    dot: 'bg-purple-400',
    pill: 'bg-purple-500/15 text-purple-600 dark:text-purple-300 border-purple-500/30',
  },
  {
    id: 'important',
    labelTr: 'Önemli',
    labelEn: 'Important',
    labelJa: '重要',
    dot: 'bg-rose-400',
    pill: 'bg-rose-500/15 text-rose-600 dark:text-rose-300 border-rose-500/30',
  },
  {
    id: 'study',
    labelTr: 'Okul',
    labelEn: 'Study',
    labelJa: '学習',
    dot: 'bg-amber-400',
    pill: 'bg-amber-500/15 text-amber-600 dark:text-amber-300 border-amber-500/30',
  },
  {
    id: 'finance',
    labelTr: 'Finans',
    labelEn: 'Finance',
    labelJa: '金融',
    dot: 'bg-emerald-400',
    pill: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border-emerald-500/30',
  },
  {
    id: 'archive',
    labelTr: 'Arşiv',
    labelEn: 'Archive',
    labelJa: 'アーカイブ',
    dot: 'bg-slate-400',
    pill: 'bg-slate-500/15 text-slate-600 dark:text-slate-300 border-slate-500/30',
  },
];

export function getTagDisplay(tagId: string, locale: Locale): { label: string; dot: string; pill: string } {
  const preset = PRESET_TAGS.find((p) => p.id === tagId);
  if (preset) {
    return {
      label: locale === 'tr' ? preset.labelTr : locale === 'ja' ? preset.labelJa : preset.labelEn,
      dot: preset.dot,
      pill: preset.pill,
    };
  }
  return {
    label: tagId,
    dot: 'bg-indigo-400',
    pill: 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 border-indigo-500/30',
  };
}
