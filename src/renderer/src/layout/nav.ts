import type { PageId } from '../data/store';

export interface NavItem { id: PageId; label: string; icon: string; shortcut?: string; step?: number }

/** Navigation principale. `step` = étape de développement prévue pour les pages pas encore construites. */
export const NAV: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', icon: 'space_dashboard', shortcut: 'Alt+1' },
  { id: 'markets', label: 'Markets', icon: 'query_stats', shortcut: 'Alt+2' },
  { id: 'charts', label: 'Charts', icon: 'candlestick_chart', shortcut: 'Alt+3' },
  { id: 'calculator', label: 'Position Calculator', icon: 'calculate', shortcut: 'Alt+4' },
  { id: 'alerts', label: 'Price Alerts', icon: 'notifications_active', shortcut: 'Alt+5' },
  { id: 'sessions', label: 'Market Sessions', icon: 'public', shortcut: 'Alt+6' },
  { id: 'calendar', label: 'Economic Calendar', icon: 'event', shortcut: 'Alt+7' },
  { id: 'positions', label: 'Positions', icon: 'swap_vert', shortcut: 'Alt+8' },
  { id: 'journal', label: 'Trading Journal', icon: 'menu_book', shortcut: 'Alt+9' },
  { id: 'risk', label: 'Risk Manager', icon: 'shield' },
  { id: 'settings', label: 'Settings', icon: 'settings' },
];
