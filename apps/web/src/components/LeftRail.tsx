import { Bot, FolderOpen, GitBranch, Network, Route } from 'lucide-react';
import type { Stop } from '../state/workbench';
import { findingsSummary } from '../state/format';

interface Props {
  stop: Stop;
  onStop: (s: Stop) => void;
  observed: number;
  excluded: number;
}

const ITEMS: { id: Stop; n: number; label: string; Icon: typeof Route }[] = [
  { id: 'case', n: 1, label: 'Case', Icon: FolderOpen },
  { id: 'why', n: 2, label: 'Why', Icon: Route },
  { id: 'whatif', n: 3, label: 'What-If', Icon: GitBranch },
  { id: 'graph', n: 4, label: 'Graph', Icon: Network },
  { id: 'agent', n: 5, label: 'Agent', Icon: Bot },
];

export function LeftRail({ stop, onStop, observed, excluded }: Props) {
  return (
    <nav className="rail" aria-label="Steps">
      {ITEMS.map(({ id, n, label, Icon }) => (
        <button
          key={id}
          className="nav-item"
          aria-current={stop === id ? 'page' : undefined}
          aria-label={`${n}. ${label}`}
          onClick={() => onStop(id)}
        >
          <span className="nav-num" aria-hidden>{n}</span>
          <Icon size={16} aria-hidden />
          <span className="nav-label">{label}</span>
        </button>
      ))}
      <div className="rail-summary">
        <strong>Current case</strong>
        <div className="num">{findingsSummary(observed, excluded)}</div>
      </div>
    </nav>
  );
}
