import type { Transition, Variants } from 'framer-motion';

export const TG_EASE = [0.22, 1, 0.36, 1] as const;

export const TG_SPRING: Transition = {
  type: 'spring',
  stiffness: 420,
  damping: 32,
  mass: 0.8,
};

export const TG_SPRING_SOFT: Transition = {
  type: 'spring',
  stiffness: 310,
  damping: 29,
  mass: 0.9,
};

export const TG_SPRING_BOUNCY: Transition = {
  type: 'spring',
  stiffness: 500,
  damping: 22,
};

export const backdropVariants: Variants = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: { duration: 0.2, ease: 'easeOut' } },
  exit: { opacity: 0, transition: { duration: 0.16, ease: 'easeIn' } },
};

export const modalVariants: Variants = {
  hidden: { opacity: 0, scale: 0.93, y: 14 },
  visible: {
    opacity: 1,
    scale: 1,
    y: 0,
    transition: TG_SPRING,
  },
  exit: {
    opacity: 0,
    scale: 0.95,
    y: 10,
    transition: { duration: 0.15, ease: 'easeIn' },
  },
};

export const sheetVariants: Variants = {
  hidden: { opacity: 0, y: 40, scale: 0.97 },
  visible: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: TG_SPRING,
  },
  exit: {
    opacity: 0,
    y: 36,
    scale: 0.98,
    transition: { duration: 0.16, ease: 'easeIn' },
  },
};

export const itemVariants: Variants = {
  hidden: { opacity: 0, y: 12, scale: 0.97 },
  visible: (index: number) => ({
    opacity: 1,
    y: 0,
    scale: 1,
    transition: {
      ...TG_SPRING_SOFT,
      delay: Math.min(index * 0.028, 0.22),
    },
  }),
  exit: {
    opacity: 0,
    scale: 0.94,
    transition: { duration: 0.14 },
  },
};
