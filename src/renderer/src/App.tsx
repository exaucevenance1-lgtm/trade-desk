import { useEffect, useState } from 'react';
import { ContextMenuProvider, Modal, ToastProvider } from './components/overlays';
import { Icon } from './components/ui';
import { StoreProvider, useStore } from './data/store';
import { CommandPalette } from './layout/CommandPalette';
import { NAV } from './layout/nav';
import { Sidebar } from './layout/Sidebar';
import { StatusBar } from './layout/StatusBar';
import { TopBar } from './layout/TopBar';
import { CalculatorPage } from './pages/Calculator';
import { CalculatorView } from './pages/calculator/CalculatorView';
import { Charts } from './pages/Charts';
import { Dashboard } from './pages/Dashboard';
import { Sessions } from './pages/Sessions';
import { Markets } from './pages/Markets';
import { Alerts } from './pages/Alerts';
import { Calendar } from './pages/Calendar';
import { Journal } from './pages/Journal';
import { Positions } from './pages/Positions';
import { Risk } from './pages/Risk';
import { Settings } from './pages/Settings';
import { client } from './data/client';
import { AlertEditor } from './pages/alerts/AlertEditor';
import { AlertsProvider, useAlerts } from './data/alerts';
import { usePersistent } from './lib/storage';

function Shell() {
  const { page, setPage, symbol } = useStore();
  const { editor, openEditor, closeEditor } = useAlerts();
  const [palette, setPalette] = useState(false);
  const [quick, setQuick] = useState(false);
  const [, setCollapsed] = usePersistent('sidebar-collapsed', false);
  const [theme] = usePersistent<string>('theme', 'sombre');
  const [zoom] = usePersistent<number>('zoom', 1);
  useEffect(() => { document.documentElement.dataset.theme = theme === 'clair' ? 'light' : 'dark'; }, [theme]);
  useEffect(() => { client.setZoom(zoom); }, [zoom]);

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.key.toLowerCase() === 'k') { e.preventDefault(); setPalette(true); }
      else if (e.key === 'F2') { e.preventDefault(); setQuick((q) => !q); }
      else if (e.key === 'F3') { e.preventDefault(); openEditor({ symbol }); }
      else if (e.ctrlKey && e.key.toLowerCase() === 'b') { e.preventDefault(); setCollapsed((c) => !c); }
      else if (e.altKey && /^[1-9]$/.test(e.key)) { e.preventDefault(); setPage(NAV[Number(e.key) - 1].id); }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [setPage, setCollapsed, openEditor, symbol]);

  return (
    <div className="flex h-full flex-col bg-ink-950">
      <div className="flex min-h-0 flex-1">
        <Sidebar />
        <div className="flex min-w-0 flex-1 flex-col">
          <TopBar onSearch={() => setPalette(true)} onQuickCalc={() => setQuick(true)} />
          <main key={page} className="min-h-0 flex-1 animate-fade-in">
            {page === 'dashboard' && <Dashboard onQuickCalc={() => setQuick(true)} />}
            {page === 'calculator' && <CalculatorPage />}
            {page === 'charts' && <Charts />}
            {page === 'sessions' && <Sessions />}
            {page === 'markets' && <Markets />}
            {page === 'alerts' && <Alerts />}
            {page === 'calendar' && <Calendar />}
            {page === 'journal' && <Journal />}
            {page === 'positions' && <Positions />}
            {page === 'risk' && <Risk />}
            {page === 'settings' && <Settings />}
          </main>
        </div>
      </div>
      <StatusBar />
      <CommandPalette open={palette} onClose={() => setPalette(false)} />
      <Modal open={quick} onClose={() => setQuick(false)} title="Calculateur rapide" icon="calculate" width={1040}>
        <CalculatorView compact />
      </Modal>
      <Modal open={editor !== null} onClose={closeEditor} title="Nouvelle alerte de prix" icon="add_alert" width={480}>
        {editor && <AlertEditor draft={editor} onDone={closeEditor} compact />}
      </Modal>
    </div>
  );
}

export function App() {
  return (
    <StoreProvider>
      <ToastProvider>
        <AlertsProvider>
          <ContextMenuProvider>
            <Shell />
          </ContextMenuProvider>
        </AlertsProvider>
      </ToastProvider>
    </StoreProvider>
  );
}
