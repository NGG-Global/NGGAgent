import { BookOpen, ChartColumn, Cpu, LayoutGrid, Layers, Settings, Users } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

export interface NavItem {
  key:
    'overview' | 'simulations' | 'knowledge' | 'workshops' | 'analytics' | 'providers' | 'settings';
  path: string;
  icon: LucideIcon;
}

export const NAV_GROUPS: readonly {
  key: 'content' | 'delivery' | 'admin' | null;
  items: readonly NavItem[];
}[] = [
  { key: null, items: [{ key: 'overview', path: '/', icon: LayoutGrid }] },
  {
    key: 'content',
    items: [
      { key: 'simulations', path: '/simulations', icon: Layers },
      { key: 'knowledge', path: '/knowledge', icon: BookOpen },
    ],
  },
  {
    key: 'delivery',
    items: [
      { key: 'workshops', path: '/workshops', icon: Users },
      { key: 'analytics', path: '/analytics', icon: ChartColumn },
    ],
  },
  {
    key: 'admin',
    items: [
      { key: 'providers', path: '/providers', icon: Cpu },
      { key: 'settings', path: '/settings', icon: Settings },
    ],
  },
];
