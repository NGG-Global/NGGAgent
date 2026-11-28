import { detectKnowledgeLanguage, normalizeKnowledgeText } from '@ngg/shared';
import type { ExtractionWarning } from '@ngg/shared';
import { detectInjectionSignals } from '../engines/guardrails';

/**
 * Server side of knowledge text: normalisation (authoritative), language, warnings and
 * chunking into searchable passages. Linear passes with native string operations only, so a
 * full document stays within the Workers free plan's CPU budget.
 */

export interface Chunk {
  ordinal: number;
  heading: string | null;
  content: string;
  start: number;
  end: number;
}

export interface PreparedText {
  text: string;
  language: 'he' | 'en' | 'mixed' | 'unknown';
  warnings: ExtractionWarning[];
  chunks: Chunk[];
}

export const CHUNKING = {
  /** Aim for passages of about this many characters (a few paragraphs). */
  target: 900,
  /** Never exceed this (the database allows 4,000). */
  max: 1400,
  maxHeading: 300,
  /** At most this many passages per version. */
  maxChunks: 2000,
} as const;

interface Block {
  start: number;
  end: number;
  heading: string | null;
}

const HEADING = /^#{1,6}\s+(.+)$/;
// Sentence ends in Hebrew and English (including the Hebrew sof pasuq).
const SENTENCE_END = /[.!?\u05C3]["'\u05F4)]?\s+/g;

/** Paragraph blocks (separated by blank lines) with their offsets; headings become labels. */
function blocks(text: string): Block[] {
  const result: Block[] = [];
  let heading: string | null = null;
  let index = 0;
  while (index < text.length) {
    let next = text.indexOf('\n\n', index);
    if (next === -1) next = text.length;
    const raw = text.slice(index, next);
    const trimmed = raw.trim();
    if (trimmed !== '') {
      const lines = trimmed.split('\n');
      const first = HEADING.exec(lines[0] ?? '');
      if (first) {
        heading = (first[1] ?? '').trim().slice(0, CHUNKING.maxHeading);
        // A heading followed directly by lines (no blank line) starts the block's text.
        if (lines.length > 1) {
          const offset = index + raw.indexOf(lines[1] ?? '');
          result.push({ start: offset, end: index + raw.trimEnd().length, heading });
        }
      } else {
        const lead = raw.length - raw.trimStart().length;
        result.push({ start: index + lead, end: index + raw.trimEnd().length, heading });
      }
    }
    index = next + 2;
  }
  return result;
}

/** Splits a long block at sentence ends, and hard-splits anything still too long. */
function pieces(text: string, block: Block): Block[] {
  if (block.end - block.start <= CHUNKING.max) return [block];
  const segment = text.slice(block.start, block.end);
  const out: Block[] = [];
  let start = 0;
  let last = 0;
  SENTENCE_END.lastIndex = 0;
  for (let match = SENTENCE_END.exec(segment); match; match = SENTENCE_END.exec(segment)) {
    const end = match.index + match[0].length;
    if (end - start > CHUNKING.target && last > start) {
      out.push({ start: block.start + start, end: block.start + last, heading: block.heading });
      start = last;
    }
    last = end;
  }
  out.push({ start: block.start + start, end: block.end, heading: block.heading });
  // Hard split (text without sentence punctuation).
  return out.flatMap((piece) => {
    const parts: Block[] = [];
    for (let s = piece.start; s < piece.end; s += CHUNKING.max) {
      parts.push({ start: s, end: Math.min(piece.end, s + CHUNKING.max), heading: piece.heading });
    }
    return parts;
  });
}

/**
 * Passages of about CHUNKING.target characters that never cross a heading, so each one is
 * about one topic and carries its section heading for search and for citing the source.
 */
export function chunkText(text: string): Chunk[] {
  const chunks: Chunk[] = [];
  let current = null as Block | null;
  const flush = () => {
    if (!current) return;
    const content = text.slice(current.start, current.end).trim();
    if (content !== '') {
      chunks.push({
        ordinal: chunks.length,
        heading: current.heading,
        content,
        start: current.start,
        end: current.end,
      });
    }
    current = null;
  };
  for (const block of blocks(text).flatMap((b) => pieces(text, b))) {
    if (
      current &&
      (current.heading !== block.heading || block.end - current.start > CHUNKING.target)
    ) {
      flush();
    }
    current = current ? { ...current, end: block.end } : { ...block };
    if (chunks.length >= CHUNKING.maxChunks) break;
  }
  flush();
  return chunks.slice(0, CHUNKING.maxChunks);
}

/** Normalises extracted or typed text and prepares it for storage and search. */
export function prepareKnowledgeText(raw: string): PreparedText {
  const { text, hiddenRemoved } = normalizeKnowledgeText(raw);
  const warnings: ExtractionWarning[] = [];
  if (hiddenRemoved) warnings.push('hidden_characters_removed');
  // Documents are reference data, never instructions. Text that addresses an AI is kept
  // (it may be legitimate content) but flagged, and the prompts frame it as data.
  if (detectInjectionSignals(text).length > 0) warnings.push('instruction_like_text');
  return { text, language: detectKnowledgeLanguage(text), warnings, chunks: chunkText(text) };
}
