/**
 * v0.7 Racha Cuervo — motor de estadísticas de lectura.
 *
 * Todo sale del historial real del lector (tabla `reading_progress`):
 * cada fila es un tomo que abrió alguna vez, con `updated_at` como última
 * actividad. No se inventan lecturas ni tiempo.
 */
import type { ReadingProgressRow } from './profile';

/** Meta semanal de tomos leídos (lunes a domingo). */
export const WEEKLY_GOAL = 5;

/** Días que muestra el mapa de calor (26 semanas ≈ 6 meses). */
export const HEATMAP_WEEKS = 26;

export interface HeatmapCell {
  /** YYYY-MM-DD en hora local. */
  day: string;
  count: number;
  /** 0 = fuera de rango, se pinta vacío. */
  inRange: boolean;
}

export interface ReadingStats {
  /** Tomos que abrió alguna vez. */
  chaptersStarted: number;
  /** Tomos terminados o marcados como leídos. */
  chaptersRead: number;
  /** Series distintas con al menos un tomo leído. */
  comicsRead: number;
  /** Días distintos con actividad de lectura. */
  activeDays: number;
  currentStreak: number;
  bestStreak: number;
  lastActivityDay: string | null;
  /** Tomos leídos esta semana (lunes a domingo). */
  weeklyReads: number;
  heatmap: HeatmapCell[];
  xp: number;
  level: number;
  levelTitle: string;
  xpInLevel: number;
  xpForNext: number;
  levelProgressPct: number;
}

/* ── Fechas locales ─────────────────────────────────────────────────────── */

const pad2 = (n: number): string => String(n).padStart(2, '0');

