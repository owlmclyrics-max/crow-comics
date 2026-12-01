/**
 * Programación de capítulos (v0.11.19).
 *
 * Un capítulo con `schedule_date` en el futuro NO está publicado todavía:
 * no debe aparecer en el catálogo, el hero, las notificaciones ni en su
 * página de lectura. Se hace visible solo cuando llega la hora (GMT-5
 * guardada como UTC en la base).
 */
import type { Chapter } from '../types/comic';

type WithSchedule = Pick<Chapter, 'schedule_date'>;

/** Momento de publicación en ms, o null si no está programado. */
export const chapterReleaseTime = (chapter: WithSchedule): number | null => {
  if (!chapter.schedule_date) return null;
  const t = new Date(chapter.schedule_date).getTime();
  return Number.isNaN(t) ? null : t;
};

/** ¿Ya se puede ver? (sin fecha = publicado). */
export const isChapterReleased = (chapter: WithSchedule, now = Date.now()): boolean => {
  const t = chapterReleaseTime(chapter);
  return t === null || t <= now;
};

/** ¿Está programado para el futuro? */
export const isChapterScheduled = (chapter: WithSchedule, now = Date.now()): boolean => {
  const t = chapterReleaseTime(chapter);
  return t !== null && t > now;
};

/** Filtra los capítulos que todavía no salieron. */
export const releasedChapters = <T extends WithSchedule>(
  chapters: T[] | undefined,
  now = Date.now(),
): T[] => (chapters ?? []).filter((chapter) => isChapterReleased(chapter, now));
