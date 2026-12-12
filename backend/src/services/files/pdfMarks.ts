import type { MarkKind } from './answerMarks';

/**
 * Formatting of the text of one PDF page: bold fonts, coloured rectangles drawn behind the text
 * (how Word exports a highlight) and highlight annotations added in a PDF reader. Text colour is
 * not evaluated for PDF files.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
type Kind = Exclude<MarkKind, 'ISARET'>;
type Box = [number, number, number, number];

const mul = (m: number[], c: number[]) => [m[0] * c[0] + m[1] * c[2], m[0] * c[1] + m[1] * c[3], m[2] * c[0] + m[3] * c[2], m[2] * c[1] + m[3] * c[3], m[4] * c[0] + m[5] * c[2] + c[4], m[4] * c[1] + m[5] * c[3] + c[5]];
const norm = (a: number, b: number, c: number, d: number): Box => [Math.min(a, c), Math.min(b, d), Math.max(a, c), Math.max(b, d)];

/** "#rrggbb" or separate 0–255 components -> whether it is a light, clearly coloured background. */
function isHighlight(args: Any[]): boolean {
  let rgb: number[];
  if (typeof args[0] === 'string') {
    const m = /^#([0-9a-f]{6})$/i.exec(args[0]);
    if (!m) return false;
    rgb = [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16));
  } else rgb = [Number(args[0]), Number(args[1]), Number(args[2])];
  return Math.max(...rgb) >= 180 && Math.max(...rgb) - Math.min(...rgb) > 60;
}

export async function pdfMarkReader(pdfjs: Any, page: Any): Promise<(item: Any) => Kind[]> {
  const boxes: Box[] = [];
  try {
    // Annotations are read separately below; their own drawings use another coordinate system.
    const ops = await page.getOperatorList({ annotationMode: pdfjs.AnnotationMode.DISABLE });
    const O = pdfjs.OPS;
    const fills = new Set([O.fill, O.eoFill, O.fillStroke, O.eoFillStroke]);
    let ctm = [1, 0, 0, 1, 0, 0];
    let colored = false;
    const stack: { ctm: number[]; colored: boolean }[] = [];
    for (let i = 0; i < ops.fnArray.length; i++) {
      const fn = ops.fnArray[i];
      const args = ops.argsArray[i];
      if (fn === O.save) stack.push({ ctm, colored });
      else if (fn === O.restore) ({ ctm, colored } = stack.pop() ?? { ctm: [1, 0, 0, 1, 0, 0], colored: false });
      else if (fn === O.transform) ctm = mul(args, ctm);
      else if (fn === O.setFillRGBColor) colored = isHighlight(args);
      else if (fn === O.setFillGray || fn === O.setFillColorN || fn === O.setFillCMYKColor) colored = false;
      else if (fn === O.constructPath && colored && fills.has(args[0]) && args[2]) {
        const [x0, y0, x1, y1] = args[2] as number[];
        const a = mul([1, 0, 0, 1, x0, y0], ctm);
        const b = mul([1, 0, 0, 1, x1, y1], ctm);
        const box = norm(a[4], a[5], b[4], b[5]);
        // Page-wide coloured areas are design, not a marked answer.
        if (box[3] - box[1] < 60 && box[2] - box[0] > 4) boxes.push(box);
      }
    }
    for (const a of (await page.getAnnotations()) as Any[]) {
      if (a.subtype !== 'Highlight') continue;
      const q = a.quadPoints as ArrayLike<number> | undefined;
      if (q && q.length >= 8) {
        for (let k = 0; k + 7 < q.length; k += 8) {
          const xs = [q[k], q[k + 2], q[k + 4], q[k + 6]];
          const ys = [q[k + 1], q[k + 3], q[k + 5], q[k + 7]];
          boxes.push([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]);
        }
      } else if (a.rect) boxes.push(norm(a.rect[0], a.rect[1], a.rect[2], a.rect[3]));
    }
  } catch {
    /* formatting is an aid: without it the text is still read and answers are entered by hand */
  }
  const bold = new Map<string, boolean>();
  const isBold = (name: string) => {
    if (!bold.has(name)) {
      let value = false;
      try {
        const font = page.commonObjs.has(name) ? page.commonObjs.get(name) : null;
        value = !!font && (!!font.bold || !!font.black || /bold|black|heavy|semibold|demi/i.test(String(font.name ?? '')));
      } catch {
        value = false;
      }
      bold.set(name, value);
    }
    return bold.get(name)!;
  };
  return (item) => {
    const kinds: Kind[] = [];
    const x = item.transform[4] as number;
    const w = (item.width as number) || 0;
    const size = Math.hypot(item.transform[2], item.transform[3]) || 10;
    const mid = (item.transform[5] as number) + size * 0.3;
    const covered = boxes.reduce((s, b) => (mid >= b[1] && mid <= b[3] ? s + Math.max(0, Math.min(b[2], x + w) - Math.max(b[0], x)) : s), 0);
    if (w > 0 && covered / w > 0.6) kinds.push('VURGU');
    if (isBold(item.fontName)) kinds.push('KALIN');
    return kinds;
  };
}
