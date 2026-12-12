import sharp from 'sharp';

/**
 * Embedded raster images of a PDF, decoded by pdfjs (any filter: DCT/JPEG,
 * Flate/PNG incl. predictors, CCITT, JBIG2, JPX…) and returned as PNG with
 * their page and top position (PDF user space, y grows upwards). Vector
 * drawings are not raster images and are not returned.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const importEsm = new Function('specifier', 'return import(specifier)') as (s: string) => Promise<unknown>;

export interface PdfImage {
  page: number;
  top: number;
  width: number;
  height: number;
  png: Buffer;
}

const mul = (m: number[], c: number[]) => [m[0] * c[0] + m[1] * c[2], m[0] * c[1] + m[1] * c[3], m[2] * c[0] + m[3] * c[2], m[2] * c[1] + m[3] * c[3], m[4] * c[0] + m[5] * c[2] + c[4], m[4] * c[1] + m[5] * c[3] + c[5]];

async function toPng(img: Any): Promise<Buffer | null> {
  if (!img?.data || !img.width || !img.height) return null;
  const channels = img.kind === 3 ? 4 : img.kind === 2 ? 3 : 1;
  let raw: Buffer;
  if (img.kind === 1) {
    // 1 bit per pixel, rows padded to whole bytes
    const rowBytes = Math.ceil(img.width / 8);
    raw = Buffer.alloc(img.width * img.height);
    for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) raw[y * img.width + x] = img.data[y * rowBytes + (x >> 3)] & (0x80 >> (x & 7)) ? 255 : 0;
  } else raw = Buffer.from(img.data.buffer, img.data.byteOffset, img.width * img.height * channels);
  return sharp(raw, { raw: { width: img.width, height: img.height, channels: channels as 1 | 3 | 4 } }).png().toBuffer();
}

/** Images of one already-open pdfjs page. */
export async function pageImages(pdfjs: Any, page: Any, pageNo: number, opts: { minSize?: number; max?: number } = {}): Promise<PdfImage[]> {
  const min = opts.minSize ?? 24;
  const out: PdfImage[] = [];
  const ops = await page.getOperatorList();
  const O = pdfjs.OPS;
  let ctm = [1, 0, 0, 1, 0, 0];
  const stack: number[][] = [];
  for (let i = 0; i < ops.fnArray.length; i++) {
    const fn = ops.fnArray[i];
    const args = ops.argsArray[i];
    if (fn === O.save) stack.push(ctm);
    else if (fn === O.restore) ctm = stack.pop() ?? [1, 0, 0, 1, 0, 0];
    else if (fn === O.transform) ctm = mul(args, ctm);
    else if (fn === O.paintImageXObject || fn === O.paintInlineImageXObject) {
      if (opts.max !== undefined && out.length >= opts.max) break;
      const img: Any =
        fn === O.paintInlineImageXObject ? args[0] : await new Promise((res) => (String(args[0]).startsWith('g_') ? page.commonObjs : page.objs).get(args[0], res));
      if (!img?.width || !img?.height || img.width < min || img.height < min) continue;
      const png = await toPng(img);
      if (png) out.push({ page: pageNo, top: Math.max(ctm[5], ctm[3] + ctm[5]), width: img.width, height: img.height, png });
    }
  }
  return out;
}

export async function openPdf(buffer: Buffer) {
  const pdfjs = (await importEsm('pdfjs-dist/legacy/build/pdf.mjs')) as Any;
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buffer), isEvalSupported: false, useSystemFonts: false, disableFontFace: true, isOffscreenCanvasSupported: false }).promise;
  return { pdfjs, doc };
}

/** The largest raster image of every page (a scanned or photographed page). */
export async function pdfPageScans(buffer: Buffer, maxPages = 200): Promise<PdfImage[]> {
  const { pdfjs, doc } = await openPdf(buffer);
  const out: PdfImage[] = [];
  for (let p = 1; p <= Math.min(doc.numPages, maxPages); p++) {
    const imgs = await pageImages(pdfjs, await doc.getPage(p), p, { minSize: 200 });
    const largest = imgs.sort((a, b) => b.width * b.height - a.width * a.height)[0];
    if (largest) out.push(largest);
  }
  return out;
}