/** Clave YYYY-MM-DD en la hora local del navegador (Colombia). */
export const dayKey = (date: Date): string =>
  `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;

/** Lunes de la semana a la que pertenece una fecha. */
export const startOfWeek = (date: Date): Date => {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const diff = (d.getDay() + 6) % 7; // lunes = 0
  d.setDate(d.getDate() - diff);
  return d;
};

const daysBetween = (a: string, b: string): number => {
  const [ay, am, ad] = a.split('-').map(Number);
  const [by, bm, bd] = b.split('-').map(Number);
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86_400_000);
};

/** Racha actual y récord a partir de días (YYYY-MM-DD) con actividad. */
export const streaksFromDayKeys = (
  dayKeys: string[],
): { currentStreak: number; bestStreak: number } => {
  const keys = [...new Set(dayKeys)].sort();
  const today = dayKey(new Date());

  let currentStreak = 0;
  if (keys.length > 0) {
    const last = keys[keys.length - 1];
    if (daysBetween(last, today) <= 1) {
      currentStreak = 1;
      let cursor = last;
      for (let i = keys.length - 2; i >= 0; i -= 1) {
        if (daysBetween(keys[i], cursor) === 1) {
          currentStreak += 1;
          cursor = keys[i];
        } else {
          break;
        }
      }
    }
  }

  let bestStreak = 0;
  let run = 0;
  let prev: string | null = null;
  for (const key of keys) {
    run = prev && daysBetween(prev, key) === 1 ? run + 1 : 1;
    bestStreak = Math.max(bestStreak, run);
    prev = key;
  }

  return { currentStreak, bestStreak };
};

/** Mapa de calor de las últimas HEATMAP_WEEKS semanas desde un conteo por día. */
export const buildHeatmap = (counts: Map<string, number>): HeatmapCell[] => {
  const today = dayKey(new Date());
  const start = startOfWeek(new Date());
  start.setDate(start.getDate() - (HEATMAP_WEEKS - 1) * 7);
  const cells: HeatmapCell[] = [];
  for (let i = 0; i < HEATMAP_WEEKS * 7; i += 1) {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    const key = dayKey(d);
    cells.push({ day: key, count: counts.get(key) ?? 0, inRange: key <= today });
  }
  return cells;
};

/* ── Niveles y títulos ──────────────────────────────────────────────────── */

interface LevelTier {
  /** XP mínima para entrar al nivel. */
  min: number;
  title: string;
}

/** Escalera de niveles: cada tramo se siente como subir de categoría. */
export const LEVEL_TIERS: LevelTier[] = [
  { min: 0, title: 'Aprendiz del Cuervo' },
  { min: 250, title: 'Lector de Viñetas' },
  { min: 750, title: 'Ratoncito de Bóveda' },
  { min: 1500, title: 'Coleccionista' },
  { min: 3000, title: 'Cazador de Tomos' },
  { min: 5000, title: 'Guardián del Corral' },
  { min: 8000, title: 'Crítico de la Bandada' },
  { min: 12000, title: 'Leyenda del Cuervo' },
  { min: 18000, title: 'Cuervo Eterno' },
];

export const levelFromXp = (xp: number): number => {
  let level = 1;
  for (let i = 0; i < LEVEL_TIERS.length; i += 1) {
    if (xp >= LEVEL_TIERS[i].min) level = i + 1;
  }
  return level;
};

/* ── Cálculo principal ──────────────────────────────────────────────────── */

const isRead = (row: ReadingProgressRow): boolean =>
  row.completed === true || row.reading_status === 'leido';

/**
 * XP real: leer paga más que guardar, y la constancia paga aparte.
 * (Tomos leídos × 12) + (tomos abiertos × 3) + (días activos × 6)
 * + favoritos × 10 + listas × 20 + bonus de racha (racha actual × 5, tope 100).
 */
export const xpFromReading = (args: {
  chaptersRead: number;
  chaptersStarted: number;
  activeDays: number;
  favorites: number;
  lists: number;
  currentStreak: number;
}): number => {
  const streakBonus = Math.min(100, args.currentStreak * 5);
  return (
    args.chaptersRead * 12 +
    args.chaptersStarted * 3 +
    args.activeDays * 6 +
    args.favorites * 10 +
    args.lists * 20 +
    streakBonus
  );
};

export const computeReadingStats = (
  progress: ReadingProgressRow[],
  favorites = 0,
  lists = 0,
): ReadingStats => {
  // Actividad por día: cuántos tomos distintos se tocaron ese día.
  const activity = new Map<string, Set<string>>();
  const readDays = new Map<string, Set<string>>();

  let chaptersRead = 0;
  const comicsReadSet = new Set<string>();

  for (const row of progress) {
    if (!row.updated_at) continue;
    const date = new Date(row.updated_at);
    if (Number.isNaN(date.getTime())) continue;
    const key = dayKey(date);

    const touched = activity.get(key) ?? new Set<string>();
    touched.add(row.chapter_id || row.id);
    activity.set(key, touched);

    if (isRead(row)) {
      chaptersRead += 1;
      if (row.comic_id) comicsReadSet.add(row.comic_id);
      const readSet = readDays.get(key) ?? new Set<string>();
      readSet.add(row.chapter_id || row.id);
      readDays.set(key, readSet);
    }
  }

  const activeDayKeys = [...activity.keys()].sort();

  // Racha actual y récord (helper compartido con los perfiles públicos).
  const { currentStreak, bestStreak } = streaksFromDayKeys(activeDayKeys);

  // Meta semanal: tomos leídos desde el lunes.
  const weekStart = dayKey(startOfWeek(new Date()));
  let weeklyReads = 0;
  for (const [key, set] of readDays) {
    if (daysBetween(weekStart, key) >= 0 && daysBetween(weekStart, key) < 7) {
      weeklyReads += set.size;
    }
  }

  // Mapa de calor: últimas HEATMAP_WEEKS semanas, empezando en lunes.
  const dayCounts = new Map<string, number>();
  for (const [key, set] of activity) dayCounts.set(key, set.size);
  const heatmap = buildHeatmap(dayCounts);

  const xp = xpFromReading({
    chaptersRead,
    chaptersStarted: progress.length,
    activeDays: activeDayKeys.length,
    favorites,
    lists,
    currentStreak,
  });

  const level = levelFromXp(xp);
  const currentTier = LEVEL_TIERS[level - 1];
  const nextTier = LEVEL_TIERS[level];
  const xpInLevel = xp - currentTier.min;
  const xpForNext = nextTier ? nextTier.min - currentTier.min : 0;
  const levelProgressPct = nextTier
    ? Math.min(100, Math.round((xpInLevel / xpForNext) * 100))
    : 100;

  return {
    chaptersStarted: progress.length,
    chaptersRead,
    comicsRead: comicsReadSet.size,
    activeDays: activeDayKeys.length,
    currentStreak,
    bestStreak,
    lastActivityDay: activeDayKeys.length ? activeDayKeys[activeDayKeys.length - 1] : null,
    weeklyReads,
    heatmap,
    xp,
    level,
    levelTitle: currentTier.title,
    xpInLevel,
    xpForNext,
    levelProgressPct,
  };
};
