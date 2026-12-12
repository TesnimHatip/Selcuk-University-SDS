import type { IExtractedQuestion } from '../../models/Phase4';

/**
 * Answers marked inside the question document (bold, highlighted, coloured or underlined option,
 * "✓ B)", "(doğru)" …). The document readers wrap formatted text in private-use characters; this
 * module removes them again and decides, per question, whether the formatting really singles out an
 * answer. Formatting that does not distinguish one option (everything bold, two options bold, one
 * stray bold word) is never turned into an answer.
 */
export type MarkKind = 'VURGU' | 'RENK' | 'KALIN' | 'ALTI_CIZILI' | 'ISARET';
export const MARK_LABELS: Record<MarkKind, string> = { VURGU: 'fosforlu/arka plan vurgusu', RENK: 'yazı rengi', KALIN: 'kalın yazı', ALTI_CIZILI: 'altı çizili yazı', ISARET: 'doğru işareti' };

const OPEN: Record<Exclude<MarkKind, 'ISARET'>, string> = { VURGU: '\uE001', RENK: '\uE002', KALIN: '\uE003', ALTI_CIZILI: '\uE004' };
const CLOSE = '\uE00F';
const KIND_OF = new Map(Object.entries(OPEN).map(([k, v]) => [v, k as MarkKind]));
const ANY_MARK = /[\uE001-\uE00F]/g;

export const wrapMarks = (text: string, kinds: Exclude<MarkKind, 'ISARET'>[]) => (kinds.length && text.trim() ? kinds.map((k) => OPEN[k]).join('') + text + CLOSE.repeat(kinds.length) : text);
export const stripMarks = (text: string) => text.replace(ANY_MARK, '');
/** Readable form for the optional AI step: ==highlight==, **bold**, __underline__, {{colour}}. */
export function marksToText(text: string): string {
  const open: Record<string, string> = { VURGU: '==', RENK: '{{', KALIN: '**', ALTI_CIZILI: '__' };
  const close: Record<string, string> = { VURGU: '==', RENK: '}}', KALIN: '**', ALTI_CIZILI: '__' };
  const stack: string[] = [];
  return text.replace(ANY_MARK, (ch) => {
    const kind = KIND_OF.get(ch);
    if (kind) {
      stack.push(kind);
      return open[kind];
    }
    const last = stack.pop();
    return last ? close[last] : '';
  });
}

export interface MarkedLine {
  text: string;
  /** Kinds active at every character of `text`. */
  at: MarkKind[][];
}
/** Splits a line into clean text and the formatting of each character; `carry` continues over lines. */
export function readMarks(raw: string, carry: MarkKind[] = []): MarkedLine & { carry: MarkKind[] } {
  const stack = [...carry];
  let text = '';
  const at: MarkKind[][] = [];
  for (const ch of raw) {
    const kind = KIND_OF.get(ch);
    if (kind) stack.push(kind);
    else if (ch === CLOSE) stack.pop();
    else {
      for (let i = 0; i < ch.length; i++) at.push([...stack]);
      text += ch;
    }
  }
  return { text, at, carry: stack };
}

/** Share (0..1) of the visible characters in [from, to) that carry the given formatting. */
function coverage(line: MarkedLine, from: number, to: number, kind: MarkKind) {
  let visible = 0;
  let marked = 0;
  for (let i = from; i < to; i++) {
    if (!/\S/.test(line.text[i] ?? ' ')) continue;
    visible++;
    if (line.at[i]?.includes(kind)) marked++;
  }
  return visible ? marked / visible : 0;
}

export interface OptionMarks {
  label: string;
  /** Formatting covering most of the option's text. */
  content: MarkKind[];
  /** Formatting on the option letter only. */
  letter: MarkKind[];
}

const KINDS: MarkKind[] = ['VURGU', 'RENK', 'KALIN', 'ALTI_CIZILI'];
export function optionMarks(line: MarkedLine, label: string, start: number, contentStart: number, end: number): OptionMarks {
  return {
    label,
    content: KINDS.filter((k) => coverage(line, contentStart, end, k) >= 0.6),
    letter: KINDS.filter((k) => coverage(line, start, contentStart, k) >= 0.6),
  };
}

const CHECK_BEFORE = /^\s*[✓✔☑→➔*]\s*(?=[A-Ea-e]\s*[).\-:])/;
const CHECK_AFTER = /\s*(?:[✓✔☑]|\(\s*(?:doğru|doğru cevap|cevap|\+)\s*\)|←.*)\s*$/i;
/** Removes an explicit tick such as "✓ B) …" or "B) … (doğru)"; returns whether one was present. */
export function takeTick(option: string): { text: string; ticked: boolean } {
  if (CHECK_BEFORE.test(option)) return { text: option.replace(CHECK_BEFORE, ''), ticked: true };
  if (CHECK_AFTER.test(option)) return { text: option.replace(CHECK_AFTER, ''), ticked: true };
  return { text: option, ticked: false };
}

