import { CheckCircle2, CloudDownload, FileUp, History, XCircle } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { ConfirmDialog, Dialog } from '../../components/ui/Dialog';
import { TextAreaField, TextField } from '../../components/ui/FormControls';
import { PageHeader } from '../../components/ui/PageHeader';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/States';
import { TBody, TD, TH, THead, TR, Table } from '../../components/ui/Table';
import { useToast } from '../../context/ToastContext';
import { getErrorMessage } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import { fullName } from '../../lib/roles';
import {
  departmentService,
  useDefinitionHistory,
  useDefinitions,
  useDepartmentMutation,
  useImport,
  useImports,
  useProviders,
} from '../../services/departmentService';
import type { BolognaImport, BolognaProviderId, FieldChange, ImportChangeType } from '../../types';
import { departmentCrumbs, useDepartmentContext } from './DepartmentLayout';

const CATEGORY = { ZORUNLU: 'Zorunlu', SECMELI: 'Seçmeli' } as const;
const STATUS_LABEL = { BEKLIYOR: 'Onay bekliyor', UYGULANDI: 'Uygulandı', REDDEDILDI: 'Reddedildi' } as const;
const STATUS_TONE = { BEKLIYOR: 'gold', UYGULANDI: 'success', REDDEDILDI: 'neutral' } as const;

function display(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  if (Array.isArray(value)) return value.map((o) => (typeof o === 'object' && o ? `${(o as { code: string }).code}: ${(o as { description: string }).description}` : String(o))).join('\n');
  if (typeof value === 'object') return Object.entries(value as Record<string, unknown>).map(([k, v]) => `${k}: ${v}`).join('\n') || '—';
  if (value === 'ZORUNLU' || value === 'SECMELI') return CATEGORY[value];
  return String(value);
}

// ------------------------------------------------------------------ catalogue + import

