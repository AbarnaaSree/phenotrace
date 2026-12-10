// Parse the Markdown subset agent answers use into blocks. Pure (no React), so it is unit-tested in Node.
export type Block =
  | { kind: 'p' | 'quote' | 'h'; text: string }
  | { kind: 'ul'; items: string[] }
  | { kind: 'table'; head: string[]; rows: string[][] };

const isBullet = (t: string): boolean => /^[-*] /.test(t);
const isHeading = (t: string): boolean => /^#{1,4} /.test(t);
const startsBlock = (t: string): boolean => isBullet(t) || isHeading(t) || t.startsWith('|') || t.startsWith('>');
const cells = (row: string): string[] => row.replace(/^\||\|$/g, '').split('|').map((c) => c.trim());

export function blocks(text: string): Block[] {
  const lines = text.split('\n').map((l) => l.trim());
  const out: Block[] = [];
  let i = 0;
  // Every branch consumes at least one line, so the loop always ends (indented model text included).
  while (i < lines.length) {
    const l = lines[i];
    if (!l) { i++; continue; }
    if (l.startsWith('|')) {
      const rows: string[] = [];
      while (i < lines.length && lines[i].startsWith('|')) rows.push(lines[i++]);
      out.push({ kind: 'table', head: cells(rows[0]), rows: rows.slice(1).filter((r) => !/^\|?\s*:?-{2,}/.test(r)).map(cells) });
    } else if (isBullet(l)) {
      const items: string[] = [];
      while (i < lines.length && isBullet(lines[i])) items.push(lines[i++].slice(2));
      out.push({ kind: 'ul', items });
    } else if (l.startsWith('>')) {
      const q: string[] = [];
      while (i < lines.length && lines[i].startsWith('>')) q.push(lines[i++].replace(/^>\s?/, ''));
      out.push({ kind: 'quote', text: q.join(' ') });
    } else if (isHeading(l)) {
      out.push({ kind: 'h', text: l.replace(/^#+ /, '') });
      i++;
    } else {
      const para = [lines[i++]];
      while (i < lines.length && lines[i] && !startsBlock(lines[i])) para.push(lines[i++]);
      out.push({ kind: 'p', text: para.join(' ') });
    }
  }
  return out;
}
