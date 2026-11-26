import { describe, expect, it } from 'vitest';
import { en } from './en';
import { he } from './he';
import { translate } from './translate';

function leaves(node: unknown, prefix = ''): Map<string, unknown> {
  const out = new Map<string, unknown>();
  if (typeof node === 'string' || Array.isArray(node)) {
    out.set(prefix, node);
    return out;
  }
  for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
    for (const [k, v] of leaves(value, prefix ? `${prefix}.${key}` : key)) out.set(k, v);
  }
  return out;
}

describe('message catalogues', () => {
  const heLeaves = leaves(he);
  const enLeaves = leaves(en);

  it('have exactly the same keys', () => {
    expect([...enLeaves.keys()].sort()).toEqual([...heLeaves.keys()].sort());
  });

  it('have no empty strings', () => {
    for (const [key, value] of [...heLeaves, ...enLeaves]) {
      const values = Array.isArray(value) ? value : [value];
      for (const item of values) expect(String(item).trim(), key).not.toBe('');
    }
  });

  it('use the same placeholders in both languages', () => {
    const placeholders = (value: unknown) =>
      [...String(value).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const [key, value] of heLeaves) {
      expect(placeholders(enLeaves.get(key)), key).toEqual(placeholders(value));
    }
  });
});

describe('translate', () => {
  it('interpolates parameters and leaves unknown placeholders intact', () => {
    expect(translate(he, 'availability.planned', { phase: 4 })).toBe('שלב 4');
    expect(translate(en, 'player.characterCount', { count: 3 })).toBe('3 of {max} characters');
  });
});
