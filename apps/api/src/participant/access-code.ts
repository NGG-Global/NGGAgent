/**
 * Access codes for participant links (Phase 10): a second secret shared separately from the
 * link. Codes are generated, never chosen: 8 characters from an alphabet without look-alikes
 * (31 symbols, about 40 bits). Only SHA-256(salt || code) is stored, with a per-link salt;
 * failed attempts lock the code in the database (migration 11).
 */

const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const ACCESS_CODE_LENGTH = 8;

export function generateAccessCode(): string {
  const out: string[] = [];
  // Rejection sampling keeps every symbol equally likely.
  const limit = 256 - (256 % ALPHABET.length);
  while (out.length < ACCESS_CODE_LENGTH) {
    for (const byte of crypto.getRandomValues(new Uint8Array(16))) {
      if (byte < limit && out.length < ACCESS_CODE_LENGTH)
        out.push(ALPHABET[byte % ALPHABET.length] ?? '');
    }
  }
  return out.join('');
}

/** What the participant typed, compared without case, spaces or dashes. */
export function normalizeAccessCode(input: string): string {
  return input.toUpperCase().replace(/[\s-]/g, '');
}

export function newSalt(): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(16));
}

export async function hashAccessCode(salt: Uint8Array, code: string): Promise<string> {
  const text = new TextEncoder().encode(normalizeAccessCode(code));
  const input = new Uint8Array(salt.length + text.length);
  input.set(salt);
  input.set(text, salt.length);
  const digest = await crypto.subtle.digest('SHA-256', input);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export const toHex = (bytes: Uint8Array) =>
  [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');

/** A bytea value from the database driver (a Buffer or Uint8Array, or \\x hex text). */
export function fromBytea(value: unknown): Uint8Array | null {
  if (value instanceof Uint8Array) return value;
  if (typeof value === 'string' && value.startsWith('\\x')) {
    const hex = value.slice(2);
    const bytes = new Uint8Array(hex.length / 2);
    for (let i = 0; i < bytes.length; i += 1)
      bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    return bytes;
  }
  return null;
}
