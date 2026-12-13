/** Texts of the public information pages: roles and short guides. General information only. */

export interface RoleInfo {
  id: string;
  title: string;
  /** One sentence: what this role is for. */
  about: string;
  does: string[];
  limits: string;
}

export const ROLES: RoleInfo[] = [
  {
    id: 'dekanlik',
    title: 'Dekanlık',
    about: 'Fakültenin dönemlerini, bölümlerini ve ortak kurallarını yönetir.',
    does: ['Akademik dönemi açar ve kapatır', 'Bölüm başkanlarını atar', 'Değerlendirme kurallarını ve optik form şablonlarını belirler', 'Fakülte raporunu ve işlem kayıtlarını izler'],
    limits: 'Derslere, sınavlara ve öğrenci notlarına erişmez. Ders veren bir dekan, yalnızca kendisine atanan dersler için Öğretim Elemanı alanına geçebilir.',
  },
  {
    id: 'bolum-baskanligi',
    title: 'Bölüm Başkanlığı',
    about: 'Bölümün derslerini ve görevlendirmelerini yürütür.',
    does: ['Bologna derslerini alır ve onaylar', 'Dönemin derslerini açar, öğretim elemanlarını görevlendirir', 'Gönderilen sınav raporlarını inceler, gerekirse revizyon ister'],
    limits: 'Sınav sonuçlarını ancak öğretim elemanı raporu gönderdiğinde görür.',
  },
  {
    id: 'ogretim-elemani',
    title: 'Öğretim Elemanı',
    about: 'Atandığı derslerin sınavlarını değerlendirir ve raporlar.',
    does: ['Sınav oluşturur, dosyaları yükler', 'Cevap anahtarını onaylar, notları kontrol eder', 'Soru ve öğrenme çıktısı analizini inceler', 'Raporu Bölüm Başkanlığına gönderir'],
    limits: 'Yalnızca kendisine atanan dersleri görür.',
  },
  {
    id: 'yardimci-ogretim-elemani',
    title: 'Yardımcı Öğretim Elemanı',
    about: 'Atandığı derste sınav işlemlerine yardım eder.',
    does: ['Dosya yükleme, eşleştirme ve not girişi yapar', 'Analizleri ve rapor taslağını hazırlar'],
    limits: 'Raporu göndermez, dönem notlarını kesinleştirmez. Görevi bitince erişimi kapanır.',
  },
  {
    id: 'bilgi-islem',
    title: 'Bilgi İşlem',
    about: 'Sistemin teknik yöneticisidir.',
    does: ['Fakülte ve Dekanlık hesaplarını açar', 'Sistemin çalışmasını izler'],
    limits: 'Akademik kayıtlara erişmez.',
  },
];

export interface Guide {
  id: string;
  title: string;
  steps: [string, string][];
}

export const GUIDES: Record<string, Guide> = {
  dekanlik: {
    id: 'dekanlik',
    title: 'Dekanlık',
    steps: [
      ['Dönemi açın', 'Akademik Dönemler ekranında dönemi ekleyin ve “Dönemi Aç” deyin.'],
      ['Bölüm başkanını atayın', 'Bölümler ve Başkanlar ekranında bölümü ekleyin, ardından “Başkan Ata” ile kişiyi seçin.'],
      ['Kuralları belirleyin', 'Değerlendirme Kuralları ekranında dönem içi ve dönem sonu ağırlıklarını, geçme notunu ve harf aralıklarını girin.'],
      ['Optik şablonu hazırlayın', 'Optik Form Şablonları ekranında sütunları girin; formun çizimi yanda anında değişir. Örnek dosyayla deneyip kaydedin.'],
      ['Dönemi kapatın ve arşivleyin', 'Dönem bitince “Dönemi Kapat”, notlar kesinleştikten sonra “Arşivle” deyin. Arşivleme geri alınamaz.'],
      ['İzleyin', 'Fakülte Raporu gönderilen raporların toplamını, İşlem Kayıtları ise kimin ne zaman ne yaptığını gösterir.'],
      ['Ders veriyorsanız', 'Bölüm başkanı size ders atadığında üst çubukta “Öğretim Elemanı” düğmesi belirir. İki alan birbirinden ayrı çalışır.'],
    ],
  },
  'bolum-baskanligi': {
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
  },
  'ogretim-elemani': {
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
      ['Raporu gönderin', 'Dersin Raporlar sekmesinde raporu önizleyin ve “Bölüm Başkanlığına Gönder” deyin. İyileştirme önerilerini aynı sekmede yazabilirsiniz.'],
    ],
  },
  'yardimci-ogretim-elemani': {
    id: 'yardimci-ogretim-elemani',
    title: 'Yardımcı Öğretim Elemanı',
    steps: [
      ['Dersinizi açın', 'Yalnızca atandığınız dersler listelenir.'],
      ['Sınav işlemlerini yürütün', 'Dosya yükleme, cevap anahtarı, eşleştirme, puanlama ve analiz adımlarını öğretim elemanı gibi yaparsınız.'],
      ['Sorumluya kalan işler', 'Sınav silme, ağırlık planı, notları kesinleştirme, raporu gönderme ve yardımcı atama dersin sorumlusundadır.'],
      ['Kayıtlar', 'Yaptığınız her işlem kendi adınızla kaydedilir. Görev kaldırıldığında erişim hemen kapanır.'],
    ],
  },
  'bilgi-islem': {
    id: 'bilgi-islem',
    title: 'Bilgi İşlem',
    steps: [
      ['Fakülteyi açın', 'Fakülteler ekranında fakülteyi ekleyin.'],
      ['Dekanlık hesabı oluşturun', 'Yönetici Hesapları ekranında fakülteyi seçerek hesabı ekleyin.'],
      ['Sorunları izleyin', 'Hata Kayıtları ekranında sistem hatalarını ve reddedilen erişimleri inceleyin. Akademik kayıtlara erişim yoktur.'],
    ],
  },
};

export const guideFile = (id: string, type: 'pdf' | 'docx') => `/kilavuzlar/SDS-Kilavuz-${id}.${type}`;
