import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Heart,
  MessageCircle,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  UserPlus,
  Sparkles,
  Flame,
  CalendarDays,
  Layers,
  BookOpen,
  ListVideo,
  Lock,
  History,
  Clock,
} from 'lucide-react';
import type { Chapter, Comic, Profile } from '../types/comic';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { useComics } from '../context/ComicsContext';
import { useAuth } from '../context/AuthContext';
import { ComicCard } from './ComicCard';
import { UserBadges } from './UserBadges';
import { ReadingHeatmap } from './ReadingHeatmap';
import { proxyImageUrl } from '../lib/imageUrl';
import { fetchFollowState, presenceOf, toggleFollow, type FollowState } from '../lib/social';
import {
  buildPublicStatsView,
  fetchPublicLists,
  fetchPublicReadingStats,
  type PublicList,
  type PublicReadingStats,
} from '../lib/publicProfile';

interface PublicProfilePageProps {
  profileId: string;
  onBack: () => void;
  onSelectComic: (comic: Comic) => void;
  /** v0.12.1: abrir un tomo desde el feed de actividad. */
  onSelectChapter?: (chapter: Chapter, comic: Comic) => void;
  /** v0.10: abre el chat con este perfil. */
  onMessage?: (profileId: string) => void;
}

type PublicTab = 'favoritos' | 'listas' | 'actividad';

const EMPTY_STATS: PublicReadingStats = {
  allowed: false,
  chaptersRead: 0,
  chaptersStarted: 0,
  comicsRead: 0,
  days: [],
  recent: [],
};

/** "Hoy", "Ayer", "Hace 3 días" o fecha corta. */
const feedDateLabel = (iso: string): string => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const diff = Math.round((startToday - new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()) / 86_400_000);
  if (diff === 0) return 'Hoy';
  if (diff === 1) return 'Ayer';
  if (diff > 1 && diff < 7) return `Hace ${diff} días`;
  return date.toLocaleDateString('es', { day: 'numeric', month: 'short', year: 'numeric' });
};

/**
 * Perfil PÚBLICO de otro usuario (se abre desde el buscador de personas).
 * v0.12.1: mismo encabezado "bonito" que el perfil propio (nivel, racha,
 * mapa de calor y estadísticas reales) y un feed con lo que el lector hizo
 * público: favoritos, listas y actividad reciente. Todo respeta su
 * privacidad (profile_public / show_activity / show_favorites).
 */
