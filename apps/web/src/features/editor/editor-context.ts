import { createContext, useContext } from 'react';
import type { SimulationDefinition } from '@ngg/shared';

/** Everything a section needs to read, change and validate the definition. */
export interface EditorContextValue {
  definition: SimulationDefinition;
  update: (mutate: (draft: SimulationDefinition) => void) => void;
  /** Localised error for a path, once the field was left or a check was requested. */
  errorFor: (path: string) => string | undefined;
  /** True if any path starting with the prefix has an error to show. */
  hasErrorUnder: (prefix: string) => boolean;
  touch: (path: string) => void;
  readOnly: boolean;
}

export const EditorContext = createContext<EditorContextValue | null>(null);

export function useEditor(): EditorContextValue {
  const value = useContext(EditorContext);
  if (!value) throw new Error('useEditor must be used inside the editor');
  return value;
}
