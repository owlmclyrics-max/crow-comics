-- ==============================================================================
-- CROW COMICS: PERFIL PÚBLICO "BONITO" + FEED (v0.12.1)
-- ==============================================================================
-- Los perfiles públicos necesitan mostrar las MISMAS estadísticas que el
-- perfil propio (tomos leídos, racha, mapa de calor, actividad), pero la
-- tabla reading_progress es privada por RLS. Igual que con
-- get_public_favorites / get_public_read_counts, creamos funciones
-- SECURITY DEFINER que devuelven SOLO datos agregados y respetan los
-- ajustes de privacidad del dueño (profile_public y show_activity).
--
-- Ejecutar TODO este archivo en el SQL Editor de Supabase.
-- ==============================================================================

-- 1) Estadísticas + actividad reciente de un perfil público.
CREATE OR REPLACE FUNCTION public.get_public_reading_stats(p_user_id UUID)
RETURNS JSONB
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  WITH allowed AS (
    SELECT
      COALESCE(
        (SELECT s.profile_public FROM public.user_settings s WHERE s.user_id = p_user_id),
        true
      ) AS profile_public,
      COALESCE(
        (SELECT s.show_activity FROM public.user_settings s WHERE s.user_id = p_user_id),
        true
      ) AS show_activity
  ),
  rows AS (
    SELECT rp.*
    FROM public.reading_progress rp, allowed a
    WHERE a.profile_public
      AND a.show_activity
      AND rp.user_id = p_user_id
  ),
  days AS (
    SELECT
      (rp.updated_at AT TIME ZONE 'America/Bogota')::date AS day,
      COUNT(DISTINCT rp.chapter_id) AS count
    FROM rows rp
    GROUP BY 1
  ),
  recent AS (
    SELECT jsonb_agg(
             jsonb_build_object(
               'comic_id', r.comic_id,
               'chapter_number', r.chapter_number,
               'updated_at', r.updated_at
             )
             ORDER BY r.updated_at DESC
           ) AS items
    FROM (
      SELECT comic_id, chapter_number, updated_at
      FROM rows
      ORDER BY updated_at DESC
      LIMIT 12
    ) r
  )
  SELECT CASE
    WHEN (SELECT profile_public AND show_activity FROM allowed) THEN
      jsonb_build_object(
        'allowed', true,
        'chapters_read', (SELECT COUNT(*) FROM rows WHERE completed OR reading_status = 'leido'),
        'chapters_started', (SELECT COUNT(*) FROM rows),
        'comics_read', (
          SELECT COUNT(DISTINCT comic_id)
          FROM rows
          WHERE completed OR reading_status = 'leido'
        ),
        'days', COALESCE(
          (SELECT jsonb_agg(jsonb_build_object('day', day, 'count', count) ORDER BY day) FROM days),
          '[]'::jsonb
        ),
        'recent', COALESCE((SELECT items FROM recent), '[]'::jsonb)
      )
    ELSE jsonb_build_object('allowed', false)
  END;
$$;

GRANT EXECUTE ON FUNCTION public.get_public_reading_stats(UUID) TO anon, authenticated;

-- 2) Listas de lectura PÚBLICAS del perfil (con sus cómics).
CREATE OR REPLACE FUNCTION public.get_public_lists(p_user_id UUID)
RETURNS JSONB
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  WITH allowed AS (
    SELECT COALESCE(
      (SELECT s.profile_public FROM public.user_settings s WHERE s.user_id = p_user_id),
      true
    ) AS ok
  ),
  data AS (
    SELECT
      rl.id,
      rl.name,
      rl.description,
      rl.created_at,
      COALESCE(
        jsonb_agg(DISTINCT rli.comic_id) FILTER (WHERE rli.comic_id IS NOT NULL),
        '[]'::jsonb
      ) AS comic_ids
    FROM public.reading_lists rl
    LEFT JOIN public.reading_list_items rli ON rli.list_id = rl.id
    WHERE rl.user_id = p_user_id
      AND rl.is_public = true
      AND (SELECT ok FROM allowed)
    GROUP BY rl.id, rl.name, rl.description, rl.created_at
  )
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', id,
        'name', name,
        'description', description,
        'created_at', created_at,
        'comic_ids', comic_ids
      )
      ORDER BY created_at DESC
    ),
    '[]'::jsonb
  )
  FROM data;
$$;

GRANT EXECUTE ON FUNCTION public.get_public_lists(UUID) TO anon, authenticated;
