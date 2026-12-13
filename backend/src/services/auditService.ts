import type { Types } from 'mongoose';
import { Course } from '../models/Course';
import { AuditLog } from '../models/Governance';
import type { UserDocument } from '../models/User';
import { effectiveRole } from '../utils/constants';
import { facultyIdOf, facultyOfDepartment } from './scopeService';

export const AUDIT_ACTIONS = {
  LOGIN_SUCCESS: 'Sisteme giriş',
  LOGIN_FAILED: 'Başarısız giriş denemesi',
  LOGOUT: 'Çıkış',
  PASSWORD_CHANGED: 'Şifre değiştirildi',
  PASSWORD_RESET_REQUESTED: 'Şifre sıfırlama talebi',
  PASSWORD_RESET_REJECTED: 'Şifre talebi reddedildi',
  AUDIT_EXPORTED: 'İşlem kayıtları dışa aktarıldı',
  EXAM_CREATED: 'Sınav oluşturuldu',
  EXAM_FILE_UPLOADED: 'Sınav dosyası yüklendi',
  MATCHING_SAVED: 'Öğrenci eşleştirmesi değiştirildi',
  EXAM_COMPLETED: 'Sınav değerlendirmesi tamamlandı',
  BOOKLETS_GENERATED: 'Kitapçıklar otomatik oluşturuldu',
  TERM_BONUS_SAVED: 'Dönem bonusu kaydedildi',
  AI_REQUEST: 'Yapay zekâ isteği gönderildi',
  REPORT_DOWNLOADED: 'Rapor indirildi',
  REPORT_DRAFT_SAVED: 'Rapor taslağı kaydedildi',
  REPORT_SUBMITTED: 'Rapor Bölüm Başkanlığına gönderildi',
  REPORT_VIEWED: 'Gönderilen rapor görüntülendi',
  REPORT_REVISION_REQUESTED: 'Rapor için revizyon istendi',
  USER_CREATED: 'Kullanıcı oluşturuldu',
  USER_UPDATED: 'Kullanıcı güncellendi',
  USER_ROLE_CHANGED: 'Kullanıcı rolü değiştirildi',
  USER_STATUS_CHANGED: 'Kullanıcı durumu değiştirildi',
  USER_PASSWORD_RESET: 'Geçici şifre verildi',
  FACULTY_SAVED: 'Fakülte kaydedildi',
  DEPARTMENT_SAVED: 'Bölüm kaydedildi',
  DEPARTMENT_HEAD_ASSIGNED: 'Bölüm başkanı atandı',
  DEPARTMENT_HEAD_ENDED: 'Bölüm başkanlığı sonlandırıldı',
  TERM_CREATED: 'Akademik dönem oluşturuldu',
  TERM_STATUS_CHANGED: 'Akademik dönem durumu değiştirildi',
  LEGACY_COURSE_MAPPED: 'Eski ders kaydı eşleştirildi',
  BOLOGNA_IMPORT_CREATED: 'Bologna verisi içe aktarıldı (onay bekliyor)',
  BOLOGNA_IMPORT_APPLIED: 'Bologna değişiklikleri onaylandı',
  BOLOGNA_IMPORT_REJECTED: 'Bologna değişiklikleri reddedildi',
  OFFERING_STATUS_CHANGED: 'Ders açılış durumu değiştirildi',
  INSTRUCTORS_ASSIGNED: 'Öğretim elemanı ataması değişti',
  ASSISTANT_ASSIGNED: 'Yardımcı öğretim elemanı atandı',
  ASSISTANT_REVOKED: 'Yardımcı yetkisi kaldırıldı',
  OPTICAL_TEMPLATE_SAVED: 'Optik form şablonu kaydedildi',
  ANSWER_KEY_SAVED: 'Cevap anahtarı kaydedildi',
  CANONICAL_MAP_SAVED: 'Kitapçık soru eşlemesi kaydedildi',
  GRADE_CHANGED: 'Not değiştirildi',
  BONUS_ADDED: 'Bonus puan eklendi',
  POLICY_SAVED: 'Değerlendirme kuralı kaydedildi',
  TERM_EVALUATION_FINALIZED: 'Dönem sonu notları kesinleştirildi',
  EXAM_DELETED: 'Sınav silindi',
  SETTINGS_SAVED: 'Sistem ayarları kaydedildi',
  UNDO: 'İşlem geri alındı',
  QUESTION_EXTRACTION_DECIDED: 'Soru belgesi okuma sonucu karara bağlandı',
  OMR_SCAN_CORRECTED: 'Optik okuma sonucu düzeltildi',
  OMR_IMPORTED: 'Optik form görüntüleri sınava aktarıldı',
  OUTCOME_MAPPING_SAVED: 'Soru–öğrenme çıktısı eşleştirmesi kaydedildi',
  OUTCOME_SUGGESTION_DECIDED: 'Öğrenme çıktısı eşleştirme önerisi karara bağlandı',
  AI_EVALUATION_DECIDED: 'Değerlendirme metni kaydedildi',
  RUBRIC_SAVED: 'Puanlama anahtarı (rubrik) kaydedildi',
  SCORE_SUGGESTION_DECIDED: 'Puan önerisi karara bağlandı',
  REPORT_ARCHIVED: 'Rapor arşive kaydedildi',
  IMPROVEMENT_ACTION_SAVED: 'İyileştirme eylemi kaydedildi',
  QUESTION_BANK_SAVED: 'Soru bankası kaydı değişti',
  PROGRAM_OUTCOMES_SAVED: 'Program çıktıları / ÖÇ→PÇ eşleştirmesi kaydedildi',
} as const;
export type AuditAction = keyof typeof AUDIT_ACTIONS;

export const displayName = (u: Pick<UserDocument, 'name' | 'surname'> | null | undefined) =>
  u ? `${u.name} ${u.surname}` : 'Sistem';

export interface AuditInput {
  action: AuditAction;
  entityType: string;
  entityId?: Types.ObjectId | string;
  department?: Types.ObjectId | null;
  /** Filled automatically from the department or the actor when omitted. */
  faculty?: Types.ObjectId | null;
  course?: Types.ObjectId | null;
  result?: 'BASARILI' | 'BASARISIZ';
  /** Used when there is no signed-in actor (failed login). */
  actorName?: string;
  summary: string;
  before?: unknown;
  after?: unknown;
  reason?: string;
  /** E2: how to reverse the action; omitted for actions that cannot be undone. */
  undo?: Record<string, unknown>;
  undoOf?: Types.ObjectId;
}

/**
 * Writes one audit entry. Failures are logged but never undo the business
 * operation that already succeeded (there is no transaction to roll back).
 */
export async function audit(actor: UserDocument | null, input: AuditInput) {
  try {
    const department = input.department ?? (input.course ? (await Course.findById(input.course).select('department').lean())?.department : null) ?? null;
    const faculty = input.faculty ?? (await facultyOfDepartment(department)) ?? (actor ? await facultyIdOf(actor) : null);
    return await AuditLog.create({
      actor: actor?._id ?? null,
      actorName: displayName(actor),
      ...(actor && { actorRole: effectiveRole(actor.role) }),
      ...input,
      // A long summary must never cost the record itself (the field holds at most 1000 characters).
      summary: input.summary.length > 1000 ? `${input.summary.slice(0, 990)}…` : input.summary,
      department,
      faculty,
    });
  } catch (error) {
    console.error('[audit] could not write audit entry', input.action, error);
    return null;
  }
}
