import type { Bindings, AppConfig } from '../config';

export interface AppEnv {
  Bindings: Bindings;
  Variables: {
    requestId: string;
    config: AppConfig;
  };
}
