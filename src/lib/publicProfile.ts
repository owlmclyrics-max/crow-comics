/**
 * v0.12.1 — Perfil público: estadísticas y feed.
 *
 * La tabla `reading_progress` es privada (RLS), así que los datos de otro
 * lector llegan por RPCs SECURITY DEFINER que respetan su privacidad
 * (ver add-public-profile-feed.sql).
 */
import { supabase, isSupabaseConfigured } from './supabase';
import {
  buildHeatmap,
  levelFromXp,
  LEVEL_TIERS,
  streaksFromDayKeys,
  xpFromReading,
  type HeatmapCell,
} from './readingStats';

export interface PublicDayCount {
  day: string;
  count: number;
}

export interface PublicRecentRead {
  comicId: string;
  chapterNumber: number;
  updatedAt: string;
}

export interface PublicReadingStats {
  allowed: boolean;
  chaptersRead: number;
  chaptersStarted: number;
  comicsRead: number;
  days: PublicDayCount[];
  recent: PublicRecentRead[];
}

export interface PublicList {
  id: string;
  name: string;
  description: string | null;
  createdAt: string;
  comicIds: string[];
}

const EMPTY_STATS: PublicReadingStats = {
  allowed: false,
  chaptersRead: 0,
  chaptersStarted: 0,
  comicsRead: 0,
  days: [],
  recent: [],
};

export const fetchPublicReadingStats = async (
  userId: string,
): Promise<PublicReadingStats> => {
  if (!isSupabaseConfigured || !supabase) return EMPTY_STATS;
  const { data, error } = await supabase.rpc('get_public_reading_stats', {
    p_user_id: userId,
  });
  // Si el SQL todavía no se corrió, el perfil sigue funcionando sin stats.
  if (error || !data) return EMPTY_STATS;
  const raw = data as {
    allowed?: boolean;
    chapters_read?: number;
    chapters_started?: number;
    comics_read?: number;
    days?: { day: string; count: number }[];
    recent?: { comic_id: string; chapter_number: number; updated_at: string }[];
  };
  return {
    allowed: Boolean(raw.allowed),
    chaptersRead: Number(raw.chapters_read ?? 0),
    chaptersStarted: Number(raw.chapters_started ?? 0),
    comicsRead: Number(raw.comics_read ?? 0),
    days: Array.isArray(raw.days) ? raw.days : [],
    recent: Array.isArray(raw.recent)
      ? raw.recent.map((r) => ({
          comicId: r.comic_id,
          chapterNumber: r.chapter_number,
          updatedAt: r.updated_at,
        }))
      : [],
  };
};

export const fetchPublicLists = async (userId: string): Promise<PublicList[]> => {
  if (!isSupabaseConfigured || !supabase) return [];
  const { data, error } = await supabase.rpc('get_public_lists', {
    p_user_id: userId,
  });
  if (error || !data) return [];
  const raw = data as {
    id: string;
    name: string;
    description: string | null;
    created_at: string;
    comic_ids: string[];
  }[];
  return (raw ?? []).map((l) => ({
    id: l.id,
    name: l.name,
    description: l.description,
    createdAt: l.created_at,
    comicIds: Array.isArray(l.comic_ids) ? l.comic_ids : [],
  }));
};

/** Presentación de las stats públicas (nivel, XP y mapa de calor). */
export interface PublicStatsView {
  chaptersRead: number;
  comicsRead: number;
  activeDays: number;
  currentStreak: number;
  bestStreak: number;
  xp: number;
  level: number;
  levelTitle: string;
  xpInLevel: number;
  xpForNext: number;
  levelProgressPct: number;
  heatmap: HeatmapCell[];
}

export const buildPublicStatsView = (
  stats: PublicReadingStats,
  favorites = 0,
  lists = 0,
): PublicStatsView => {
  const dayKeys = stats.days.map((d) => d.day);
  const { currentStreak, bestStreak } = streaksFromDayKeys(dayKeys);
  const xp = xpFromReading({
    chaptersRead: stats.chaptersRead,
    chaptersStarted: stats.chaptersStarted,
    activeDays: dayKeys.length,
    favorites,
    lists,
    currentStreak,
  });
  const level = levelFromXp(xp);
  const currentTier = LEVEL_TIERS[level - 1];
  const nextTier = LEVEL_TIERS[level];
  const xpInLevel = xp - currentTier.min;
  const xpForNext = nextTier ? nextTier.min - currentTier.min : 0;

  const counts = new Map(stats.days.map((d) => [d.day, d.count]));

  return {
    chaptersRead: stats.chaptersRead,
    comicsRead: stats.comicsRead,
    activeDays: dayKeys.length,
    currentStreak,
    bestStreak,
    xp,
    level,
    levelTitle: currentTier.title,
    xpInLevel,
    xpForNext,
    levelProgressPct: nextTier
      ? Math.min(100, Math.round((xpInLevel / xpForNext) * 100))
      : 100,
    heatmap: buildHeatmap(counts),
  };
};
