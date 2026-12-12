import { Code2, ImageOff } from 'lucide-react';
import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { api } from '../../lib/api';
import type { QuestionExtraction } from '../../types/phase4';

/**
 * Renders question text produced by the document reader:
 *  - ``` fenced blocks -> monospace code with indentation
 *  - "| a | b |" rows  -> table
 *  - ⟦Görsel g1⟧        -> the extracted image (fetched through the authorised API)
 *  - ⟦Denklem e1: …⟧    -> formula in linear form, with LaTeX and OMML source on demand
 * Nothing is added: unknown placeholders are shown as plain text.
 */

type Ctx = { examId: string; extraction: Pick<QuestionExtraction, '_id' | 'assets' | 'equations'> };

function AssetImage({ id, ctx }: { id: string; ctx: Ctx }) {
  const meta = ctx.extraction.assets?.find((a) => a.id === id);
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!meta?.previewable) return;
    let href: string | null = null;
    api
      .get(`/exams/${ctx.examId}/question-extractions/${ctx.extraction._id}/assets/${id}`, { responseType: 'blob' })
      .then((r) => setUrl((href = URL.createObjectURL(r.data as Blob))))
      .catch(() => setFailed(true));
    return () => {
      if (href) URL.revokeObjectURL(href);
    };
  }, [ctx.examId, ctx.extraction._id, id, meta?.previewable]);
  if (!meta || !meta.previewable || failed) {
    return (
      <span className="my-1 inline-flex items-center gap-2 rounded-md border border-dashed border-gold-400 bg-gold-50 px-2 py-1 text-xs text-gold-700">
        <ImageOff className="size-4" /> Görsel {id}: {meta ? `önizlenemiyor (${meta.originalType}); özgün belgede görüntüleyin` : 'kayıt bulunamadı'}
      </span>
    );
  }
  return url ? (
    <span className="my-2 block">
      <img src={url} alt={`Belgeden çıkarılan görsel ${id}`} className="max-h-72 max-w-full rounded border border-line" />
      <span className="text-xs text-muted">Görsel {id}{meta.page ? ` · sayfa ${meta.page}` : ''} · {meta.width}×{meta.height}</span>
    </span>
  ) : (
    <span className="text-xs text-muted">Görsel {id} yükleniyor…</span>
  );
}

function Equation({ id, linear, ctx }: { id: string; linear: string; ctx: Ctx }) {
  const [open, setOpen] = useState(false);
  const eq = ctx.extraction.equations?.find((e) => e.id === id);
  return (
    <span className="mx-0.5 inline-flex flex-col align-middle">
      <span className="inline-flex items-center gap-1 rounded-md border border-line bg-page px-2 py-0.5 font-serif text-[0.95rem] text-ink">
        {linear}
        {eq && (
          <button type="button" className="ml-1 text-xs text-gold-700 underline" onClick={() => setOpen((x) => !x)} aria-expanded={open}>
            {open ? 'Kaynağı gizle' : 'Kaynak'}
          </button>
        )}
      </span>
      {open && eq && (
        <span className="mt-1 block max-w-full rounded-md border border-line bg-white p-2 text-xs">
          <span className="block text-muted">LaTeX</span>
          <code className="block break-all whitespace-pre-wrap">{eq.latex || '—'}</code>
          <span className="mt-1 block text-muted">Özgün Word denklemi (OMML)</span>
          <code className="block max-h-40 overflow-auto break-all whitespace-pre-wrap">{eq.omml}</code>
        </span>
      )}
    </span>
  );
}

function Inline({ text, ctx }: { text: string; ctx: Ctx }) {
  const parts: ReactNode[] = [];
  const re = /⟦Görsel (g\d+)⟧|⟦Denklem (e\d+): ([^⟧]*)⟧/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    parts.push(m[1] ? <AssetImage key={m.index} id={m[1]} ctx={ctx} /> : <Equation key={m.index} id={m[2]} linear={m[3]} ctx={ctx} />);
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return <>{parts}</>;
}

const isRow = (l: string) => /^\|.*\|$/.test(l.trim());
const cellsOf = (l: string) => l.trim().slice(1, -1).split('|').map((c) => c.trim().replace(/¦/g, '|'));

export function RichQuestionText({ text, examId, extraction }: { text: string; examId: string; extraction: Ctx['extraction'] }) {
  const ctx: Ctx = { examId, extraction };
  const lines = text.split('\n');
  const blocks: ReactNode[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim() === '```') {
      const code: string[] = [];
      i++;
      while (i < lines.length && lines[i].trim() !== '```') code.push(lines[i++]);
      blocks.push(
        <pre key={`c${i}`} className="my-2 overflow-x-auto rounded-md border border-line bg-ink/[0.03] p-3 font-mono text-[0.85rem] leading-relaxed whitespace-pre text-ink" aria-label="Kod">
          <span className="mb-1 flex items-center gap-1 font-sans text-xs text-muted"><Code2 className="size-3.5" /> Kod (girinti korunmuştur)</span>
          {code.join('\n')}
        </pre>,
      );
      continue;
    }
    if (isRow(line)) {
      const rows: string[][] = [];
      while (i < lines.length && isRow(lines[i])) rows.push(cellsOf(lines[i++]));
      i--;
      const width = Math.max(...rows.map((r) => r.length));
      blocks.push(
        <div key={`t${i}`} className="my-2 overflow-x-auto">
          <table className="border-collapse text-sm">
            <tbody>
              {rows.map((r, ri) => (
                <tr key={ri} className={ri === 0 ? 'bg-page font-medium' : undefined}>
                  {Array.from({ length: width }, (_, ci) => (
                    <td key={ci} className="border border-line px-2 py-1 align-top">
                      <Inline text={r[ci] ?? ''} ctx={ctx} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }
    blocks.push(
      <Fragment key={`p${i}`}>
        <span className="block whitespace-pre-wrap">
          <Inline text={line} ctx={ctx} />
        </span>
      </Fragment>,
    );
  }
  return <div className="text-sm text-ink">{blocks}</div>;
}
