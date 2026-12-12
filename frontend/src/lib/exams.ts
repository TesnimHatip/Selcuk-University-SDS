import type { CancelPolicy, EvaluationType, ExamType } from '../types';

export const EXAM_LABELS: Record<ExamType, string> = {
  MIDTERM: 'Ara Sınav',
  FINAL: 'Final',
  MAKEUP: 'Bütünleme',
  PROJECT: 'Proje',
  HOMEWORK: 'Ödev',
  PRACTICE: 'Uygulama',
  QUIZ: 'Kısa Sınav',
};

export const EXAM_TYPE_ORDER: ExamType[] = ['MIDTERM', 'FINAL', 'MAKEUP', 'PROJECT', 'HOMEWORK', 'PRACTICE', 'QUIZ'];
export const REPEATABLE_EXAM_TYPES: ExamType[] = ['PROJECT', 'HOMEWORK', 'PRACTICE', 'QUIZ'];

export const EVALUATION_LABELS: Record<EvaluationType, string> = {
  MULTIPLE_CHOICE: 'Çoktan Seçmeli',
  OPEN_ENDED: 'Açık Uçlu',
  MIXED: 'Karma',
};

export const CANCEL_POLICY_LABELS: Record<CancelPolicy, string> = {
  TAM_PUAN: 'İptal edilen sorunun puanı herkese verilir',
  PUANI_DAGIT: 'İptal edilen soru çıkarılır, puan kalan sorulara oranlanır',
};

export const examLabel = (e: { examType: ExamType; sequence?: number; title?: string }) => {
  const base = REPEATABLE_EXAM_TYPES.includes(e.examType) ? `${EXAM_LABELS[e.examType]} ${e.sequence ?? 1}` : EXAM_LABELS[e.examType];
  return e.title ? `${base}: ${e.title}` : base;
};

/**
 * Wizard step titles, keyed by the step ids the backend returns in exam.steps.
 * They follow the six official stages (Yönerge 3); the sixth, "Analiz ve
 * Değerlendirme", is shown after the last step.
 */
export const STEP_LABELS: Record<string, string> = {
  UPLOAD: 'Sınav Oluşturma',
  CLASS_LIST: 'Sınav Oluşturma',
  ANSWER_KEY: 'Cevap Anahtarı',
  QUESTIONS: 'Cevap Anahtarı (Sorular)',
  MATCHING: 'Veri Eşleştirme',
  SCORES: 'Açık Uçlu Puanlar',
  GRADES: 'Not Düzenleme',
  LEARNING_OUTCOMES: 'Öğrenme Çıktıları',
};
export const ANALYSIS_STEP_LABEL = 'Analiz ve Değerlendirme';

/** In an open-ended exam the score entry is the "Not Düzenleme" stage. */
export const stepLabel = (step: string, evaluationType: EvaluationType) =>
  step === 'SCORES' && evaluationType === 'OPEN_ENDED' ? 'Not Düzenleme (Puan Girişi)' : STEP_LABELS[step] ?? step;

export const examPath = (examId: string, step?: number) => `/sinavlar/${examId}${step ? `?adim=${step}` : ''}`;
export const analysisPath = (examId: string) => `/sinavlar/${examId}/analiz`;

/** Same split the backend uses: equal shares, the last question absorbs rounding. */
export function distributePoints(maxScore: number, questionCount: number): number[] {
  if (!questionCount || !maxScore) return Array.from({ length: questionCount }, () => 0);
  const each = Math.floor((maxScore / questionCount) * 100) / 100;
  const points = Array.from({ length: questionCount }, () => each);
  points[questionCount - 1] = Math.round((maxScore - each * (questionCount - 1)) * 100) / 100;
  return points;
}

export const bookletCodes = (count: number) => Array.from({ length: count }, (_, i) => String.fromCharCode(65 + i));

export const formatScore = (n: number | null | undefined) =>
  n === null || n === undefined ? '—' : Number.isInteger(n) ? String(n) : n.toLocaleString('tr-TR', { maximumFractionDigits: 2 });

export const formatBytes = (bytes: number) =>
  bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
