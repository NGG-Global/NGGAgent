import type { ReactNode } from 'react';
import type { CoverImage } from '@ngg/shared';
import { cn } from '../../lib/cn';

/**
 * Built-in cover artwork, drawn from the brand tokens. Purely decorative: the simulation's
 * name always appears as text next to it.
 */
const ART: Record<CoverImage, ReactNode> = {
  dialogue: (
    <>
      <rect x="44" y="34" width="120" height="62" rx="18" fill="var(--color-plum-500)" />
      <path d="M72 96 l-8 18 l24 -18 z" fill="var(--color-plum-500)" />
      <rect x="136" y="78" width="120" height="58" rx="18" fill="var(--color-magenta-500)" />
      <path d="M228 136 l8 18 l-24 -18 z" fill="var(--color-magenta-500)" />
    </>
  ),
  arcs: (
    <>
      {[36, 60, 84, 108].map((r, i) => (
        <circle
          key={r}
          cx="150"
          cy="168"
          r={r}
          fill="none"
          strokeWidth="10"
          stroke={i === 2 ? 'var(--color-magenta-500)' : 'var(--color-plum-500)'}
        />
      ))}
    </>
  ),
  grid: (
    <>
      {Array.from({ length: 6 }, (_, row) =>
        Array.from({ length: 10 }, (_, col) => (
          <circle
            key={`${row}-${col}`}
            cx={30 + col * 27}
            cy={22 + row * 25}
            r={row === 3 && col === 6 ? 9 : 4}
            fill={row === 3 && col === 6 ? 'var(--color-magenta-500)' : 'var(--color-plum-300)'}
          />
        )),
      )}
    </>
  ),
  horizon: (
    <>
      <circle cx="150" cy="104" r="34" fill="var(--color-magenta-500)" />
      <rect x="0" y="104" width="300" height="66" fill="var(--color-plum-700)" />
      <rect x="0" y="118" width="300" height="6" fill="var(--color-plum-500)" />
      <rect x="0" y="136" width="300" height="6" fill="var(--color-plum-500)" />
    </>
  ),
  threads: (
    <>
      <path
        d="M-10 140 C 80 20, 180 160, 310 40"
        fill="none"
        stroke="var(--color-plum-300)"
        strokeWidth="8"
      />
      <path
        d="M-10 40 C 90 160, 190 10, 310 130"
        fill="none"
        stroke="var(--color-magenta-500)"
        strokeWidth="8"
      />
      <path
        d="M-10 95 C 100 60, 200 130, 310 85"
        fill="none"
        stroke="var(--color-plum-500)"
        strokeWidth="8"
      />
    </>
  ),
  blocks: (
    <>
      <rect x="62" y="96" width="56" height="44" rx="6" fill="var(--color-plum-500)" />
      <rect x="122" y="96" width="56" height="44" rx="6" fill="var(--color-plum-300)" />
      <rect x="182" y="96" width="56" height="44" rx="6" fill="var(--color-plum-500)" />
      <rect x="92" y="48" width="56" height="44" rx="6" fill="var(--color-magenta-500)" />
      <rect x="152" y="48" width="56" height="44" rx="6" fill="var(--color-plum-500)" />
    </>
  ),
};

export function CoverArt({ cover, className }: { cover: CoverImage; className?: string }) {
  return (
    <svg
      viewBox="0 0 300 170"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      focusable="false"
      className={cn('block aspect-[30/17] w-full bg-plum-900', className)}
    >
      {ART[cover]}
    </svg>
  );
}
