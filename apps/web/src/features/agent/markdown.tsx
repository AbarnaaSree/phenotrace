import type { ReactNode } from 'react';
import { blocks } from './blocks';

/** Inline: **bold** and `code`. React escapes everything; no HTML is ever injected. */
function inline(s: string): ReactNode[] {
  return s.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).filter(Boolean).map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**')) return <strong key={i}>{part.slice(2, -2)}</strong>;
    if (part.startsWith('`') && part.endsWith('`')) return <code key={i} className="mono">{part.slice(1, -1)}</code>;
    return part;
  });
}

/** The small Markdown subset agent answers use: paragraphs, bullets, tables, block quotes, bold and code. */
export function Markdown({ text }: { text: string }) {
  return (
    <div className="md">
      {blocks(text).map((b, i) => {
        if (b.kind === 'table') {
          return (
            <table key={i} className="md-table">
              <thead><tr>{b.head.map((c, j) => <th key={j}>{inline(c)}</th>)}</tr></thead>
              <tbody>{b.rows.map((r, k) => <tr key={k}>{r.map((c, j) => <td key={j}>{inline(c)}</td>)}</tr>)}</tbody>
            </table>
          );
        }
        if (b.kind === 'ul') return <ul key={i}>{b.items.map((t, k) => <li key={k}>{inline(t)}</li>)}</ul>;
        if (b.kind === 'quote') return <blockquote key={i}>{inline(b.text)}</blockquote>;
        if (b.kind === 'h') return <h4 key={i}>{inline(b.text)}</h4>;
        return <p key={i}>{inline(b.text)}</p>;
      })}
    </div>
  );
}
