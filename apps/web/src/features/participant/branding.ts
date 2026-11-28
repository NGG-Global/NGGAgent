import type { CSSProperties } from 'react';

const HEX = /^#[0-9a-f]{6}$/i;

/**
 * The organisation's accent for buttons, links and focus in the participant workspace. The API
 * sends a colour already darkened to at least 4.5:1 against white; anything else is ignored and
 * NGG's accent stays. Hover, pressed and highlight shades are mixed from it.
 */
export function accentStyle(accent: string | null): CSSProperties | undefined {
  if (!accent || !HEX.test(accent)) return undefined;
  return {
    '--color-accent': accent,
    '--color-accent-hover': `color-mix(in oklab, ${accent} 85%, black)`,
    '--color-accent-pressed': `color-mix(in oklab, ${accent} 70%, black)`,
    '--color-focus': accent,
    '--color-highlight': `color-mix(in oklab, ${accent} 7%, white)`,
    '--color-highlight-rule': `color-mix(in oklab, ${accent} 40%, white)`,
  } as CSSProperties;
}
