import type { Locale } from '@ngg/shared';
import { en } from './en';
import { he } from './he';
import type { Messages } from './types';

export const CATALOGS: Readonly<Record<Locale, Messages>> = { he, en };
