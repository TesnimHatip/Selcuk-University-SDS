import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Download, FileImage, Trash2, UploadCloud } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Badge } from '../../components/ui/Badge';
import { Button, ButtonLink } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { ConfirmDialog } from '../../components/ui/Dialog';
import { SelectField, TextField } from '../../components/ui/FormControls';
import { PageHeader } from '../../components/ui/PageHeader';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/States';
import { Table, TBody, TD, TH, THead, TR } from '../../components/ui/Table';
import { useToast } from '../../context/ToastContext';
import { getErrorMessage } from '../../lib/api';
import { examPath } from '../../lib/exams';
import { examKeys, useExam } from '../../services/examService';
import { p4, p4Keys } from '../../services/phase4Service';
import type { OmrScan } from '../../types/phase4';

const FLAG = { OK: '', BOS: 'Boş', COKLU: 'Çoklu', BELIRSIZ: 'Belirsiz' } as const;

function ScanReview({ examId, scan, onDone, writable, questionCount }: { examId: string; scan: OmrScan; onDone: (scans: OmrScan[]) => void; writable: boolean; questionCount: number | null }) {
  const toast = useToast();
  const [img, setImg] = useState<string | null>(null);
  const [number, setNumber] = useState(scan.studentNumber ?? '');
  const [booklet, setBooklet] = useState(scan.bookletType ?? '');
  const [answers, setAnswers] = useState<string[]>(scan.answers);
  // Show the answered range (or the exam's question count) instead of the whole form.
  const shown = Math.max(questionCount ?? 0, scan.answers.reduce((m, a, i) => (a !== '' || scan.flags[i] === 'BELIRSIZ' ? i + 1 : m), 0));
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let url: string | null = null;
    p4.omrImage(examId, scan._id).then((u) => setImg((url = u))).catch(() => setImg(null));
    setNumber(scan.studentNumber ?? '');
    setBooklet(scan.bookletType ?? '');
    setAnswers(scan.answers);
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [examId, scan._id]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    setBusy(true);
    try {
      const changed = answers.map((v, i) => ({ question: i + 1, value: v })).filter((a, i) => a.value !== scan.answers[i]);
      const scans = await p4.omrReview(examId, scan._id, {
        studentNumber: number.trim() || null,
        bookletType: booklet || null,
        answers: changed,
      });
      toast.success('Form kontrol edildi.');
      onDone(scans);
    } catch (e) {
      toast.error('Kaydedilemedi.', getErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="mt-4">
      <CardHeader title={`Optik Okuma Kontrolü — ${scan.fileName}`} description="Belirsiz işaretler sarı gösterilir. Görüntüye bakarak düzeltin; onayladığınızda form “kontrol edildi” olur." />
      <CardBody className="grid gap-5 lg:grid-cols-2">
        <div className="max-h-[80vh] overflow-auto rounded-lg border border-line bg-page">
          {img ? <img src={img} alt={`${scan.fileName} görüntüsü`} className="w-full" /> : <p className="p-4 text-sm text-muted">Görüntü yükleniyor...</p>}
        </div>
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField
              label="Öğrenci numarası"
              value={number}
              inputMode="numeric"
              onChange={(e) => setNumber(e.target.value.replace(/[^\d]/g, ''))}
              error={scan.studentNumberStatus === 'BELIRSIZ' && !scan.reviewed ? 'Okuma belirsiz — kontrol edin.' : undefined}
              disabled={!writable || scan.imported}
            />
            <SelectField label="Kitapçık" value={booklet} onChange={(e) => setBooklet(e.target.value)} disabled={!writable || scan.imported} error={scan.bookletStatus === 'BELIRSIZ' && !scan.reviewed ? 'Okuma belirsiz — kontrol edin.' : undefined}>
              <option value="">Yok / işaretlenmemiş</option>
              {['A', 'B', 'C', 'D'].map((b) => <option key={b} value={b}>{b}</option>)}
            </SelectField>
          </div>
          <div className="grid grid-cols-2 gap-1 sm:grid-cols-4">
            {answers.slice(0, shown || answers.length).map((v, i) => {
              const f = scan.flags[i];
              return (
                <label key={i} className={`flex items-center gap-1 rounded-md border px-2 py-1 text-sm ${f === 'BELIRSIZ' && !scan.reviewed ? 'border-gold-400 bg-gold-50' : f === 'COKLU' ? 'border-danger/30 bg-danger-soft' : 'border-line'}`}>
                  <span className="w-7 text-muted tabular-nums">{i + 1}</span>
                  <select
                    aria-label={`Soru ${i + 1}`}
                    value={v}
                    disabled={!writable || scan.imported}
                    onChange={(e) => setAnswers((a) => a.map((x, j) => (j === i ? e.target.value : x)))}
                    className="flex-1 rounded border-0 bg-transparent text-sm"
                  >
                    <option value="">Boş</option>
                    {['A', 'B', 'C', 'D', 'E'].map((L) => <option key={L} value={L}>{L}</option>)}
                    <option value="*">Geçersiz (*)</option>
                  </select>
                  {FLAG[f] && <span className="text-xs text-muted">{FLAG[f]}</span>}
                </label>
              );
            })}
          </div>
          {scan.corrections.length > 0 && <p className="text-xs text-muted">Düzeltmeler: {scan.corrections.map((c) => `${c.field}: "${c.from}" → "${c.to}"`).join('; ')}</p>}
          <div className="flex justify-end">
            <Button variant="success" icon={<Check className="size-4" />} loading={busy} disabled={!writable || scan.imported} onClick={save}>Kontrol Ettim, Onayla</Button>
          </div>
        </div>
      </CardBody>
    </Card>
  );
}

/** /sinavlar/:examId/optik-tara — scanned optical forms and their review. */
export function OmrPage() {
  const { examId = '' } = useParams();
  const toast = useToast();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const exam = useExam(examId);
  const scans = useQuery({ queryKey: p4Keys.omr(examId), queryFn: () => p4.omrScans(examId) });
  const formInfo = useQuery({ queryKey: [...p4Keys.omr(examId), 'form'], queryFn: () => p4.omrFormInfo(examId) });
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [toDelete, setToDelete] = useState<OmrScan | null>(null);

  if (exam.isLoading || scans.isLoading) return <LoadingState />;
  if (exam.error || !exam.data) return <Card><ErrorState error={exam.error} /></Card>;
  const e = exam.data;
  const writable = e.access?.writable !== false;
  const list = scans.data ?? [];
  const pendingImport = list.filter((s) => !s.imported);
  const toReview = pendingImport.filter((s) => s.needsReview).length;
  const setScans = (s: OmrScan[]) => qc.setQueryData(p4Keys.omr(examId), s);

  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    const arr = [...files];
    const heic = arr.find((f) => /\.(heic|heif)$/i.test(f.name));
    if (heic) return toast.error(`${heic.name}: HEIC/HEIF desteklenmiyor.`, 'Telefonda kamera biçimini “En Uyumlu” (JPG) yapın veya fotoğrafı JPG’ye çevirin.');
    const bad = arr.find((f) => !/\.(jpe?g|png|pdf)$/i.test(f.name));
    if (bad) return toast.error(`${bad.name}: yalnızca JPG, JPEG, PNG veya PDF yüklenebilir.`);
    setBusy('upload');
    setProgress(0);
    try {
      const r = await p4.omrUpload(examId, arr, setProgress);
      setScans(r.data.scans);
      setWarnings(r.data.warnings);
      toast.success(r.message);
    } catch (err) {
      toast.error('Formlar okunamadı.', getErrorMessage(err));
    } finally {
      setBusy(null);
      if (input.current) input.current.value = '';
    }
  };

  const doImport = async (replace: boolean) => {
    setBusy('import');
    try {
      const r = await p4.omrImport(examId, replace);
      qc.setQueryData(examKeys.detail(examId), r.data.exam);
      qc.invalidateQueries({ queryKey: p4Keys.omr(examId) });
      toast.success(r.message, r.data.warnings[0]);
      setConfirmReplace(false);
      navigate(examPath(examId, 1));
    } catch (err) {
      if ((err as { response?: { data?: { code?: string } } }).response?.data?.code === 'REPLACE_CONFIRMATION_REQUIRED') setConfirmReplace(true);
      else toast.error('Aktarılamadı.', getErrorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const sel = list.find((s) => s._id === selected) ?? null;
  const showExamCode = list.some((s) => s.examCode || s.examCodeStatus === 'BELIRSIZ');

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: 'Derslerim', to: '/dersler' }, { label: e.course.courseCode, to: `/dersler/${e.course._id}` }, { label: e.label, to: examPath(examId) }, { label: 'Form görüntüleri' }]}
        title="Form Görüntülerinden Okuma"
        description="Taranmış formlardaki işaretler görüntü işlemeyle okunur (yapay zekâ kullanılmaz); emin olunamayan işaretleri ve kitapçık türünü siz seçersiniz. Puanlama, onayladığınız cevap anahtarıyla yapılır."
        actions={<ButtonLink to={examPath(examId, 1)} variant="secondary">Sınava Dön</ButtonLink>}
      />
      <div className="space-y-4">
        <Card>
          <CardBody className="flex flex-wrap items-center gap-3">
            <Button variant="secondary" icon={<Download className="size-4" />} onClick={() => p4.omrForm(examId, 'pdf').catch((err) => toast.error('İndirilemedi.', getErrorMessage(err)))}>Boş Optik Form (PDF)</Button>
            <Button variant="ghost" icon={<Download className="size-4" />} onClick={() => p4.omrForm(examId, 'png').catch((err) => toast.error('İndirilemedi.', getErrorMessage(err)))}>PNG</Button>
            <p className="text-sm text-muted">Yalnızca bu formun köşe işaretli baskısı okunabilir.</p>
            <div className="ml-auto">
              <input ref={input} type="file" multiple accept=".jpg,.jpeg,.png,.pdf" className="hidden" onChange={(ev) => upload(ev.target.files)} />
              <Button icon={<UploadCloud className="size-4" />} loading={busy === 'upload'} disabled={!writable || !!busy} onClick={() => input.current?.click()}>
                {busy === 'upload' ? `Yükleniyor %${progress}` : 'Form Görüntüleri Yükle'}
              </Button>
            </div>
          </CardBody>
          {formInfo.data && (
            <div className="border-t border-line px-5 py-3 text-sm text-ink-700" data-testid="omr-form-info">
              <span className="font-medium text-ink">Kullanılan form: {formInfo.data.name}{formInfo.data.version ? ` (sürüm ${formInfo.data.version})` : ''}</span>
              <span className="text-muted"> · {formInfo.data.source === 'SINAV' ? 'sınavın optik şablonu' : formInfo.data.source === 'VARSAYILAN' ? 'fakültenin varsayılan şablonu (Dekanlık)' : 'yerleşik SDS formu'}</span>
              <span className="block text-muted">
                Öğrenci numarası {formInfo.data.studentNumberDigits} hane{formInfo.data.nameBox ? ', ad soyad ve imza (elle yazılır)' : ''}{formInfo.data.booklets.length ? `, kitapçık ${formInfo.data.booklets.join('/')}` : ''}{formInfo.data.examCodeDigits ? `, sınav kodu ${formInfo.data.examCodeDigits} hane` : ''}, en çok {formInfo.data.maxQuestions} soru, {formInfo.data.options.length} şık. Boş form bu sınavın soru sayısıyla basılır.
              </span>
            </div>
          )}
          {!e.questionCount && <p className="px-5 pb-4 text-sm text-muted">Cevap anahtarı henüz girilmediği için formdaki tüm soru alanları okunur; sondaki boş sorular aktarımda atılır.</p>}
        </Card>
        {warnings.length > 0 && (
          <Card className="p-4 text-sm text-gold-700">{warnings.slice(0, 10).map((w) => <p key={w}>{w}</p>)}</Card>
        )}

        <Card>
          <CardHeader
            title={`Okunan formlar (${list.length})`}
            description={toReview ? `${toReview} form kontrol bekliyor.` : pendingImport.length ? 'Tüm formlar kontrol edildi; sınava aktarabilirsiniz.' : undefined}
            actions={<Button loading={busy === 'import'} disabled={!writable || !pendingImport.length || toReview > 0 || !!busy} onClick={() => doImport(false)}>Sınava Aktar ({pendingImport.length})</Button>}
          />
          {list.length === 0 ? (
            <EmptyState icon={<FileImage className="size-6" />} title="Henüz form yüklenmedi" />
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <THead>
                  <TR><TH>Dosya</TH><TH>Öğrenci no</TH><TH>Kitapçık</TH>{showExamCode && <TH>Sınav kodu</TH>}<TH>Boş / Çoklu / Belirsiz</TH><TH>Güven</TH><TH>Durum</TH><TH /></TR>
                </THead>
                <TBody>
                  {list.map((s) => (
                    <TR key={s._id} className={s._id === selected ? 'bg-gold-50/40' : undefined}>
                      <TD className="max-w-56 truncate">{s.fileName}</TD>
                      <TD className="tabular-nums">{s.studentNumber ?? '—'} {s.studentNumberStatus === 'BELIRSIZ' && !s.reviewed && <Badge tone="gold">Belirsiz</Badge>} {s.duplicateNumber && <Badge tone="danger">Tekrar</Badge>}</TD>
                      <TD>{s.bookletType ?? '—'} {s.bookletStatus === 'BELIRSIZ' && !s.reviewed && <Badge tone="gold">Belirsiz</Badge>}</TD>
                      {showExamCode && <TD className="tabular-nums">{s.examCode ?? '—'} {s.examCodeStatus === 'BELIRSIZ' && <Badge tone="gold">Belirsiz</Badge>}</TD>}
                      <TD className="tabular-nums">{s.flags.filter((f) => f === 'BOS').length} / {s.flags.filter((f) => f === 'COKLU').length} / {s.flags.filter((f) => f === 'BELIRSIZ').length}</TD>
                      <TD className="tabular-nums">%{Math.round(s.confidence * 100)}</TD>
                      <TD>{s.imported ? <Badge tone="dark">Aktarıldı</Badge> : s.needsReview ? <Badge tone="gold">Kontrol bekliyor</Badge> : s.reviewed ? <Badge tone="success">Kontrol edildi</Badge> : <Badge>Okundu</Badge>}</TD>
                      <TD className="flex gap-1">
                        <Button size="sm" variant="secondary" onClick={() => setSelected(s._id)}>İncele</Button>
                        {!s.imported && writable && <Button size="sm" variant="ghost" aria-label="Sil" icon={<Trash2 className="size-4" />} onClick={() => setToDelete(s)} />}
                      </TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            </div>
          )}
        </Card>
        {sel && <ScanReview examId={examId} scan={sel} writable={writable} questionCount={e.questionCount} onDone={(s) => setScans(s)} />}
      </div>
      <ConfirmDialog
        open={confirmReplace}
        title="Mevcut optik veriler değişecek"
        description="Sınavda daha önce yüklenmiş optik veriler var. Aktarım eşleştirme ve puanlama adımlarını sıfırlar. Devam edilsin mi?"
        confirmLabel="Evet, Aktar"
        onConfirm={() => doImport(true)}
        onClose={() => setConfirmReplace(false)}
        loading={busy === 'import'}
      />
      <ConfirmDialog
        open={!!toDelete}
        title="Form silinsin mi?"
        description={toDelete?.fileName}
        confirmLabel="Sil"
        tone="danger"
        onConfirm={async () => {
          if (!toDelete) return;
          try {
            setScans(await p4.omrDelete(examId, toDelete._id));
            if (selected === toDelete._id) setSelected(null);
          } catch (err) {
            toast.error('Silinemedi.', getErrorMessage(err));
          }
          setToDelete(null);
        }}
        onClose={() => setToDelete(null)}
      />
    </>
  );
}
