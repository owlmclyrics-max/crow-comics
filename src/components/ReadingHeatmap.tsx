import React, { useMemo } from 'react';
import { Flame, CalendarDays } from 'lucide-react';
import type { HeatmapCell } from '../lib/readingStats';

interface ReadingHeatmapProps {
  cells: HeatmapCell[];
  currentStreak: number;
  bestStreak: number;
  activeDays: number;
}

/** Escala de intensidad (0 a 4) según tomos tocados ese día. */
const levelOf = (count: number): number => {
  if (count <= 0) return 0;
  if (count <= 2) return 1;
  if (count <= 5) return 2;
  if (count <= 9) return 3;
  return 4;
};

const CELL_CLASS: Record<number, string> = {
  0: 'bg-raised border-line/60',
  1: 'bg-accent/25 border-accent/20',
  2: 'bg-accent/45 border-accent/30',
  3: 'bg-accent/70 border-accent/40',
  4: 'bg-accent border-accent',
};

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

const DAY_LABEL = (key: string): string => {
  const [y, m, d] = key.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
};

/**
 * Mapa de calor estilo GitHub: cada columna es una semana, cada fila un día
 * (lunes arriba). Se alimenta del historial real de lectura.
 */
export const ReadingHeatmap: React.FC<ReadingHeatmapProps> = ({
  cells,
  currentStreak,
  bestStreak,
  activeDays,
}) => {
  // Agrupamos en semanas de 7 celdas (lunes a domingo).
  const weeks = useMemo(() => {
    const out: HeatmapCell[][] = [];
    for (let i = 0; i < cells.length; i += 7) out.push(cells.slice(i, i + 7));
    return out;
  }, [cells]);

  // Etiqueta de mes cuando la semana cambia de mes (para no repetir).
  const monthLabels = useMemo(() => {
    let lastMonth = -1;
    return weeks.map((week) => {
      const first = week[0];
      if (!first) return '';
      const month = Number(first.day.split('-')[1]);
      if (month !== lastMonth) {
        lastMonth = month;
        return MONTHS[month - 1];
      }
      return '';
    });
  }, [weeks]);

  return (
    <div className="rounded-2xl bg-surface/60 border border-line p-4 sm:p-5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <CalendarDays className="w-4 h-4 text-accent" />
          <h3 className="text-sm font-black text-ink">Tu actividad de lectura</h3>
        </div>
        <div className="flex items-center gap-3 text-[10px] font-bold text-mute">
          <span className="inline-flex items-center gap-1 text-orange-400">
            <Flame className="w-3.5 h-3.5" /> {currentStreak} de racha
          </span>
          <span className="text-faint">Récord: {bestStreak}</span>
          <span className="text-faint">{activeDays} días activos</span>
        </div>
      </div>

      <div className="overflow-x-auto pb-1 [scrollbar-width:thin]">
        <div className="inline-flex flex-col gap-1 min-w-full">
          {/* Meses */}
          <div className="flex gap-[3px] pl-0">
            {monthLabels.map((label, i) => (
              <span
                key={`m-${i}`}
                className="w-[11px] text-[8px] font-bold uppercase tracking-wide text-faint leading-none"
              >
                {label}
              </span>
            ))}
          </div>
          {/* Semanas */}
          <div className="flex gap-[3px]">
            {weeks.map((week, wi) => (
              <div key={`w-${wi}`} className="flex flex-col gap-[3px]">
                {week.map((cell) => (
                  <div
                    key={cell.day}
                    title={
                      cell.inRange
                        ? `${DAY_LABEL(cell.day)} · ${
                            cell.count === 0
                              ? 'sin lectura'
                              : `${cell.count} tomo${cell.count === 1 ? '' : 's'}`
                          }`
                        : undefined
                    }
                    aria-label={
                      cell.inRange
                        ? `${DAY_LABEL(cell.day)}: ${cell.count} tomos`
                        : undefined
                    }
                    className={`w-[11px] h-[11px] rounded-[2px] border ${
                      cell.inRange ? CELL_CLASS[levelOf(cell.count)] : 'bg-transparent border-transparent'
                    }`}
                  />
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="flex items-center justify-end gap-1.5 text-[9px] font-semibold text-faint">
        <span>Menos</span>
        {[0, 1, 2, 3, 4].map((level) => (
          <span key={level} className={`w-[10px] h-[10px] rounded-[2px] border ${CELL_CLASS[level]}`} />
        ))}
        <span>Más</span>
      </div>
    </div>
  );
};
