import { Ban, Check, X } from 'lucide-react';
import type { HpoId } from '@contracts/worker-rpc';

interface Props {
  obs: HpoId[];
  excl: HpoId[];
  label: (id: HpoId) => string;
  onToggle: (id: HpoId) => void;
  onRemove?: (id: HpoId) => void;
  disabled?: boolean;
}

export function FindingChips({ obs, excl, label, onToggle, onRemove, disabled }: Props) {
  const all = [
    ...obs.map((id) => ({ id, kind: 'obs' as const })),
    ...excl.map((id) => ({ id, kind: 'excl' as const })),
  ];
  return (
    <div className="chips" aria-label="Case findings">
      {all.length === 0 && <span className="muted">No findings yet. Pick a preset or search above.</span>}
      {all.map(({ id, kind }) => (
        <span key={id} className={`chipwrap ${kind}`} data-testid={`chip-${kind}`}>
          <button
            className="chip"
            disabled={disabled}
            onClick={() => onToggle(id)}
            title={kind === 'obs' ? 'Present. Click to mark as ruled out.' : 'Ruled out. Click to mark as present.'}
          >
            {kind === 'obs' ? <Check size={14} aria-hidden /> : <Ban size={14} aria-hidden />}
            <span>{label(id)}</span>
            <span className="sr-only">{kind === 'obs' ? ' (present)' : ' (ruled out)'}</span>
          </button>
          {onRemove && (
            <button className="chip x" disabled={disabled} onClick={() => onRemove(id)} aria-label={`Remove ${label(id)}`}>
              <X size={14} aria-hidden />
            </button>
          )}
        </span>
      ))}
    </div>
  );
}
