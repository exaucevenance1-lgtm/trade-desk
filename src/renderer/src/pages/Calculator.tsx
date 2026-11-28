import { Kbd } from '../components/ui';
import { CalculatorView } from './calculator/CalculatorView';
import { PageHeader } from './PageHeader';

export function CalculatorPage() {
  return (
    <div className="flex h-full flex-col gap-3 p-4">
      <PageHeader icon="calculate" title="Position Calculator"
        subtitle="Volume exact selon votre risque, la fiche de l'instrument et les frais. Aucun ordre n'est passé."
        right={<span className="flex items-center gap-2 text-[11px] text-fg-dim"><Kbd>Ctrl I</Kbd> inverser <Kbd>Ctrl Maj C</Kbd> copier <Kbd>F2</Kbd> fenêtre rapide</span>} />
      <div className="min-h-0 flex-1"><CalculatorView /></div>
    </div>
  );
}
