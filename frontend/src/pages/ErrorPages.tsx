import { FileQuestion, ShieldX } from 'lucide-react';
import { ButtonLink } from '../components/ui/Button';
import { Card } from '../components/ui/Card';

function ErrorScreen({ icon, code, title, text }: { icon: React.ReactNode; code: string; title: string; text: string }) {
  return (
    <Card className="mx-auto mt-6 max-w-xl px-6 py-14 text-center">
      <div className="mx-auto mb-5 flex size-14 items-center justify-center rounded-full border border-gold-200 bg-gold-50 text-gold-700">
        {icon}
      </div>
      <p className="text-sm font-semibold text-gold-700">{code}</p>
      <h1 className="mt-1 text-2xl font-semibold text-ink">{title}</h1>
      <p className="mx-auto mt-2 max-w-sm text-sm text-muted">{text}</p>
      <ButtonLink to="/" className="mt-6">
        Ana Sayfaya Dön
      </ButtonLink>
    </Card>
  );
}

export function NotFoundPage() {
  return (
    <ErrorScreen
      icon={<FileQuestion className="size-7" />}
      code="404"
      title="Sayfa bulunamadı"
      text="Aradığınız sayfa taşınmış, silinmiş veya hiç var olmamış olabilir."
    />
  );
}

export function ForbiddenPage({ text }: { text?: string }) {
  return (
    <ErrorScreen
      icon={<ShieldX className="size-7" />}
      code="403"
      title="Erişim yetkiniz yok"
      text={text ?? 'Bu sayfayı görüntüleme yetkiniz bulunmuyor. Bir hata olduğunu düşünüyorsanız biriminizin yöneticisine başvurun.'}
    />
  );
}
