import type { Migration } from './types';

/**
 * E3: existing answer keys get a first entry in the answer-key history, so
 * every later change has an "old version" to compare with. Keys are copied
 * as they are; nothing is regraded. Idempotent: exams that already have a
 * version are skipped.
 */
export const migration002: Migration = {
  id: '002-answer-key-history',
  description: 'Faz 4 (E3): mevcut cevap anahtarları için ilk sürüm kaydı',
  async run(conn, ctx) {
    const db = conn.db!;
    const exams = await db
      .collection('exams')
      .find({ 'booklets.0': { $exists: true } })
      .project({ course: 1, booklets: 1, questionCount: 1, bookletCount: 1, maxScore: 1, mcMaxScore: 1, distributeEvenly: 1, allowMultipleAnswers: 1, cancelledQuestions: 1, cancelPolicy: 1, canonicalMap: 1, createdBy: 1, updatedBy: 1, updatedAt: 1 })
      .toArray();
    let created = 0;
    for (const e of exams) {
      if (await db.collection('answerkeyversions').findOne({ exam: e._id })) continue;
      created++;
      if (ctx.dryRun) continue;
      const author = e.updatedBy ?? e.createdBy;
      const user = await db.collection('users').findOne({ _id: author }, { projection: { name: 1, surname: 1 } });
      await db.collection('answerkeyversions').insertOne({
        exam: e._id,
        course: e.course,
        version: 1,
        questionCount: e.questionCount ?? 0,
        bookletCount: e.bookletCount ?? 1,
        maxScore: e.maxScore ?? null,
        mcMaxScore: e.mcMaxScore ?? null,
        distributeEvenly: e.distributeEvenly ?? true,
        allowMultipleAnswers: e.allowMultipleAnswers ?? false,
        booklets: e.booklets,
        cancelledQuestions: e.cancelledQuestions ?? [],
        cancelPolicy: e.cancelPolicy ?? 'TAM_PUAN',
        canonicalMap: e.canonicalMap ?? [],
        source: 'MANUEL',
        sourceDetail: 'Faz 4 öncesi kayıt (önceki değişiklik geçmişi bu sistemde tutulmuyordu)',
        createdBy: author,
        createdByName: user ? `${user.name} ${user.surname}` : 'Bilinmeyen kullanıcı',
        createdAt: e.updatedAt ?? new Date(),
      });
    }
    if (created) ctx.log(`${created} sınavın mevcut cevap anahtarı, cevap anahtarı geçmişine sürüm 1 olarak eklenecek (puanlar değişmez).`);
  },
};
