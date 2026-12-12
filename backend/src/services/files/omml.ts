/**
 * Word equations (Office Math Markup Language, OMML) -> readable linear text
 * and LaTeX. Only what is in the equation is converted; unknown elements keep
 * their text content, nothing is invented. The original OMML is stored next to
 * both forms so the teacher can always check the source.
 *
 * Linear form: fractions (a)/(b), powers x^(n), indices x_(i), roots √(x) /
 * root(n, x), n-ary operators ∑_(i=1)^(n), delimiters, functions, matrices.
 */

interface Node {
  name: string;
  attrs: Record<string, string>;
  children: Node[];
  text: string;
}

const decode = (t: string) =>
  t
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_m, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_m, d) => String.fromCodePoint(Number(d)))
    .replace(/&amp;/g, '&');

/** Minimal XML reader for one OMML fragment (no DTD, no comments needed). */
export function parseXml(xml: string): Node {
  const root: Node = { name: '#root', attrs: {}, children: [], text: '' };
  const stack: Node[] = [root];
  const re = /<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*"[^"]*")*)\s*(\/?)>|([^<]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) {
    const top = stack[stack.length - 1];
    if (m[5] !== undefined) {
      top.text += decode(m[5]);
      continue;
    }
    const [, close, name, attrText, selfClose] = m;
    if (close) {
      if (stack.length > 1) stack.pop();
      continue;
    }
    const attrs: Record<string, string> = {};
    for (const a of attrText.matchAll(/([\w:.-]+)\s*=\s*"([^"]*)"/g)) attrs[a[1]] = decode(a[2]);
    const node: Node = { name, attrs, children: [], text: '' };
    top.children.push(node);
    if (!selfClose) stack.push(node);
  }
  return root;
}

const child = (n: Node, name: string) => n.children.find((c) => c.name === name);
const prop = (n: Node, pr: string, key: string) => {
  const p = child(n, pr);
  const k = p && child(p, key);
  return k ? k.attrs['m:val'] ?? k.attrs.val : undefined;
};
const isProp = (name: string) => /Pr$/.test(name) || name === 'w:rPr' || name === 'm:ctrlPr';

type Mode = 'linear' | 'latex';

const NARY_LATEX: Record<string, string> = { '∑': '\\sum', '∏': '\\prod', '∐': '\\coprod', '∫': '\\int', '∬': '\\iint', '∭': '\\iiint', '∮': '\\oint', '⋃': '\\bigcup', '⋂': '\\bigcap' };
const FUNC_LATEX = new Set(['sin', 'cos', 'tan', 'cot', 'sec', 'csc', 'log', 'ln', 'exp', 'lim', 'max', 'min', 'arcsin', 'arccos', 'arctan', 'sinh', 'cosh', 'tanh', 'det']);
const ACC_LATEX: Record<string, string> = { '̂': '\\hat', '̃': '\\tilde', '̇': '\\dot', '̈': '\\ddot', '⃗': '\\vec', '̅': '\\bar', '̄': '\\bar' };

