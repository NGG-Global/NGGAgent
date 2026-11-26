import {
  BookOpen,
  Bot,
  Building2,
  ChartColumn,
  Gauge,
  Layers,
  LayoutDashboard,
  Users,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

export type Availability = 'available' | 'partial' | 'demo' | 'planned';

export interface NavItem {
  key:
    | 'dashboard'
    | 'simulations'
    | 'agents'
    | 'knowledge'
    | 'workshops'
    | 'analytics'
    | 'organization'
    | 'system';
  path: string;
  icon: LucideIcon;
  availability: Availability;
  /** Roadmap phase for planned items (see ROADMAP.md). */
  phase?: number;
}

export interface NavGroup {
  key: 'overview' | 'create' | 'deliver' | 'manage';
  items: readonly NavItem[];
}

export const NAV_GROUPS: readonly NavGroup[] = [
  {
    key: 'overview',
    items: [{ key: 'dashboard', path: '/', icon: LayoutDashboard, availability: 'available' }],
  },
  {
    key: 'create',
    items: [
      { key: 'simulations', path: '/simulations', icon: Layers, availability: 'demo' },
      { key: 'agents', path: '/agents', icon: Bot, availability: 'planned', phase: 4 },
      { key: 'knowledge', path: '/knowledge', icon: BookOpen, availability: 'planned', phase: 5 },
    ],
  },
  {
    key: 'deliver',
    items: [
      { key: 'workshops', path: '/workshops', icon: Users, availability: 'planned', phase: 7 },
      {
        key: 'analytics',
        path: '/analytics',
        icon: ChartColumn,
        availability: 'planned',
        phase: 8,
      },
    ],
  },
  {
    key: 'manage',
    items: [
      {
        key: 'organization',
        path: '/organization',
        icon: Building2,
        availability: 'planned',
        phase: 2,
      },
      { key: 'system', path: '/system', icon: Gauge, availability: 'partial' },
    ],
  },
];