export function BolognaPage() {
  const { department } = useDepartmentContext();
  const toast = useToast();
  const navigate = useNavigate();
  const fileRef = useRef<HTMLInputElement>(null);
  const definitions = useDefinitions(department._id);
  const imports = useImports(department._id);
  const providers = useProviders(department._id);
  const [historyId, setHistoryId] = useState<string | null>(null);
  const [fetchOpen, setFetchOpen] = useState(false);
  const history = useDefinitionHistory(department._id, historyId);

  const fetchMutation = useDepartmentMutation((v: { provider: BolognaProviderId; programUrl?: string }) => departmentService.fetch(department._id, v.provider, v.programUrl));
  const [programUrl, setProgramUrl] = useState('');
  const fileMutation = useDepartmentMutation((file: File) => departmentService.importFile(department._id, file));

  const goToImport = (batch: BolognaImport) => navigate(`/bolum/bologna/${batch._id}`);

  return (
    <>
      <PageHeader
        title="Bologna Dersleri"
        description="Bölümün Bologna ders kataloğu. Değişiklikler onayınızla yeni sürüm olarak uygulanır."
        breadcrumbs={departmentCrumbs(department, 'Bologna Dersleri')}
        actions={
          <>
            <Button variant="secondary" icon={<CloudDownload className="size-4" />} onClick={() => setFetchOpen(true)}>
              Bologna'dan Dersleri Getir
            </Button>
            <Button icon={<FileUp className="size-4" />} loading={fileMutation.isPending} onClick={() => fileRef.current?.click()}>
              Dosyadan Bologna Verisi İçe Aktar
            </Button>
            <input
              ref={fileRef}
              type="file"
              accept=".xlsx,.csv,.json"
              className="hidden"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                try {
                  const r = await fileMutation.mutateAsync(file);
                  toast.success('Dosya okundu.', 'Değişiklikleri inceleyip onaylayın.');
                  goToImport(r.import);
                } catch (err) {
                  toast.error('Dosya içe aktarılamadı.', getErrorMessage(err));
                }
              }}
            />
          </>
        }
      />

      <Card className="mb-6">
        <CardHeader title="Ders kataloğu" description={`${definitions.data?.length ?? 0} ders tanımı`} />
        {definitions.isLoading && <LoadingState />}
        {definitions.error && <ErrorState error={definitions.error} onRetry={() => definitions.refetch()} />}
        {definitions.data && definitions.data.length === 0 && (
          <EmptyState title="Henüz Bologna dersi yok" description="Dersleri resmî servisten veya bir XLSX/CSV/JSON dosyasından içe aktarın." />
        )}
        {definitions.data && definitions.data.length > 0 && (
          <Table>
            <THead><TR><TH>Kod</TH><TH>Ders</TH><TH>Yarıyıl</TH><TH>Tür</TH><TH>Kredi / AKTS</TH><TH>T / U</TH><TH>ÖÇ</TH><TH>Sürüm</TH><TH /></TR></THead>
            <TBody>
              {definitions.data.map((d) => (
                <TR key={d._id}>
                  <TD className="font-semibold text-ink">{d.code}</TD>
                  <TD>
                    {d.name}
                    {d.sourceStatus === 'KAYNAKTA_YOK' && <Badge tone="danger" className="ml-2">Kaynakta bulunamadı</Badge>}
                    {d.source.type === 'SYNTHETIC' && <Badge className="ml-2">Sentetik</Badge>}{d.source.type === 'WEB' && <Badge tone="success" className="ml-2">Resmî site</Badge>}
                  </TD>
                  <TD>{d.semester ?? '—'}</TD>
                  <TD>{d.category ? CATEGORY[d.category] : '—'}</TD>
                  <TD>{d.credits ?? '—'} / {d.ects ?? '—'}</TD>
                  <TD>{d.theoryHours ?? '—'} / {d.practiceHours ?? '—'}</TD>
                  <TD>{d.outcomes.length}</TD>
                  <TD>v{d.version}</TD>
                  <TD><Button size="sm" variant="ghost" icon={<History className="size-4" />} onClick={() => setHistoryId(d._id)}>Geçmiş</Button></TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Card>

      <Card>
        <CardHeader title="İçe aktarma geçmişi" />
        {imports.data && imports.data.length === 0 && <EmptyState title="Henüz içe aktarma yapılmadı" />}
        {imports.data && imports.data.length > 0 && (
          <Table>
            <THead><TR><TH>Tarih</TH><TH>Kaynak</TH><TH>Durum</TH><TH>Yapan / Onaylayan</TH><TH /></TR></THead>
            <TBody>
              {imports.data.map((b) => (
                <TR key={b._id}>
                  <TD className="text-xs">{formatDateTime(b.createdAt)}</TD>
                  <TD>{b.source.label}</TD>
                  <TD><Badge tone={STATUS_TONE[b.status]}>{STATUS_LABEL[b.status]}</Badge>{b.status === 'UYGULANDI' && <span className="ml-2 text-xs text-muted">{b.appliedCount} değişiklik</span>}</TD>
                  <TD className="text-xs">{b.createdBy ? fullName(b.createdBy) : '—'}{b.decidedBy ? ` / ${fullName(b.decidedBy)}` : ''}</TD>
                  <TD className="text-right"><Link className="text-sm font-medium text-gold-700 hover:underline" to={`/bolum/bologna/${b._id}`}>İncele</Link></TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Card>

      <Dialog open={fetchOpen} onClose={() => setFetchOpen(false)} title="Bologna'dan Dersleri Getir" busy={fetchMutation.isPending}>
        <div className="space-y-3">
          {providers.data?.map((p) => (
            <div key={p.id} className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-line p-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-ink">{p.label}</p>
                {p.reason && <p className="text-xs text-muted">{p.reason}</p>}
                {p.needsUrl && p.available && (
                  <TextField
                    containerClassName="mt-2"
                    aria-label="Bologna program ders sayfası adresi"
                    placeholder="https://bolognayeni.selcuk.edu.tr/<program>/dersler"
                    value={programUrl || p.defaultUrl || ''}
                    onChange={(e) => setProgramUrl(e.target.value)}
                  />
                )}
              </div>
              <Button
                size="sm"
                disabled={!p.available}
                loading={fetchMutation.isPending && fetchMutation.variables?.provider === p.id}
                onClick={async () => {
                  try {
                    const r = await fetchMutation.mutateAsync({ provider: p.id, programUrl: p.needsUrl ? (programUrl || p.defaultUrl || '').trim() || undefined : undefined });
                    setFetchOpen(false);
                    toast.success('Veriler alındı.', 'Değişiklikleri inceleyip onaylayın.');
                    goToImport(r.import);
                  } catch (err) {
                    toast.error('Veriler alınamadı.', getErrorMessage(err));
                  }
                }}
              >
                Getir
              </Button>
            </div>
          ))}
          <p className="text-xs text-muted">Alınan veriler önce karşılaştırma ekranında gösterilir; onaylamadan hiçbir ders değişmez. Alternatif: XLSX, CSV veya JSON dosyası.</p>
        </div>
      </Dialog>

      <Dialog open={!!historyId} onClose={() => setHistoryId(null)} size="lg" title={history.data ? `${history.data.definition.code} — Sürüm geçmişi` : 'Sürüm geçmişi'}>
        {history.isLoading && <LoadingState />}
        <div className="space-y-3">
          {history.data?.versions.map((v) => (
            <Card key={v._id}>
              <CardBody className="space-y-2 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone="gold">v{v.version}</Badge>
                  <span>{v.changeType === 'OLUSTURULDU' ? 'Oluşturuldu' : 'Güncellendi'}</span>
                  <span className="text-xs text-muted">{formatDateTime(v.approvedAt)} · Onaylayan: {fullName(v.approvedBy)} · Kaynak: {v.source.label}</span>
                </div>
                {v.fieldChanges.length > 0 && <ChangesTable changes={v.fieldChanges} />}
                <p className="text-xs text-muted">Öğrenme çıktıları: {v.snapshot.outcomes.map((o) => o.code).join(', ') || '—'}</p>
              </CardBody>
            </Card>
          ))}
        </div>
      </Dialog>
    </>
  );
}

function ChangesTable({ changes }: { changes: FieldChange[] }) {
  return (
    <Table className="min-w-0 text-xs">
      <THead><TR><TH>Alan</TH><TH>Eski değer</TH><TH>Yeni değer</TH></TR></THead>
      <TBody>
        {changes.map((c) => (
          <TR key={c.field}>
            <TD className="font-medium text-ink">{c.label}</TD>
            <TD className="whitespace-pre-wrap text-danger">{display(c.oldValue)}</TD>
            <TD className="whitespace-pre-wrap text-success">{display(c.newValue)}</TD>
          </TR>
        ))}
      </TBody>
    </Table>
  );
}

// ------------------------------------------------------------------ review

const GROUPS: { type: ImportChangeType; title: string; description: string }[] = [
  { type: 'YENI', title: 'Yeni Dersler', description: 'Katalogda olmayan, kaynakta bulunan dersler.' },
  { type: 'GUNCELLENEN', title: 'Güncellenen Dersler', description: 'Kaynaktaki bilgileri katalogdan farklı olan dersler (alan bazında karşılaştırma).' },
  { type: 'DEGISMEYEN', title: 'Değişmeyen Dersler', description: 'Kaynakla birebir aynı olan dersler.' },
  { type: 'KAYNAKTA_YOK', title: 'Kaynakta Bulunamayan Dersler', description: 'Katalogda olup kaynakta yer almayan dersler. Seçerseniz silinmez, yalnızca "kaynakta bulunamadı" olarak işaretlenir.' },
];

export function ImportReviewPage() {
  const { department } = useDepartmentContext();
  const { importId = '' } = useParams();
  const toast = useToast();
  const navigate = useNavigate();
  const { data, isLoading, error, refetch } = useImport(department._id, importId);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [note, setNote] = useState('');
  const [confirm, setConfirm] = useState<'apply' | 'reject' | null>(null);
  const apply = useDepartmentMutation(() => departmentService.applyImport(department._id, importId, [...selected], note.trim() || undefined));
  const reject = useDepartmentMutation(() => departmentService.rejectImport(department._id, importId, note.trim() || undefined));

  useEffect(() => {
    if (data) setSelected(new Set(data.items.filter((i) => i.selected).map((i) => i.code)));
  }, [data]);

  const groups = useMemo(() => GROUPS.map((g) => ({ ...g, items: data?.items.filter((i) => i.changeType === g.type) ?? [] })), [data]);
  const pending = data?.status === 'BEKLIYOR';
  const toggle = (code: string) => setSelected((s) => {
    const next = new Set(s);
    if (next.has(code)) next.delete(code); else next.add(code);
    return next;
  });

  return (
    <>
      <PageHeader
        title="Bologna Değişikliklerini İncele"
        description={data ? `${data.source.label} · ${formatDateTime(data.createdAt)}` : undefined}
        breadcrumbs={[...departmentCrumbs(department, 'Bologna Dersleri').slice(0, 1), { label: 'Bologna Dersleri', to: '/bolum/bologna' }, { label: 'İnceleme' }]}
        actions={data && <Badge tone={STATUS_TONE[data.status]}>{STATUS_LABEL[data.status]}</Badge>}
      />
      {isLoading && <LoadingState />}
      {error && <ErrorState error={error} onRetry={() => refetch()} />}
      {data && (
        <>
          {data.source.type === 'SYNTHETIC' && (
            <div className="mb-4 rounded-lg border border-gold-300 bg-gold-50 px-4 py-3 text-sm text-ink">Bu veriler SENTETİK geliştirme verisidir; gerçek üniversite Bologna verisi değildir.</div>
          )}
          {data.warnings.length > 0 && (
            <Card className="mb-4">
              <CardHeader title={`Uyarılar (${data.warnings.length})`} />
              <CardBody className="max-h-48 space-y-1 overflow-y-auto text-xs text-ink-700">
                {data.warnings.map((w) => <p key={w}>{w}</p>)}
              </CardBody>
            </Card>
          )}
          <div className="mb-4 grid gap-3 sm:grid-cols-4">
            {groups.map((g) => (
              <Card key={g.type} className="p-4">
                <p className="text-xs text-muted">{g.title}</p>
                <p className="text-2xl font-semibold text-ink">{g.items.length}</p>
              </Card>
            ))}
          </div>
          {groups.map((g) => (
            <Card key={g.type} className="mb-4">
              <CardHeader title={`${g.title} (${g.items.length})`} description={g.description} />
              {g.items.length === 0 ? (
                <CardBody className="text-sm text-muted">Bu grupta ders yok.</CardBody>
              ) : (
                <div className="divide-y divide-line">
                  {g.items.map((item) => (
                    <div key={item.code} className="px-5 py-3">
                      <label className="flex items-center gap-3">
                        {g.type !== 'DEGISMEYEN' && (
                          <input type="checkbox" disabled={!pending} checked={selected.has(item.code)} onChange={() => toggle(item.code)} aria-label={`${item.code} uygula`} />
                        )}
                        <span className="font-semibold text-ink">{item.code}</span>
                        <span className="text-sm text-ink-700">{item.name}</span>
                        {item.incoming && (
                          <span className="text-xs text-muted">
                            {item.incoming.semester ? `${item.incoming.semester}. yarıyıl · ` : ''}
                            {item.incoming.category ? `${CATEGORY[item.incoming.category]} · ` : ''}
                            AKTS {item.incoming.ects ?? '—'} · {item.incoming.outcomes.length} öğrenme çıktısı
                          </span>
                        )}
                      </label>
                      {item.fieldChanges.length > 0 && <div className="mt-2"><ChangesTable changes={item.fieldChanges} /></div>}
                    </div>
                  ))}
                </div>
              )}
            </Card>
          ))}
          {pending ? (
            <Card>
              <CardBody className="space-y-3">
                <TextAreaField label="Onay notu (isteğe bağlı)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
                <div className="flex flex-wrap justify-end gap-2">
                  <Button variant="secondary" icon={<XCircle className="size-4" />} onClick={() => setConfirm('reject')}>Reddet</Button>
                  <Button icon={<CheckCircle2 className="size-4" />} disabled={selected.size === 0} onClick={() => setConfirm('apply')}>
                    Seçilen {selected.size} Değişikliği Onayla
                  </Button>
                </div>
              </CardBody>
            </Card>
          ) : (
            <Card><CardBody className="text-sm text-ink-700">{data.decidedBy ? `${fullName(data.decidedBy)} tarafından ${formatDateTime(data.decidedAt)} tarihinde ${STATUS_LABEL[data.status].toLocaleLowerCase('tr-TR')}.` : ''} {data.decisionNote}</CardBody></Card>
          )}
        </>
      )}
      <ConfirmDialog
        open={confirm === 'apply'}
        title="Değişiklikleri onayla"
        description={`${selected.size} ders için değişiklikler uygulanacak ve her biri için yeni sürüm oluşturulacak. Mevcut sınavlar ve geçmiş sonuçlar değişmez.`}
        confirmLabel="Onayla ve Uygula"
        loading={apply.isPending}
        onClose={() => setConfirm(null)}
        onConfirm={async () => {
          try {
            await apply.mutateAsync(undefined);
            toast.success('Bologna değişiklikleri uygulandı.');
            setConfirm(null);
            navigate('/bolum/bologna');
          } catch (err) {
            toast.error('Değişiklikler uygulanamadı.', getErrorMessage(err));
          }
        }}
      />
      <ConfirmDialog
        open={confirm === 'reject'}
        title="İçe aktarmayı reddet"
        description="Hiçbir ders kaydı değişmeyecek. İçe aktarma kaydı geçmişte kalır."
        confirmLabel="Reddet"
        tone="danger"
        loading={reject.isPending}
        onClose={() => setConfirm(null)}
        onConfirm={async () => {
          try {
            await reject.mutateAsync(undefined);
            toast.success('İçe aktarma reddedildi.');
            setConfirm(null);
            navigate('/bolum/bologna');
          } catch (err) {
            toast.error('İşlem yapılamadı.', getErrorMessage(err));
          }
        }}
      />
    </>
  );
}