export const PublicProfilePage: React.FC<PublicProfilePageProps> = ({
  profileId,
  onBack,
  onSelectComic,
  onSelectChapter,
  onMessage,
}) => {
  const { comics } = useComics();
  const { user } = useAuth();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [favoriteIds, setFavoriteIds] = useState<string[] | null>(null);
  const [publicStats, setPublicStats] = useState<PublicReadingStats>(EMPTY_STATS);
  const [publicLists, setPublicLists] = useState<PublicList[]>([]);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [activeTab, setActiveTab] = useState<PublicTab>('favoritos');
  // v0.10: red social — seguir + presencia
  const [followState, setFollowState] = useState<FollowState | null>(null);
  const [followBusy, setFollowBusy] = useState(false);
  const [presence, setPresence] = useState<{ online: boolean; label: string }>({ online: false, label: '' });

  const isMe = user?.id === profileId;
  const isLogged = Boolean(user);

  // Refresco de presencia cada 45s mientras el perfil está abierto.
  useEffect(() => {
    const timer = window.setInterval(() => {
      setPresence(presenceOf(profile?.last_seen_at ?? null));
    }, 45_000);
    return () => window.clearInterval(timer);
  }, [profile?.last_seen_at]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setNotFound(false);
    setFavoriteIds(null);
    setFollowState(null);
    setPublicStats(EMPTY_STATS);
    setPublicLists([]);
    setActiveTab('favoritos');

    const run = async () => {
      try {
        if (!isSupabaseConfigured || !supabase) throw new Error('supabase');

        const { data: profileData, error: profileError } = await supabase
          .from('profiles')
          .select('*')
          .eq('id', profileId)
          .single();
        if (profileError || !profileData) throw new Error('perfil no encontrado');
        if (cancelled) return;
        setProfile(profileData as Profile);
        setPresence(presenceOf((profileData as Profile).last_seen_at ?? null));

        // Favoritos del usuario, respetando sus ajustes de privacidad.
        const { data: favData } = await supabase.rpc('get_public_favorites', {
          p_user_id: profileId,
        });

        // v0.12.1: estadísticas y listas públicas (RPCs con privacidad).
        const stats = await fetchPublicReadingStats(profileId);
        const lists = await fetchPublicLists(profileId);

        if (cancelled) return;
        // jsonb: '[]' con ids, o null si el usuario los ocultó.
        setFavoriteIds(Array.isArray(favData) ? (favData as string[]) : null);
        setPublicStats(stats);
        setPublicLists(lists);

        // v0.10: estado de seguimiento + contadores.
        try {
          const state = await fetchFollowState(profileId, user?.id ?? null);
          if (!cancelled) setFollowState(state);
        } catch {
          // sin follows la UI queda sin contadores, no rompe el perfil
        }
      } catch {
        if (!cancelled) setNotFound(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void run();
    return () => { cancelled = true; };
  }, [profileId]);

  const favoriteComics = useMemo(
    () =>
      (favoriteIds ?? [])
        .map((id) => comics.find((comic) => comic.id === id))
        .filter((comic): comic is Comic => Boolean(comic)),
    [favoriteIds, comics],
  );

  const comicById = useMemo(() => {
    const map = new Map<string, Comic>();
    for (const comic of comics) map.set(comic.id, comic);
    return map;
  }, [comics]);

  const statsView = useMemo(
    () =>
      buildPublicStatsView(
        publicStats,
        favoriteIds?.length ?? 0,
        publicLists.length,
      ),
    [publicStats, favoriteIds, publicLists.length],
  );

  const openRecent = (comicId: string, chapterNumber: number) => {
    const comic = comicById.get(comicId);
    if (!comic) return;
    const chapter = (comic.chapters ?? []).find((c) => c.chapter_number === chapterNumber);
    if (chapter && onSelectChapter) onSelectChapter(chapter, comic);
    else onSelectComic(comic);
  };

  if (loading) {
    return (
      <div className="py-24 flex flex-col items-center justify-center space-y-3">
        <div className="w-10 h-10 border-4 border-accent border-t-transparent rounded-full animate-spin" />
        <p className="text-xs text-mute">Cargando perfil...</p>
      </div>
    );
  }

  if (notFound || !profile) {
    return (
      <div className="py-20 text-center rounded-3xl bg-surface/40 border border-line p-8 space-y-4">
        <ShieldAlert className="w-10 h-10 mx-auto text-faint" />
        <h3 className="text-base font-bold text-ink">Perfil no disponible</h3>
        <p className="text-xs text-mute max-w-sm mx-auto">
          Este perfil no existe o no es accesible en este momento.
        </p>
        <button
          onClick={onBack}
          className="text-xs text-accent font-semibold hover:underline"
        >
          Volver al inicio
        </button>
      </div>
    );
  }

  const memberSince = profile.created_at
    ? new Date(profile.created_at).toLocaleDateString('es-ES', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      })
    : null;

  const TabButton: React.FC<{ id: PublicTab; label: string; icon: React.ElementType }> = ({
    id,
    label,
    icon: Icon,
  }) => (
    <button
      type="button"
      onClick={() => setActiveTab(id)}
      className={`flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all ${
        activeTab === id
          ? 'bg-surface text-accent border border-accent/30 shadow-sm'
          : 'text-mute hover:text-ink hover:bg-surface/60 border border-transparent'
      }`}
    >
      <Icon className="w-3.5 h-3.5" />
      <span>{label}</span>
    </button>
  );

  return (
    <div className="space-y-6 animate-fade-in pb-16">
      {/* ================================================================ */}
      {/* ENCABEZADO "BONITO" — mismo lenguaje visual que Mi Perfil        */}
      {/* ================================================================ */}
      <section className="relative overflow-hidden rounded-[2rem] border border-accent/25 bg-bg shadow-2xl">
        {/* Banner decorativo */}
        <div className="relative h-32 sm:h-44">
          <div className="absolute inset-0 bg-gradient-to-r from-accent/15 via-bg to-bg" />
          <div
            className="absolute inset-0 opacity-70"
            style={{
              backgroundImage: 'radial-gradient(rgba(255,255,255,0.07) 1px, transparent 1px)',
              backgroundSize: '14px 14px',
            }}
          />
          <div className="absolute -top-24 right-16 w-96 h-48 bg-accent/15 blur-3xl rounded-full" />
          <img
            src={`${import.meta.env.BASE_URL}crow-emblem.png`}
            alt=""
            className="absolute right-6 sm:right-10 top-1/2 -translate-y-1/2 w-24 sm:w-32 opacity-15 pointer-events-none select-none logo-tint"
            onError={(e) => { (e.currentTarget.style.display = 'none'); }}
          />
          <div className="absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-bg to-transparent" />

          <button
            type="button"
            onClick={onBack}
            className="absolute top-4 left-4 z-10 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-bg/70 backdrop-blur border border-line text-xs font-semibold text-mute hover:text-ink hover:border-line transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Volver
          </button>
        </div>

        <div className="relative px-5 sm:px-8 pb-6 -mt-10 sm:-mt-12 space-y-5">
          {/* Avatar + identidad + acciones */}
          <div className="flex flex-col sm:flex-row sm:items-end gap-4">
            <div className="relative w-24 h-24 sm:w-28 sm:h-28 shrink-0 rounded-3xl overflow-hidden border-4 border-bg shadow-xl bg-surface">
              {profile.avatar_url ? (
                <img
                  src={proxyImageUrl(profile.avatar_url)}
                  alt={profile.username}
                  className="w-full h-full object-cover"
                  referrerPolicy="no-referrer"
                  onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }}
                />
              ) : null}
              <span
                className={`absolute inset-0 flex items-center justify-center text-3xl font-black text-ink bg-gradient-to-br from-accent to-accent2 ${profile.avatar_url ? 'hidden' : ''}`}
              >
                {profile.username.slice(0, 2).toUpperCase()}
              </span>
              <div className="pointer-events-none absolute inset-0 rounded-3xl ring-1 ring-inset ring-accent/30" />
            </div>

            <div className="flex-1 min-w-0 space-y-1 sm:pb-1">
              <div className="flex items-center gap-2.5 flex-wrap">
                <h1 className="text-2xl sm:text-4xl font-black text-ink tracking-tight truncate drop-shadow">
                  @{profile.username}
                </h1>
                {publicStats.allowed && (
                  <>
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 text-[10px] font-black uppercase rounded-lg bg-gradient-to-r from-accent to-accent2 text-ink shadow-md shadow-accent/20">
                      <Sparkles className="w-3 h-3" />
                      Nivel {statsView.level}
                    </span>
                    {statsView.currentStreak > 0 && (
                      <span
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[10px] font-black uppercase rounded-lg bg-orange-500/15 text-orange-300 border border-orange-500/30"
                        title={`Racha actual de ${statsView.currentStreak} días. Récord: ${statsView.bestStreak}.`}
                      >
                        <Flame className="w-3 h-3" />
                        {statsView.currentStreak} día{statsView.currentStreak === 1 ? '' : 's'}
                      </span>
                    )}
                  </>
                )}
              </div>

              <p className="text-xs text-faint">
                {publicStats.allowed && (
                  <span className="text-accent font-semibold">{statsView.levelTitle}</span>
                )}
                {publicStats.allowed && memberSince ? ' · ' : ''}
                {memberSince && <>En la bóveda desde {memberSince}</>}
              </p>

              {/* Presencia + contadores */}
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-semibold pt-0.5">
                {presence.label ? (
                  <span className={`inline-flex items-center gap-1.5 ${presence.online ? 'text-emerald-400' : 'text-faint'}`}>
                    <span className={`w-1.5 h-1.5 rounded-full ${presence.online ? 'bg-emerald-400 animate-pulse' : 'bg-zinc-500'}`} />
                    {presence.label}
                  </span>
                ) : (
                  <span className="text-faint">Miembro de la comunidad Crow Comics</span>
                )}
                {followState && (
                  <span className="text-mute">
                    <strong className="text-ink">{followState.followers}</strong> seguidores ·{' '}
                    <strong className="text-ink">{followState.followingCount}</strong> seguidos
                  </span>
                )}
              </div>
            </div>

            {/* Acciones sociales */}
            {!isMe && isLogged && (
              <div className="flex flex-wrap items-center gap-2 shrink-0 sm:self-end">
                <button
                  type="button"
                  onClick={async () => {
                    if (!user || !followState || followBusy) return;
                    setFollowBusy(true);
                    try {
                      const nowFollowing = await toggleFollow(profileId, user.id, followState.following);
                      setFollowState({
                        ...followState,
                        following: nowFollowing,
                        followers: followState.followers + (nowFollowing ? 1 : -1),
                      });
                    } catch (err) {
                      console.error('Follow:', err);
                    } finally {
                      setFollowBusy(false);
                    }
                  }}
                  disabled={followBusy || !followState}
                  className={`inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl text-xs font-bold transition-all active:scale-95 disabled:opacity-60 ${
                    followState?.following
                      ? 'bg-raised border border-line text-ink hover:text-red-400 hover:border-red-400/40'
                      : 'bg-accent hover:bg-accent2 text-onaccent shadow-lg shadow-accent/25'
                  }`}
                >
                  {followState?.following ? (
                    <>
                      <UserCheck className="w-4 h-4" />
                      Siguiendo
                    </>
                  ) : (
                    <>
                      <UserPlus className="w-4 h-4" />
                      Seguir
                    </>
                  )}
                </button>
                {onMessage && (
                  <button
                    type="button"
                    onClick={() => onMessage(profileId)}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold bg-surface border border-line text-mute hover:text-ink transition-all active:scale-95"
                  >
                    <MessageCircle className="w-4 h-4 text-accent2" />
                    Mensaje
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Barra de XP (solo si su actividad es pública) */}
          {publicStats.allowed && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider">
                <span className="text-faint">Progreso del cuervo</span>
                <span className="text-accent">
                  {statsView.xpForNext > 0
                    ? `${statsView.xpInLevel} / ${statsView.xpForNext} XP`
                    : `${statsView.xp} XP · nivel máximo`}
                </span>
              </div>
              <div
                role="progressbar"
                aria-label="Progreso de XP hacia el siguiente nivel"
                aria-valuenow={statsView.levelProgressPct}
                aria-valuemin={0}
                aria-valuemax={100}
                className="relative h-2.5 rounded-full bg-surface border border-line overflow-hidden"
              >
                <div
                  className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-accent via-accent to-accent2 transition-all duration-700"
                  style={{ width: `${statsView.levelProgressPct}%` }}
                />
              </div>
            </div>
          )}

          {/* Bio */}
          {profile.bio?.trim() ? (
            <blockquote className="border-l-2 border-accent/60 pl-4 py-1">
              <p className="text-sm text-mute italic leading-relaxed break-words">"{profile.bio.trim()}"</p>
            </blockquote>
          ) : null}

          {/* Estadísticas reales */}
          {publicStats.allowed ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              {[
                { icon: BookOpen, label: 'Tomos leídos', value: statsView.chaptersRead, color: 'text-amber-400 bg-amber-500/10 border-amber-500/30' },
                { icon: Layers, label: 'Series leídas', value: statsView.comicsRead, color: 'text-sky-400 bg-sky-500/10 border-sky-500/30' },
                { icon: Flame, label: 'Racha actual', value: `${statsView.currentStreak}d`, color: 'text-orange-400 bg-orange-500/10 border-orange-500/30' },
                { icon: CalendarDays, label: 'Días activos', value: statsView.activeDays, color: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/30' },
                { icon: Heart, label: 'Favoritos', value: favoriteIds?.length ?? 0, color: 'text-accent bg-accent/10 border-accent/30' },
                { icon: ListVideo, label: 'Listas', value: publicLists.length, color: 'text-purple-400 bg-purple-500/10 border-purple-500/30' },
              ].map((stat) => {
                const StatIcon = stat.icon;
                return (
                  <div
                    key={stat.label}
                    className="flex items-center gap-3 p-3 rounded-2xl bg-surface/60 border border-line transition-colors"
                  >
                    <div className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${stat.color}`}>
                      <StatIcon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-lg font-black text-ink leading-none">{stat.value}</p>
                      <p className="text-[10px] text-faint mt-1 truncate">{stat.label}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="flex items-center gap-2.5 px-4 py-3 rounded-2xl bg-surface/50 border border-line text-xs text-mute">
              <Lock className="w-4 h-4 text-faint shrink-0" />
              Este lector mantiene su actividad de lectura en privado.
            </div>
          )}

          {/* Mapa de calor */}
          {publicStats.allowed && (
            <ReadingHeatmap
              cells={statsView.heatmap}
              currentStreak={statsView.currentStreak}
              bestStreak={statsView.bestStreak}
              activeDays={statsView.activeDays}
            />
          )}

          {/* Insignias */}
          <div className="border-t border-line pt-4">
            <UserBadges
              profile={profile}
              readingStats={
                publicStats.allowed
                  ? {
                      chaptersRead: statsView.chaptersRead,
                      comicsRead: statsView.comicsRead,
                      currentStreak: statsView.currentStreak,
                      bestStreak: statsView.bestStreak,
                    }
                  : undefined
              }
            />
          </div>
        </div>
      </section>

      {/* ================================================================ */}
      {/* FEED: lo que este lector hizo público                            */}
      {/* ================================================================ */}
      <div className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto pb-1">
        <TabButton id="favoritos" label={`Favoritos${favoriteIds && favoriteIds.length ? ` (${favoriteIds.length})` : ''}`} icon={Heart} />
        <TabButton id="listas" label={`Listas${publicLists.length ? ` (${publicLists.length})` : ''}`} icon={ListVideo} />
        <TabButton id="actividad" label="Actividad" icon={History} />
      </div>

      {activeTab === 'favoritos' && (
        <section className="space-y-4">
          {favoriteIds === null ? (
            <div className="py-16 text-center rounded-3xl bg-surface/40 border border-line p-8">
              <ShieldAlert className="w-10 h-10 mx-auto text-faint mb-3" />
              <h4 className="text-base font-bold text-ink">Favoritos privados</h4>
              <p className="text-xs text-mute max-w-sm mx-auto mt-1">
                Este lector prefiere mantener sus favoritos en privado.
              </p>
            </div>
          ) : favoriteComics.length === 0 ? (
            <div className="py-16 text-center rounded-3xl bg-surface/40 border border-line p-8">
              <h4 className="text-base font-bold text-ink">Sin favoritos todavía</h4>
              <p className="text-xs text-mute max-w-sm mx-auto mt-1">
                Aún no marcó ningún cómic como favorito.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4 sm:gap-6">
              {favoriteComics.map((comic) => (
                <ComicCard key={comic.id} comic={comic} onClick={onSelectComic} />
              ))}
            </div>
          )}
        </section>
      )}

      {activeTab === 'listas' && (
        <section className="space-y-4">
          {publicLists.length === 0 ? (
            <div className="py-16 text-center rounded-3xl bg-surface/40 border border-line p-8">
              <ShieldCheck className="w-10 h-10 mx-auto text-faint mb-3" />
              <h4 className="text-base font-bold text-ink">Sin listas públicas</h4>
              <p className="text-xs text-mute max-w-sm mx-auto mt-1">
                Cuando haga pública una lista de lectura, va a aparecer acá.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {publicLists.map((list) => {
                const listComics = list.comicIds
                  .map((id) => comicById.get(id))
                  .filter((comic): comic is Comic => Boolean(comic));
                return (
                  <div key={list.id} className="rounded-2xl bg-surface/60 border border-line p-4 sm:p-5 space-y-3">
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <h4 className="text-sm font-black text-ink truncate">{list.name}</h4>
                        {list.description?.trim() && (
                          <p className="text-[11px] text-mute line-clamp-2">{list.description}</p>
                        )}
                      </div>
                      <span className="shrink-0 text-[10px] font-bold text-faint">
                        {listComics.length} cómic{listComics.length === 1 ? '' : 's'}
                      </span>
                    </div>
                    {listComics.length > 0 && (
                      <div className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:thin]">
                        {listComics.slice(0, 12).map((comic) => (
                          <button
                            key={comic.id}
                            type="button"
                            onClick={() => onSelectComic(comic)}
                            className="group shrink-0 w-16 sm:w-20 text-left"
                            title={comic.title}
                          >
                            <div className="aspect-[2/3] rounded-lg overflow-hidden bg-bg border border-line">
                              <img
                                src={proxyImageUrl(comic.cover_url)}
                                alt={comic.title}
                                className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                                loading="lazy"
                                referrerPolicy="no-referrer"
                              />
                            </div>
                            <p className="mt-1 text-[9px] font-bold text-mute truncate group-hover:text-accent">
                              {comic.title}
                            </p>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {activeTab === 'actividad' && (
        <section className="space-y-3">
          {!publicStats.allowed ? (
            <div className="py-16 text-center rounded-3xl bg-surface/40 border border-line p-8">
              <Lock className="w-10 h-10 mx-auto text-faint mb-3" />
              <h4 className="text-base font-bold text-ink">Actividad privada</h4>
              <p className="text-xs text-mute max-w-sm mx-auto mt-1">
                Este lector prefiere mantener su actividad de lectura en privado.
              </p>
            </div>
          ) : publicStats.recent.length === 0 ? (
            <div className="py-16 text-center rounded-3xl bg-surface/40 border border-line p-8">
              <History className="w-10 h-10 mx-auto text-faint mb-3" />
              <h4 className="text-base font-bold text-ink">Todavía sin actividad</h4>
              <p className="text-xs text-mute max-w-sm mx-auto mt-1">
                Cuando empiece a leer, sus últimos tomos van a aparecer acá.
              </p>
            </div>
          ) : (
            <div className="rounded-2xl bg-surface/60 border border-line divide-y divide-line overflow-hidden">
              {publicStats.recent.map((item, i) => {
                const comic = comicById.get(item.comicId);
                if (!comic) return null;
                return (
                  <button
                    key={`${item.comicId}-${item.chapterNumber}-${i}`}
                    type="button"
                    onClick={() => openRecent(item.comicId, item.chapterNumber)}
                    className="w-full flex items-center gap-3 p-3 text-left hover:bg-raised/60 transition-colors"
                  >
                    <div className="w-10 h-14 rounded-lg overflow-hidden bg-bg border border-line shrink-0">
                      <img
                        src={proxyImageUrl(comic.cover_url)}
                        alt={comic.title}
                        className="w-full h-full object-cover"
                        loading="lazy"
                        referrerPolicy="no-referrer"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs sm:text-sm font-bold text-ink truncate">{comic.title}</p>
                      <p className="text-[11px] text-accent font-bold">Tomo #{item.chapterNumber}</p>
                    </div>
                    <span className="shrink-0 inline-flex items-center gap-1 text-[10px] font-semibold text-faint">
                      <Clock className="w-3 h-3" />
                      {feedDateLabel(item.updatedAt)}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Volver al final también (comodidad móvil) */}
      <button
        onClick={onBack}
        className="md:hidden w-full inline-flex justify-center items-center gap-2 px-4 py-3 rounded-xl bg-surface hover:bg-raised text-mute hover:text-ink border border-line transition-colors text-xs font-semibold"
      >
        <ArrowLeft className="w-4 h-4 text-accent" />
        Volver al inicio
      </button>
    </div>
  );
};