/** Options singled out by one kind of formatting, or [] when it does not distinguish anything. */
function singledOut(marks: OptionMarks[], kind: MarkKind): string[] {
  const pick = (f: (m: OptionMarks) => MarkKind[]) => marks.filter((m) => f(m).includes(kind)).map((m) => m.label);
  const byContent = pick((m) => m.content);
  if (byContent.length && byContent.length < marks.length) return byContent;
  const byLetter = pick((m) => m.letter);
  return byLetter.length && byLetter.length < marks.length ? byLetter : [];
}

/**
 * Applies the formatting found per question. An answer written in words ("Cevap: B") always wins;
 * formatting is used when it marks exactly one option. Anything else is reported, not guessed.
 */
export function applyMarkedAnswers(items: IExtractedQuestion[], marks: Map<IExtractedQuestion, OptionMarks[]>): string[] {
  const warnings: string[] = [];
  const mc = items.filter((i) => i.options.length >= 2);
  const found = new Map<MarkKind, number>();
  const picks = new Map<IExtractedQuestion, { kind: MarkKind; labels: string[] }[]>();
  for (const item of mc) {
    const list = (marks.get(item) ?? []).slice(0, item.options.length);
    const rows: { kind: MarkKind; labels: string[] }[] = [];
    const ticks = list.filter((m) => m.content.includes('ISARET')).map((m) => m.label);
    if (ticks.length) rows.push({ kind: 'ISARET', labels: ticks });
    for (const kind of KINDS) {
      const labels = singledOut(list, kind);
      if (labels.length) rows.push({ kind, labels });
    }
    if (rows.length) picks.set(item, rows);
    for (const r of rows) if (r.labels.length === 1) found.set(r.kind, (found.get(r.kind) ?? 0) + 1);
  }
  let used = 0;
  for (const item of mc) {
    const rows = picks.get(item);
    if (!rows) continue;
    const single = rows.filter((r) => r.labels.length === 1);
    const letters = [...new Set(single.map((r) => r.labels[0]))];
    if (item.answerSource === 'BELGE' && item.answer.length) {
      if (letters.length === 1 && !item.answer.includes(letters[0])) {
        item.status = 'BELIRSIZ';
        item.notes.push(`Yazılı cevap (${item.answer.join('/')}) ile belgede işaretli şık (${letters[0]}, ${MARK_LABELS[single[0].kind]}) farklı; hangisinin doğru olduğunu seçin.`);
      }
      continue;
    }
    if (letters.length > 1) {
      item.status = 'BELIRSIZ';
      item.notes.push(`Belgede farklı biçimlerle farklı şıklar işaretlenmiş (${single.map((r) => `${r.labels[0]}: ${MARK_LABELS[r.kind]}`).join(', ')}); cevap alınmadı.`);
      continue;
    }
    if (letters.length === 0) {
      item.status = 'BELIRSIZ';
      item.notes.push(`Belgede birden fazla şık işaretli (${rows[0].labels.join(', ')}); tek cevap belirlenemediği için boş bırakıldı.`);
      continue;
    }
    const kind = single[0].kind;
    item.answer = letters;
    item.answerSource = 'BELGE_ISARET';
    item.answerMark = kind;
    used++;
    // A convention is consistent over the document; bold used once in a long exam is probably emphasis.
    const weak = (kind === 'KALIN' || kind === 'RENK' || kind === 'ALTI_CIZILI') && mc.length >= 4 && (found.get(kind) ?? 0) / mc.length < 0.5;
    if (weak) {
      item.status = 'BELIRSIZ';
      item.notes.push(`Bu şık ${MARK_LABELS[kind]} ile yazılmış, ancak belgedeki soruların çoğunda böyle bir işaret yok; vurgu amaçlı olabilir, kontrol edin.`);
    } else item.notes.push(`Cevap belgede ${MARK_LABELS[kind]} ile işaretli şıktan alındı.`);
  }
  if (used) warnings.push(`${used} sorunun cevabı belgede işaretli (kalın, vurgulu vb.) şıktan okundu; onaylamadan önce kontrol edin.`);
  const missing = mc.filter((i) => i.answer.length === 0).map((i) => i.question);
  if (missing.length) warnings.push(`Belgede cevabı bulunamayan sorular: ${missing.join(', ')}. Bu sorular tahmin edilmedi; cevabı siz girin.`);
  return warnings;
}
