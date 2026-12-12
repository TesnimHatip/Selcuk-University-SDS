import { Download, FileText } from 'lucide-react';
import { Card, CardBody, CardHeader } from '../components/ui/Card';
import { PageHeader } from '../components/ui/PageHeader';
import { useAuth } from '../context/AuthContext';
import { modeFor } from '../components/layout/navigation';
import { buttonClasses } from '../components/ui/Button';

interface Guide {
  id: string;
  title: string;
  steps: [string, string][];
}
const DEAN: Guide = {
  id: 'dekanlik',
  title: 'Dekanlık',
  steps: [
    ['Dönemi açın', 'Akademik Dönemler ekranında dönemi ekleyin ve “Dönemi Aç” deyin.'],
    ['Bölüm başkanını atayın', 'Bölümler ve Başkanlar ekranında bölümü ekleyin, ardından “Başkan Ata” ile kişiyi seçin.'],
    ['Kuralları belirleyin', 'Değerlendirme Kuralları ekranında dönem içi ve dönem sonu ağırlıklarını, geçme notunu ve harf aralıklarını girin.'],
    ['Optik şablonu hazırlayın', 'Optik Form Şablonları ekranında sütunları girin; formun çizimi yanda anında değişir. Örnek dosyayla deneyip kaydedin.'],
    ['Dönemi kapatın ve arşivleyin', 'Dönem bitince “Dönemi Kapat”, notlar kesinleştikten sonra “Arşivle” deyin. Arşivleme geri alınamaz.'],
    ['İzleyin', 'Fakülte Raporu gönderilen raporların toplamını, İşlem Kayıtları ise kimin ne zaman ne yaptığını gösterir.'],
  ],
};
const HEAD: Guide = {
  id: 'bolum-baskanligi',
  title: 'Bölüm Başkanlığı',
  steps: [
    ['Dersleri alın', 'Bologna Dersleri ekranında dersleri resmî siteden veya dosyadan alın, değişiklikleri inceleyip onaylayın.'],
    ['Dersleri açın', 'Ders Açma ve Görevlendirme ekranında dönemi seçin, açılacak derslerde “Aç” deyin.'],
    ['Öğretim elemanı atayın', 'Aynı ekranda “Görevlendir” ile dersin sorumlularını seçin. Yardımcıları dersin sorumlusu atar.'],
    ['Hesapları yönetin', 'Kullanıcılar ekranından hesap açın ve şifre taleplerini yanıtlayın. Geçici şifreyi kişiye ayrı bir kanaldan iletin.'],
    ['Raporları inceleyin', 'Gelen Raporlar ekranında raporu açın. Düzeltme gerekiyorsa nedenini yazıp “Revizyon İste” deyin.'],
    ['Kendi derslerinize geçin', 'Üstteki “Öğretim Elemanı” düğmesi kendi derslerinizin menüsünü açar.'],
  ],
};
const TEACHER: Guide = {
  id: 'ogretim-elemani',
  title: 'Öğretim Elemanı',
  steps: [
    ['Sınavı oluşturun', 'Derslerim’den dersi açın, “Yeni Sınav” deyin, sınavı ve türünü seçin.'],
    ['Dosyaları yükleyin', 'Optik okuyucu dosyasını, sınıf listesini ve isterseniz soru kitapçığını yükleyin.'],
    ['Cevap anahtarını onaylayın', 'Anahtarı soru kitapçığındaki işaretli şıklardan okutun, elle girin veya optik anahtar satırından alın. Siz onaylamadan puanlama yapılmaz.'],
    ['Kitapçıkları eşleyin', 'Birden fazla kitapçık varsa B, C… kitapçığını yükleyip karşılaştırın; soru ve şık eşlemesini onaylayın.'],
    ['Eşleştirmeyi tamamlayın', 'Numarası okunamayan, çakışan veya kitapçığı belirsiz kayıtları tek tek çözün.'],
    ['Notları kontrol edin', 'Gerekirse puanı düzeltin veya bonus verin; gerekçe istenir ve kayda geçer.'],
    ['Sonuçları inceleyin', 'Sınıf, soru ve çıktı analizini, en iyi, orta ve zayıf kâğıtları görün; değerlendirme metnini yazın.'],
    ['Raporu gönderin', 'Dersin Raporlar sekmesinde raporu önizleyin ve “Bölüm Başkanlığına Gönder” deyin.'],
  ],
};
const ASSISTANT: Guide = {
  id: 'yardimci-ogretim-elemani',
  title: 'Yardımcı Öğretim Elemanı',
  steps: [
    ['Dersinizi açın', 'Yalnızca atandığınız dersler listelenir.'],
    ['Sınav işlemlerini yürütün', 'Dosya yükleme, cevap anahtarı, eşleştirme, puanlama ve analiz adımlarını öğretim elemanı gibi yaparsınız.'],
    ['Sorumluya kalan işler', 'Sınav silme, ağırlık planı, notları kesinleştirme, raporu gönderme ve yardımcı atama dersin sorumlusundadır.'],
    ['Kayıtlar', 'Yaptığınız her işlem kendi adınızla kaydedilir. Görev kaldırıldığında erişim hemen kapanır.'],
  ],
};
const IT: Guide = {
  id: 'bilgi-islem',
  title: 'Bilgi İşlem',
  steps: [
    ['Fakülteyi açın', 'Fakülteler ekranında fakülteyi ekleyin.'],
    ['Dekanlık hesabı oluşturun', 'Yönetici Hesapları ekranında fakülteyi seçerek hesabı ekleyin.'],
    ['Sorunları izleyin', 'Hata Kayıtları ekranında sunucu hatalarını ve reddedilen erişimleri inceleyin. Akademik kayıtlara erişim yoktur.'],
  ],
};

/** "Kullanım Kılavuzu": short steps on the screen, the illustrated guide as PDF and Word. */
export function HelpPage() {
  const { user } = useAuth();
  if (!user) return null;
  const mode = modeFor(user, '/kilavuz');
  const guides = user.role === 'BILGI_ISLEM' ? [IT] : user.role === 'DEKANLIK' ? [DEAN] : user.role === 'BOLUM_BASKANI' ? (mode === 'ders' ? [TEACHER, HEAD] : [HEAD, TEACHER]) : user.role === 'YARDIMCI_OGRETIM_ELEMANI' ? [ASSISTANT, TEACHER] : [TEACHER];
  return (
    <>
      <PageHeader title="Kullanım Kılavuzu" description="Ekran görüntülü ayrıntılı kılavuzu indirebilir veya kısa adımları buradan izleyebilirsiniz." />
      <div className="space-y-6">
        {guides.map((g) => (
          <Card key={g.id}>
            <CardHeader
              title={g.title}
              actions={
                <>
                  <a className={buttonClasses('primary', 'sm')} href={`/kilavuzlar/SDS-Kilavuz-${g.id}.pdf`} download><Download className="size-4" /> PDF Kılavuz</a>
                  <a className={buttonClasses('secondary', 'sm')} href={`/kilavuzlar/SDS-Kilavuz-${g.id}.docx`} download><FileText className="size-4" /> Word</a>
                </>
              }
            />
            <CardBody>
              <ol className="grid gap-x-8 gap-y-4 md:grid-cols-2">
                {g.steps.map(([title, text], i) => (
                  <li key={title} className="flex gap-3 text-sm">
                    <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-ink text-xs font-semibold text-gold-400">{i + 1}</span>
                    <span><span className="font-medium text-ink">{title}</span><span className="block text-ink-700">{text}</span></span>
                  </li>
                ))}
              </ol>
            </CardBody>
          </Card>
        ))}
      </div>
    </>
  );
}
