/**
 * Word writes automatic list numbers ("1.", "A)") only as a reference to numbering.xml, so a reader
 * of the paragraph text never sees them. This pass computes the number the reader sees in Word and
 * puts it into the paragraph as plain text. Only decimal and letter formats are handled; bullets and
 * other formats stay untouched.
 */
interface Level {
  fmt: string;
  text: string;
  start: number;
}

const attr = (xml: string, tag: string, name = 'w:val') => new RegExp(`<w:${tag}\\b[^>]*${name}="([^"]*)"`).exec(xml)?.[1];

function letterOf(n: number, upper: boolean) {
  const c = String.fromCharCode(64 + (((n - 1) % 26) + 1)).repeat(Math.floor((n - 1) / 26) + 1);
  return upper ? c : c.toLowerCase();
}
const render = (fmt: string, n: number): string | null => (fmt === 'decimal' || fmt === 'decimalZero' ? String(n) : fmt === 'upperLetter' ? letterOf(n, true) : fmt === 'lowerLetter' ? letterOf(n, false) : null);

export function numberedDocx(xml: string, numbering: string | null): string {
  if (!numbering || !/<w:numPr>/.test(xml)) return xml;
  const abstracts = new Map<string, Map<number, Level>>();
  for (const a of numbering.matchAll(/<w:abstractNum\b[^>]*w:abstractNumId="(\d+)"[\s\S]*?<\/w:abstractNum>/g)) {
    const levels = new Map<number, Level>();
    for (const l of a[0].matchAll(/<w:lvl\b[^>]*w:ilvl="(\d+)"[\s\S]*?<\/w:lvl>/g)) {
      levels.set(Number(l[1]), { fmt: attr(l[0], 'numFmt') ?? 'bullet', text: attr(l[0], 'lvlText') ?? '', start: Number(attr(l[0], 'start') ?? 1) });
    }
    abstracts.set(a[1], levels);
  }
  const nums = new Map<string, { abstract: string; restart: Map<number, number> }>();
  for (const n of numbering.matchAll(/<w:num\b[^>]*w:numId="(\d+)"[\s\S]*?<\/w:num>/g)) {
    const restart = new Map<number, number>();
    for (const o of n[0].matchAll(/<w:lvlOverride\b[^>]*w:ilvl="(\d+)"[\s\S]*?<\/w:lvlOverride>/g)) {
      const s = attr(o[0], 'startOverride');
      if (s) restart.set(Number(o[1]), Number(s));
    }
    nums.set(n[1], { abstract: attr(n[0], 'abstractNumId') ?? '', restart });
  }
  // Lists share their counters per abstract definition; a list with its own start value counts alone.
  const counters = new Map<string, Map<number, number>>();
  return xml.replace(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/g, (p) => {
    const pr = /<w:numPr>([\s\S]*?)<\/w:numPr>/.exec(p);
    if (!pr) return p;
    const numId = attr(pr[1], 'numId');
    const ilvl = Number(attr(pr[1], 'ilvl') ?? 0);
    const num = numId ? nums.get(numId) : undefined;
    const levels = num && abstracts.get(num.abstract);
    const level = levels?.get(ilvl);
    if (!num || !levels || !level || render(level.fmt, 1) === null) return p;
    const key = num.restart.size ? `n${numId}` : `a${num.abstract}`;
    const c = counters.get(key) ?? new Map<number, number>();
    counters.set(key, c);
    c.set(ilvl, (c.get(ilvl) ?? (num.restart.get(ilvl) ?? level.start) - 1) + 1);
    for (const deeper of [...c.keys()]) if (deeper > ilvl) c.delete(deeper);
    const label = level.text.replace(/%(\d)/g, (_m, d: string) => {
      const l = Number(d) - 1;
      const def = levels.get(l);
      return def ? render(def.fmt, c.get(l) ?? def.start) ?? '' : '';
    });
    const run = `<w:r><w:t xml:space="preserve">${label.replace(/&/g, '&amp;').replace(/</g, '&lt;')} </w:t></w:r>`;
    return p.replace(/(<w:p\b[^>]*>(?:\s*<w:pPr>[\s\S]*?<\/w:pPr>)?)/, (head) => head.replace(/<w:numPr>[\s\S]*?<\/w:numPr>/, '') + run);
  });
}
