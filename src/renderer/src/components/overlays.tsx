/** Fenêtres modales, notifications visuelles et menus contextuels. */
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { cx, Icon, IconButton } from './ui';

// ---------- Modal ----------
export function Modal({ open, onClose, title, icon, children, width = 520 }: {
  open: boolean; onClose: () => void; title: ReactNode; icon?: string; children: ReactNode; width?: number;
}) {
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [open, onClose]);
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/55 backdrop-blur-[2px] animate-fade-in" onMouseDown={onClose}>
      <div role="dialog" aria-modal className="max-h-[90vh] overflow-hidden rounded-xl border border-ink-600 bg-ink-900 shadow-2xl shadow-black/60"
        style={{ width }} onMouseDown={(e) => e.stopPropagation()}>
        <header className="flex h-12 items-center gap-2 border-b border-ink-700 px-4">
          {icon && <Icon name={icon} className="text-accent" />}
          <h2 className="text-[14px] font-medium">{title}</h2>
          <IconButton icon="close" title="Fermer (Échap)" onClick={onClose} className="ml-auto" />
        </header>
        <div className="max-h-[calc(90vh-3rem)] overflow-auto">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

// ---------- Notifications (toasts) ----------
type Tone = 'info' | 'success' | 'warning' | 'error';
interface Toast { id: number; tone: Tone; title: string; body?: string }
const ToastCtx = createContext<(t: Omit<Toast, 'id'>) => void>(() => {});
export const useToast = () => useContext(ToastCtx);

const TONE: Record<Tone, { icon: string; cls: string }> = {
  info: { icon: 'info', cls: 'text-accent' },
  success: { icon: 'check_circle', cls: 'text-up' },
  warning: { icon: 'warning', cls: 'text-warn' },
  error: { icon: 'error', cls: 'text-down' },
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const seq = useRef(0);
  const push = useCallback((t: Omit<Toast, 'id'>) => {
    const id = ++seq.current;
    setItems((x) => [...x.slice(-3), { ...t, id }]);
    setTimeout(() => setItems((x) => x.filter((i) => i.id !== id)), 4500);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      {createPortal(
        <div className="pointer-events-none fixed bottom-10 right-4 z-[60] flex w-[340px] flex-col gap-2">
          {items.map((t) => (
            <div key={t.id} className="pointer-events-auto flex gap-3 rounded-lg border border-ink-600 bg-ink-850/95 p-3 shadow-xl shadow-black/50 backdrop-blur animate-fade-in">
              <Icon name={TONE[t.tone].icon} fill className={TONE[t.tone].cls} />
              <div className="min-w-0">
                <div className="text-[13px] font-medium">{t.title}</div>
                {t.body && <div className="mt-0.5 text-[12px] text-fg-muted">{t.body}</div>}
              </div>
            </div>
          ))}
        </div>,
        document.body,
      )}
    </ToastCtx.Provider>
  );
}

// ---------- Menu contextuel ----------
export interface MenuItem { label: string; icon?: string; onClick: () => void; danger?: boolean; shortcut?: string }
interface MenuState { x: number; y: number; items: MenuItem[] }
const MenuCtx = createContext<(e: React.MouseEvent, items: MenuItem[]) => void>(() => {});
export const useContextMenu = () => useContext(MenuCtx);

export function ContextMenuProvider({ children }: { children: ReactNode }) {
  const [menu, setMenu] = useState<MenuState | null>(null);
  const open = useCallback((e: React.MouseEvent, items: MenuItem[]) => {
    e.preventDefault();
    setMenu({ x: Math.min(e.clientX, window.innerWidth - 230), y: Math.min(e.clientY, window.innerHeight - items.length * 34 - 12), items });
  }, []);
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    window.addEventListener('mousedown', close);
    window.addEventListener('blur', close);
    window.addEventListener('keydown', close);
    return () => { window.removeEventListener('mousedown', close); window.removeEventListener('blur', close); window.removeEventListener('keydown', close); };
  }, [menu]);
  return (
    <MenuCtx.Provider value={open}>
      {children}
      {menu && createPortal(
        <div className="fixed z-[70] w-[220px] rounded-lg border border-ink-600 bg-ink-850 p-1 shadow-2xl shadow-black/60 animate-fade-in"
          style={{ left: menu.x, top: menu.y }} onMouseDown={(e) => e.stopPropagation()}>
          {menu.items.map((it) => (
            <button key={it.label} onClick={() => { setMenu(null); it.onClick(); }}
              className={cx('flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-[13px] hover:bg-ink-700',
                it.danger ? 'text-down' : 'text-fg')}>
              {it.icon && <Icon name={it.icon} size={17} className={it.danger ? '' : 'text-fg-dim'} />}
              <span className="flex-1">{it.label}</span>
              {it.shortcut && <span className="text-[11px] text-fg-dim">{it.shortcut}</span>}
            </button>
          ))}
        </div>,
        document.body,
      )}
    </MenuCtx.Provider>
  );
}
