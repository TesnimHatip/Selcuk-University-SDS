/**
 * Extension point for importing learning outcomes from an external source
 * (university information system / Bologna catalogue). No provider is
 * configured in Phase 2, so "Öğrenme Çıktılarını Getir" reports that the
 * integration is not available. A provider only has to implement this interface.
 */
export interface LearningOutcomeProvider {
  name: string;
  fetchOutcomes(courseCode: string, academicYear: string): Promise<{ code: string; description: string; externalRef: string }[]>;
}

const providers: LearningOutcomeProvider[] = [];

export function getLearningOutcomeProvider(): LearningOutcomeProvider | null {
  return providers[0] ?? null;
}
