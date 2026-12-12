import type { ExamDocument, IStudentResult } from '../../models/Exam';
import type { ILetterGrade } from '../../models/SystemSettings';
import { ANSWER_OPTIONS, bookletCodes } from '../../utils/constants';
import { round2 } from '../../utils/text';
import { optionOrderDiffers, optionOrderFor, positionsFor, toCanonicalLetter, totalQuestionCount } from '../exams/grading';

/**
 * Deterministic exam analysis. The web pages, all report formats and the AI
 * evidence are built from the output of this single module, so the values
 * are identical everywhere. Formulas are documented in README ("İstatistik
 * yöntemleri") and repeated in `methods` below.
 */

export interface AnalysisOptions {
  passingScore: number;
  letterGrades: ILetterGrade[];
  outcomeThreshold: number;
  minStudentsForOutcome: number;
  minStudentsForDiscrimination: number;
}

export const METHODS = {
  participationRate: 'Katılım oranı = sınava giren öğrenci / sınıf listesindeki öğrenci × 100',
  passingRate: 'Geçme oranı = puanı (maksimum puana göre yüzde olarak) geçme notuna eşit veya üstünde olan öğrenci / sınava giren öğrenci × 100',
  std: 'Standart sapma: popülasyon formülü √(Σ(x−ortalama)² / n)',
  difficulty: 'Madde güçlük indeksi p = doğru cevap sayısı / soruya ait cevabı değerlendirilen öğrenci sayısı (0–1; yüksek değer kolay soru)',
  discrimination:
    'Madde ayırt edicilik indeksi D = p(üst grup) − p(alt grup); gruplar toplam puana göre en yüksek ve en düşük %27’lik dilimlerdir. Değerlendirilen öğrenci sayısı en az eşik değeri olmalıdır; aksi halde "Yetersiz Veri".',
  outcome:
    'Öğrenme çıktısı başarı yüzdesi = Σ öğrenci Σ soru (kazanılan puan × pay) / (öğrenci sayısı × Σ soru (soru puanı × pay)) × 100. Bir sorunun birden fazla çıktıya payları toplamı 1’dir; böylece aynı puan iki kez sayılmaz. İptal edilen sorular çıktı hesabına katılmaz.',
  coverage:
    'Kapsam: Kitapçık soru eşlemesi onaylanmamış kitapçığı kullanan öğrenciler soru ve öğrenme çıktısı analizine katılamaz. Kapsam "analiz edilen / sınava giren öğrenci" olarak gösterilir, sonuç "Kısmi Analiz" olarak işaretlenir ve eksik gözlem başarısızlık (%0) sayılmaz. Öğrenci puanları her kitapçığın kendi cevap anahtarıyla hesaplanır ve eşlemeden etkilenmez.',
  representative:
    'Temsili kâğıtlar: en yüksek puanlılar, sınıf medyanına en yakın puanlılar ve en düşük puanlılar. Eşit puanda öğrenci numarası küçük olan önce seçilir; bir öğrenci yalnızca bir grupta yer alır (önce en yüksek, sonra en düşük, sonra orta grup seçilir).',
  optionDistribution:
    'Şık dağılımı A kitapçığının şıklarına göredir: diğer kitapçıklarda işaretlenen harf, onaylı şık eşlemesiyle A kitapçığındaki karşılığına çevrilir. Şık sırası farklı olduğu halde eşlemesi tanımlanmamış kitapçıklar dağılıma katılmaz.',
};

export interface RepresentativeCounts {
  high: number;
  middle: number;
  low: number;
}
/**
 * Best / middle / weakest papers. Deterministic: highest scores, scores closest to the median,
 * lowest scores; equal scores are ordered by student number. Groups never share a student, so a
 * small class simply yields fewer papers in the middle group.
 */
export function selectRepresentatives(students: Pick<IStudentResult, '_id' | 'studentNumber' | 'attended' | 'finalScore'>[], counts: RepresentativeCounts) {
  const scored = students.filter((s) => s.attended && s.finalScore !== null).map((s) => ({ id: s._id.toString(), no: s.studentNumber, score: s.finalScore as number }));
  const asc = scored.map((s) => s.score).sort((a, b) => a - b);
  const n = asc.length;
  const median = n ? (n % 2 ? asc[(n - 1) / 2] : (asc[n / 2 - 1] + asc[n / 2]) / 2) : 0;
  const used = new Set<string>();
  const take = (count: number, rank: (s: (typeof scored)[number]) => number) => {
    const out = scored
      .filter((s) => !used.has(s.id))
      .sort((a, b) => rank(a) - rank(b) || a.no.localeCompare(b.no, 'tr', { numeric: true }))
      .slice(0, Math.max(0, count));
    out.forEach((s) => used.add(s.id));
    return out.map((s) => s.id);
  };
  const yuksek = take(counts.high, (s) => -s.score);
  const dusuk = take(counts.low, (s) => s.score);
  const orta = take(counts.middle, (s) => Math.abs(s.score - median));
  return { yuksek, orta, dusuk, median: round2(median) };
}

