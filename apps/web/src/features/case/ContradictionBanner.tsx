import { AlertTriangle } from 'lucide-react';
import type { Contradiction, HpoId } from '@contracts/worker-rpc';

export function ContradictionBanner({ items, label }: { items: Contradiction[]; label: (id: HpoId) => string }) {
  if (items.length === 0) return null;
  return (
    <div className="banner crimson" role="alert" data-testid="contradiction">
      <AlertTriangle size={18} aria-hidden />
      <div>
        <strong>Ranking paused: a ruled-out finding contradicts a present one.</strong>
        {items.map((c) => (
          <div key={`${c.observed_id}-${c.excluded_id}`}>
            {c.path.map(label).join(' → ')}. Remove or change one of them.
          </div>
        ))}
      </div>
    </div>
  );
}
