import type { Bindings, AppConfig } from '../config';

export interface AppEnv {
  Bindings: Bindings;
  Variables: {
    requestId: string;
    config: AppConfig;
    /** The authenticated creator, set by routes that require sign-in. */
    userId?: string;
  };
}