export type OutcomeStatus = 'OLCULMEDI' | 'KISMI_ANALIZ' | 'YETERSIZ_VERI' | 'ULASILDI' | 'ULASILMADI';
export const OUTCOME_STATUS_LABELS: Record<OutcomeStatus, string> = {
  OLCULMEDI: 'Ölçülmedi',
  KISMI_ANALIZ: 'Kısmi Analiz (eşleştirme eksik)',
  YETERSIZ_VERI: 'Yetersiz Veri',
  ULASILDI: 'Ulaşıldı',
  ULASILMADI: 'Ulaşılmadı',
};

const pct = (num: number, den: number) => (den > 0 ? round2((num / den) * 100) : null);

function letterOf(scorePct: number, grades: ILetterGrade[]) {
  const sorted = [...grades].sort((a, b) => b.minScore - a.minScore);
  return (sorted.find((g) => scorePct >= g.minScore) ?? sorted[sorted.length - 1])?.letter ?? null;
}

/** Earned points of a student on canonical question k (MC part) or open question number k. */
interface QuestionCell {
  status: string;
  answer: string;
  earned: number;
}

function cellFor(exam: ExamDocument, s: IStudentResult, k: number): QuestionCell | null {
  const mcCount = exam.evaluationType === 'OPEN_ENDED' ? 0 : exam.questionCount ?? 0;
  if (k <= mcCount) {
    if (!s.bookletType) return null;
    const positions = positionsFor(exam, s.bookletType);
    if (!positions) return null;
    const qr = s.questionResults.find((r) => r.question === positions[k - 1] && r.status !== 'SCORED');
    return qr ? { status: qr.status, answer: qr.answer, earned: qr.earned } : null;
  }
  const qr = s.questionResults.find((r) => r.question === k && r.status === 'SCORED');
  return qr ? { status: 'SCORED', answer: '', earned: qr.earned } : null;
}

/** Maximum points of canonical question k. */
function maxPointsOf(exam: ExamDocument, k: number): number | null {
  const mcCount = exam.evaluationType === 'OPEN_ENDED' ? 0 : exam.questionCount ?? 0;
  if (k <= mcCount) return exam.booklets.find((b) => b.code === 'A')?.answerKey.find((a) => a.question === k)?.points ?? null;
  return exam.openQuestions.find((q) => q.question === k)?.maxScore ?? null;
}

/** Allocations, falling back to an equal split over the outcomes that list a question. */
export function effectiveAllocations(exam: ExamDocument) {
  if (exam.outcomeAllocations?.length) return exam.outcomeAllocations.map((a) => ({ question: a.question, outcome: a.outcome, relation: a.relation, weight: a.weight }));
  const byQuestion = new Map<number, string[]>();
  for (const o of exam.learningOutcomes) for (const q of o.questions) byQuestion.set(q, [...(byQuestion.get(q) ?? []), o.code]);
  return [...byQuestion.entries()].flatMap(([question, codes]) =>
    codes.map((outcome) => ({ question, outcome, relation: 'BIRINCIL' as const, weight: 1 / codes.length })),
  );
}

