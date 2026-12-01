import { useEffect, useState } from 'react';

/**
 * Reloj que "late" cada cierto tiempo.
 * Sirve para que un capítulo programado aparezca solo cuando llega su hora,
 * sin recargar la página.
 */
export const useNow = (intervalMs = 30_000): number => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return now;
};