/** Wraps a linear sub-expression in parentheses unless it is a single token. */
const wrap = (s: string) => (/^[\p{L}\p{N}.,'′]+$/u.test(s) || /^\(.*\)$/.test(s) ? s : `(${s})`);
const latexEscape = (s: string) => s.replace(/([#$%&_{}])/g, '\\$1').replace(/\\(?![#$%&_{}a-zA-Z])/g, '\\textbackslash{}');

function render(n: Node, mode: Mode): string {
  const all = (x: Node | undefined) => (x ? x.children.filter((c) => !isProp(c.name)).map((c) => render(c, mode)).join('') : '');
  const L = mode === 'latex';
  switch (n.name) {
    case 'm:t':
    case 'w:t':
      return L ? latexEscape(n.text) : n.text;
    case 'm:f': {
      const num = all(child(n, 'm:num'));
      const den = all(child(n, 'm:den'));
      const type = prop(n, 'm:fPr', 'm:type');
      if (L) return type === 'lin' ? `${num}/${den}` : `\\frac{${num}}{${den}}`;
      return `${wrap(num)}/${wrap(den)}`;
    }
    case 'm:sSup': {
      const b = all(child(n, 'm:e'));
      const s = all(child(n, 'm:sup'));
      return L ? `{${b}}^{${s}}` : `${wrap(b)}^${wrap(s)}`;
    }
    case 'm:sSub': {
      const b = all(child(n, 'm:e'));
      const s = all(child(n, 'm:sub'));
      return L ? `{${b}}_{${s}}` : `${wrap(b)}_${wrap(s)}`;
    }
    case 'm:sSubSup': {
      const b = all(child(n, 'm:e'));
      const sub = all(child(n, 'm:sub'));
      const sup = all(child(n, 'm:sup'));
      return L ? `{${b}}_{${sub}}^{${sup}}` : `${wrap(b)}_${wrap(sub)}^${wrap(sup)}`;
    }
    case 'm:sPre': {
      const sub = all(child(n, 'm:sub'));
      const sup = all(child(n, 'm:sup'));
      const b = all(child(n, 'm:e'));
      return L ? `{}_{${sub}}^{${sup}}${b}` : `_${wrap(sub)}^${wrap(sup)}${wrap(b)}`;
    }
    case 'm:rad': {
      const deg = all(child(n, 'm:deg'));
      const e = all(child(n, 'm:e'));
      const hidden = prop(n, 'm:radPr', 'm:degHide');
      if (L) return deg && hidden !== '1' && hidden !== 'on' ? `\\sqrt[${deg}]{${e}}` : `\\sqrt{${e}}`;
      if (!deg || hidden === '1' || hidden === 'on') return `√${wrap(e)}`;
      if (deg === '3') return `∛${wrap(e)}`;
      return `root(${deg}, ${e})`;
    }
    case 'm:nary': {
      const chr = prop(n, 'm:naryPr', 'm:chr') ?? '∫';
      const sub = all(child(n, 'm:sub'));
      const sup = all(child(n, 'm:sup'));
      const e = all(child(n, 'm:e'));
      if (L) return `${NARY_LATEX[chr] ?? chr}${sub ? `_{${sub}}` : ''}${sup ? `^{${sup}}` : ''} ${e}`;
      return `${chr}${sub ? `_${wrap(sub)}` : ''}${sup ? `^${wrap(sup)}` : ''} ${e}`;
    }
    case 'm:d': {
      const beg = prop(n, 'm:dPr', 'm:begChr') ?? '(';
      const end = prop(n, 'm:dPr', 'm:endChr') ?? ')';
      const sep = prop(n, 'm:dPr', 'm:sepChr') ?? '|';
      const parts = n.children.filter((c) => c.name === 'm:e').map((c) => all(c));
      if (L) {
        const fix = (c: string) => (c === '{' ? '\\{' : c === '}' ? '\\}' : c === '' ? '.' : c);
        return `\\left${fix(beg)}${parts.join(sep === '|' ? ' \\mid ' : sep)}\\right${fix(end)}`;
      }
      return `${beg}${parts.join(sep)}${end}`;
    }
    case 'm:func': {
      const name = all(child(n, 'm:fName'));
      const e = all(child(n, 'm:e'));
      if (L) return FUNC_LATEX.has(name.trim()) ? `\\${name.trim()} ${e}` : `\\operatorname{${name}}${e}`;
      return `${name}${e.startsWith('(') ? '' : ' '}${e}`;
    }
    case 'm:acc': {
      const chr = prop(n, 'm:accPr', 'm:chr') ?? '̂';
      const e = all(child(n, 'm:e'));
      return L ? `${ACC_LATEX[chr] ?? '\\hat'}{${e}}` : `${wrap(e)}${chr}`;
    }
    case 'm:bar': {
      const e = all(child(n, 'm:e'));
      return L ? `\\overline{${e}}` : `bar(${e})`;
    }
    case 'm:limLow': {
      const e = all(child(n, 'm:e'));
      const lim = all(child(n, 'm:lim'));
      return L ? `${e}_{${lim}}` : `${e}_${wrap(lim)}`;
    }
    case 'm:limUpp': {
      const e = all(child(n, 'm:e'));
      const lim = all(child(n, 'm:lim'));
      return L ? `${e}^{${lim}}` : `${e}^${wrap(lim)}`;
    }
    case 'm:m': {
      const rows = n.children.filter((c) => c.name === 'm:mr').map((r) => r.children.filter((c) => c.name === 'm:e').map((c) => all(c)));
      if (L) return `\\begin{matrix}${rows.map((r) => r.join(' & ')).join(' \\\\ ')}\\end{matrix}`;
      return `matris(${rows.map((r) => r.join(', ')).join('; ')})`;
    }
    case 'm:eqArr': {
      const lines = n.children.filter((c) => c.name === 'm:e').map((c) => all(c));
      return L ? `\\begin{aligned}${lines.join(' \\\\ ')}\\end{aligned}` : lines.join('; ');
    }
    default:
      if (isProp(n.name)) return '';
      return n.children.filter((c) => !isProp(c.name)).map((c) => render(c, mode)).join('');
  }
}

export interface ConvertedEquation {
  linear: string;
  latex: string;
}

/** Converts one <m:oMath> or <m:oMathPara> block. */
export function convertOmml(xml: string): ConvertedEquation {
  const tree = parseXml(xml);
  const maths: Node[] = [];
  const collect = (n: Node) => {
    if (n.name === 'm:oMath') maths.push(n);
    else n.children.forEach(collect);
  };
  collect(tree);
  const roots = maths.length ? maths : tree.children;
  const clean = (s: string) => s.replace(/\s+/g, ' ').trim();
  return {
    linear: clean(roots.map((m) => render(m, 'linear')).join('; ')),
    latex: clean(roots.map((m) => render(m, 'latex')).join(' \\\\ ')),
  };
}