export function buildExamAnalysis(exam: ExamDocument, opts: AnalysisOptions) {
  const students = exam.studentResults;
  const scored = students.filter((s) => s.attended && s.finalScore !== null);
  const max = exam.maxScore ?? 100;
  const scores = scored.map((s) => s.finalScore as number);
  const sorted = [...scores].sort((a, b) => a - b);
  const n = sorted.length;
  const mean = n ? scores.reduce((a, b) => a + b, 0) / n : 0;
  const median = n ? (n % 2 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2) : 0;
  const std = n ? Math.sqrt(scores.reduce((acc, x) => acc + (x - mean) ** 2, 0) / n) : 0;
  const distribution = Array.from({ length: 10 }, (_, i) => ({ range: `${i * 10}-${i === 9 ? 100 : i * 10 + 9}`, count: 0 }));
  for (const sc of scores) distribution[Math.min(9, Math.floor((sc / max) * 10))].count++;
  const passCount = scores.filter((sc) => (sc / max) * 100 >= opts.passingScore).length;
  const letterCounts = new Map<string, number>(opts.letterGrades.map((g) => [g.letter, 0]));
  for (const sc of scores) {
    const l = letterOf((sc / max) * 100, opts.letterGrades);
    if (l) letterCounts.set(l, (letterCounts.get(l) ?? 0) + 1);
  }

  // A missing optical record does not prove absence: MC exams report "Optik kaydı yok".
  const absentLabel = exam.evaluationType === 'OPEN_ENDED' ? 'Sınava girmedi' : 'Optik kaydı yok';
  const classLevel = {
    absentLabel,
    enrolled: students.length,
    attended: students.filter((s) => s.attended).length,
    graded: n,
    absent: students.filter((s) => !s.attended).length,
    participationRate: pct(students.filter((s) => s.attended).length, students.length),
    maxScore: exam.maxScore,
    mean: round2(mean),
    median: round2(median),
    standardDeviation: round2(std),
    min: n ? sorted[0] : null,
    max: n ? sorted[n - 1] : null,
    distribution,
    passingScore: opts.passingScore,
    passCount,
    passingRate: pct(passCount, n),
    letterDistribution: [...letterCounts.entries()].map(([letter, count]) => ({ letter, count })),
  };

  // ---------------- question level (canonical identity)
  const total = totalQuestionCount(exam);
  const mcCount = exam.evaluationType === 'OPEN_ENDED' ? 0 : exam.questionCount ?? 0;
  const codes = bookletCodes(exam.bookletCount);
  const missingMap = codes.filter((c) => !positionsFor(exam, c));

  // Coverage of the canonical (cross-booklet) analysis. Students whose booklet has no
  // approved mapping (or whose booklet is unknown) cannot be placed on canonical
  // questions; they are excluded from question/outcome analysis and reported as such,
  // never counted as 0 %.
  const attendedStudents = students.filter((s) => s.attended);
  const outsideCanonical = (s: IStudentResult) => mcCount > 0 && s.attended && (!s.bookletType || !positionsFor(exam, s.bookletType));
  const excluded = attendedStudents.filter(outsideCanonical);
  const excludedByBooklet = new Map<string, number>();
  for (const s of excluded) excludedByBooklet.set(s.bookletType ?? '?', (excludedByBooklet.get(s.bookletType ?? '?') ?? 0) + 1);
  const coverage = {
    attended: attendedStudents.length,
    analyzed: attendedStudents.length - excluded.length,
    excluded: excluded.length,
    excludedByBooklet: [...excludedByBooklet.entries()].map(([booklet, count]) => ({ booklet, count })),
    partial: excluded.length > 0,
    label: `${attendedStudents.length - excluded.length}/${attendedStudents.length} öğrenci`,
  };
  const rankByScore = [...scored].sort((a, b) => (b.finalScore as number) - (a.finalScore as number));
  const questions = [];
  for (let k = 1; k <= total; k++) {
    const isOpen = k > mcCount;
    const cancelled = !isOpen && exam.cancelledQuestions.includes(k);
    const cells = students.filter((s) => s.attended).map((s) => ({ s, c: cellFor(exam, s, k) })).filter((x) => x.c);
    const qn = cells.length;
    const maxPoints = maxPointsOf(exam, k);
    const count = (st: string) => cells.filter((x) => x.c!.status === st).length;
    const avgEarned = qn ? round2(cells.reduce((a, x) => a + x.c!.earned, 0) / qn) : null;
    let difficulty: number | null = null;
    let discrimination: number | null = null;
    let discriminationNote: string | undefined;
    if (!cancelled && qn) {
      const okOf = (s: IStudentResult) => {
        const c = cellFor(exam, s, k);
        if (!c) return null;
        return isOpen ? (maxPoints ? c.earned / maxPoints : 0) : c.status === 'CORRECT' ? 1 : 0;
      };
      difficulty = round2(cells.reduce((a, x) => a + (okOf(x.s) ?? 0), 0) / qn);
      const ranked = rankByScore.filter((s) => cellFor(exam, s, k));
      if (ranked.length >= opts.minStudentsForDiscrimination) {
        const g = Math.max(1, Math.round(ranked.length * 0.27));
        const p = (arr: IStudentResult[]) => arr.reduce((a, s) => a + (okOf(s) ?? 0), 0) / arr.length;
        discrimination = round2(p(ranked.slice(0, g)) - p(ranked.slice(-g)));
      } else {
        discriminationNote = 'Yetersiz Veri';
      }
    }
    const options: Record<string, number> = {};
    // Booklets whose options are in another order but have no option mapping cannot be counted by letter.
    const unmappedOptions = new Set<string>();
    if (!isOpen) {
      for (const o of ANSWER_OPTIONS) options[o] = 0;
      options['BOŞ'] = 0;
      options['GEÇERSİZ'] = 0;
      for (const x of cells) {
        const a = x.c!.answer;
        if (a === '') options['BOŞ']++;
        else if (a === '*') options['GEÇERSİZ']++;
        else {
          const booklet = x.s.bookletType ?? 'A';
          const order = optionOrderFor(exam, booklet, k);
          if (!order && optionOrderDiffers(exam, booklet, k)) {
            unmappedOptions.add(booklet);
            continue;
          }
          const canonical = order ? toCanonicalLetter(order, a) ?? a : a;
          options[canonical] = (options[canonical] ?? 0) + 1;
        }
      }
    }
    const openBins = isOpen && maxPoints
      ? Array.from({ length: 5 }, (_, i) => ({ range: `%${i * 20}-${i === 4 ? 100 : i * 20 + 19}`, count: cells.filter((x) => Math.min(4, Math.floor((x.c!.earned / maxPoints) * 5)) === i).length }))
      : undefined;
    questions.push({
      question: k,
      type: isOpen ? 'ACIK_UCLU' : 'COKTAN_SECMELI',
      cancelled,
      maxPoints,
      n: qn,
      attended: attendedStudents.length,
      partial: !isOpen && coverage.partial,
      correctPct: isOpen ? null : pct(count('CORRECT'), qn),
      wrongPct: isOpen ? null : pct(count('WRONG'), qn),
      blankPct: isOpen ? null : pct(count('BLANK'), qn),
      invalidPct: isOpen ? null : pct(count('INVALID'), qn),
      optionDistribution: isOpen ? null : options,
      optionNote: unmappedOptions.size ? `${[...unmappedOptions].sort().join(', ')} kitapçığının şık sırası tanımlı olmadığı için şık dağılımına katılmadı.` : undefined,
      correctAnswers: isOpen
        ? null
        : codes
            .map((c) => {
              const pos = positionsFor(exam, c);
              const item = pos ? exam.booklets.find((b) => b.code === c)?.answerKey.find((a) => a.question === pos[k - 1]) : null;
              return pos && item ? { booklet: c, position: pos[k - 1], accepted: item.accepted } : null;
            })
            .filter(Boolean),
      avgEarned,
      difficulty,
      discrimination,
      discriminationNote,
      scoreDistribution: openBins,
      missingScores: isOpen ? students.filter((s) => s.attended).length - qn : undefined,
      outcomes: effectiveAllocations(exam).filter((a) => a.question === k).map((a) => ({ outcome: a.outcome, weight: a.weight, relation: a.relation })),
    });
  }

  // ---------------- learning outcomes (allocated, no double counting)
  const allocations = effectiveAllocations(exam);
  const outcomes = exam.learningOutcomes.map((o) => {
    const alloc = allocations.filter((a) => a.outcome === o.code && !(a.question <= mcCount && exam.cancelledQuestions.includes(a.question)));
    const rows = alloc.map((a) => ({ question: a.question, relation: a.relation, weight: a.weight, maxPoints: maxPointsOf(exam, a.question) ?? 0 }));
    const availableMax = round2(rows.reduce((acc, r) => acc + r.maxPoints * r.weight, 0));
    const relevant = students.filter((s) => s.attended && rows.length > 0 && rows.every((r) => cellFor(exam, s, r.question)));
    let earnedTotal = 0;
    let above = 0;
    for (const s of relevant) {
      const e = rows.reduce((acc, r) => acc + (cellFor(exam, s, r.question)?.earned ?? 0) * r.weight, 0);
      earnedTotal += e;
      if (availableMax > 0 && (e / availableMax) * 100 >= opts.outcomeThreshold) above++;
    }
    const achievement = relevant.length && availableMax > 0 ? round2((earnedTotal / (relevant.length * availableMax)) * 100) : null;
    // Partial: some attended students could not be placed on the outcome's MC questions (missing booklet mapping).
    const partial = coverage.partial && rows.some((r) => r.question <= mcCount);
    const status: OutcomeStatus =
      rows.length === 0 ? 'OLCULMEDI' : partial ? 'KISMI_ANALIZ' : relevant.length < opts.minStudentsForOutcome ? 'YETERSIZ_VERI' : (achievement ?? 0) >= opts.outcomeThreshold ? 'ULASILDI' : 'ULASILMADI';
    return {
      code: o.code,
      description: o.description,
      source: o.source,
      questionCount: rows.length,
      questions: rows.map((r) => ({ ...r, allocatedMax: round2(r.maxPoints * r.weight) })),
      availableMax,
      avgEarned: relevant.length ? round2(earnedTotal / relevant.length) : null,
      achievementPct: achievement,
      students: relevant.length,
      attended: attendedStudents.length,
      partial,
      coverageLabel: `${relevant.length}/${attendedStudents.length} öğrenci`,
      studentsAboveThreshold: above,
      threshold: opts.outcomeThreshold,
      status,
      statusLabel: OUTCOME_STATUS_LABELS[status],
    };
  });
  const mapped = [...new Set(allocations.map((a) => a.question))].filter((q) => !(q <= mcCount && exam.cancelledQuestions.includes(q)));
  const allocationCheck = {
    mappedQuestionPoints: round2(mapped.reduce((a, q) => a + (maxPointsOf(exam, q) ?? 0), 0)),
    allocatedPoints: round2(outcomes.reduce((a, o) => a + o.availableMax, 0)),
  };

  // ---------------- students
  const perStudent = students.map((s) => {
    const items: { question: number | null; position: number | null; answer: string | null; correct: string[] | null; status: string | null; earned: number | null; maxPoints: number | null }[] = [];
    // Without a mapping the student's own booklet is still fully known: show the booklet's
    // own question numbers, the student's answer, that booklet's key and the earned points.
    const ownBookletOnly = outsideCanonical(s) && !!s.bookletType;
    const ownKey = s.bookletType ? exam.booklets.find((b) => b.code === s.bookletType)?.answerKey ?? [] : [];
    for (let k = 1; k <= total; k++) {
      const isOpen = k > mcCount;
      if (!isOpen && ownBookletOnly) {
        const key = ownKey.find((a) => a.question === k);
        const qr = s.questionResults.find((r) => r.question === k && r.status !== 'SCORED');
        items.push({ question: null, position: k, answer: qr?.answer ?? null, correct: key?.accepted ?? [], status: qr?.status ?? null, earned: qr?.earned ?? null, maxPoints: key?.points ?? null });
        continue;
      }
      const c = cellFor(exam, s, k);
      const pos = !isOpen && s.bookletType ? positionsFor(exam, s.bookletType)?.[k - 1] : undefined;
      const accepted = pos ? ownKey.find((a) => a.question === pos)?.accepted ?? [] : [];
      items.push({ question: k, position: pos ?? null, answer: c?.answer ?? null, correct: isOpen ? null : accepted, status: c?.status ?? null, earned: c?.earned ?? null, maxPoints: maxPointsOf(exam, k) });
    }
    // Missing observations are not failures: an outcome is null for a student when any of its questions cannot be read for them.
    const outcomeRows = outcomes.map((o) => {
      const cells = o.questions.map((r) => cellFor(exam, s, r.question));
      const known = s.attended && o.availableMax > 0 && cells.length > 0 && cells.every(Boolean);
      const e = o.questions.reduce((acc, r, i) => acc + (cells[i]?.earned ?? 0) * r.weight, 0);
      return { code: o.code, achievementPct: known ? round2((e / o.availableMax) * 100) : null };
    });
    return {
      studentId: s._id.toString(),
      studentNumber: s.studentNumber,
      fullName: s.fullName,
      attended: s.attended,
      attendanceLabel: s.attended ? 'Girdi' : absentLabel,
      bookletType: s.bookletType,
      rawScore: s.rawScore,
      bonus: s.bonus,
      manualScore: s.manualScore,
      finalScore: s.finalScore,
      mappingMissing: ownBookletOnly,
      items,
      outcomes: outcomeRows,
    };
  });
  const rep = selectRepresentatives(students, { high: 1, middle: 1, low: 1 });
  const representatives = { yuksek: rep.yuksek[0] ?? null, orta: rep.orta[0] ?? null, dusuk: rep.dusuk[0] ?? null };

  return {
    classLevel,
    questions,
    outcomes,
    allocationCheck,
    students: perStudent,
    representatives,
    mappingMissingBooklets: exam.evaluationType === 'OPEN_ENDED' ? [] : missingMap,
    coverage,
    thresholds: { outcomeThreshold: opts.outcomeThreshold, minStudentsForOutcome: opts.minStudentsForOutcome, minStudentsForDiscrimination: opts.minStudentsForDiscrimination },
    methods: METHODS,
  };
}

export type ExamAnalysis = ReturnType<typeof buildExamAnalysis>;

/** Aggregate view without student identities (for AI evidence and anonymous reports). */
export function aggregateOnly(a: ExamAnalysis) {
  const { students: _s, representatives: _r, ...rest } = a;
  return rest;
}
