import { useStore } from '../data/store';
import { usePersistent } from '../lib/storage';
import { cx, Icon } from '../components/ui';
import { NAV } from './nav';

export function Sidebar() {
  const { page, setPage } = useStore();
  const [collapsed, setCollapsed] = usePersistent('sidebar-collapsed', false);
  return (
    <nav className={cx('flex shrink-0 flex-col border-r border-ink-700/70 bg-ink-950 transition-[width] duration-200',
      collapsed ? 'w-[60px]' : 'w-[212px]')}>
      <div className="drag flex h-10 items-center gap-2.5 px-[18px]">
        <div className="grid h-6 w-6 shrink-0 place-items-center rounded-md bg-gradient-to-br from-accent to-[#7c5cff] shadow-[0_0_14px_#5b8cff55]">
          <Icon name="query_stats" size={16} className="text-white" />
        </div>
        {!collapsed && <span className="whitespace-nowrap text-[13px] font-bold tracking-[0.2em]">TRADE<span className="text-accent">DESK</span></span>}
      </div>
      <ul className="mt-2 flex flex-1 flex-col gap-0.5 px-2.5">
        {NAV.map((n, i) => {
          const active = page === n.id;
          return (
            <li key={n.id}>
              {(i === 4 || i === 7 || i === 10) && <div className="mx-2 my-2 h-px bg-ink-700/60" />}
              <button onClick={() => setPage(n.id)} title={collapsed ? `${n.label}${n.shortcut ? ` (${n.shortcut})` : ''}` : n.shortcut}
                className={cx('group relative flex h-9 w-full items-center gap-3 rounded-md px-2.5 text-[13px] transition-colors',
                  active ? 'bg-ink-800 text-fg' : 'text-fg-muted hover:bg-ink-850 hover:text-fg')}>
                {active && <span className="absolute -left-2.5 top-2 bottom-2 w-[3px] rounded-r bg-accent shadow-[0_0_8px_#5b8cff]" />}
                <Icon name={n.icon} fill={active} className={active ? 'text-accent' : 'text-fg-dim group-hover:text-fg-muted'} />
                {!collapsed && <span className="flex-1 truncate text-left">{n.label}</span>}
                {!collapsed && n.step && <span className="rounded bg-ink-800 px-1 text-[9px] text-fg-dim" title={`Prévu à l'étape ${n.step}`}>É{n.step}</span>}
              </button>
            </li>
          );
        })}
      </ul>
      <button onClick={() => setCollapsed(!collapsed)} title="Réduire / déployer (Ctrl+B)"
        className="m-2.5 flex h-8 items-center gap-3 rounded-md px-2.5 text-fg-dim hover:bg-ink-850 hover:text-fg">
        <Icon name={collapsed ? 'left_panel_open' : 'left_panel_close'} />
        {!collapsed && <span className="text-[12px]">Réduire</span>}
      </button>
    </nav>
  );
}
