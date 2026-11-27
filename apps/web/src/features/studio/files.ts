import { IMPORT_MAX_BYTES, exportDefinition, parseImport } from '@ngg/shared';
import type { ImportResult, SimulationDefinition } from '@ngg/shared';

/** Downloads a versioned JSON export of a definition. */
export function downloadDefinition(definition: SimulationDefinition, reference: string): void {
  const text = `${JSON.stringify(exportDefinition(definition), null, 2)}\n`;
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${reference.toLowerCase()}.ngg-simulation.json`;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export type ImportFileResult = ImportResult | { ok: false; reason: 'too_large'; issues: [] };

/** Reads and validates an export file. Nothing is sent anywhere until the creator confirms. */
export async function readImportFile(file: File): Promise<ImportFileResult> {
  if (file.size > IMPORT_MAX_BYTES) return { ok: false, reason: 'too_large', issues: [] };
  return parseImport(await file.text());
}
