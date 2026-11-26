/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Absolute origin of the API Worker when it is not served from the same origin. Empty = same origin. */
  readonly VITE_API_BASE_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

declare const __APP_VERSION__: string;
