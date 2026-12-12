import type { Types } from 'mongoose';
import { SystemSettings, type ISystemSettings } from '../models/SystemSettings';
import { currentAcademicYear } from '../utils/constants';

function defaultAcademicYears(): string[] {
  const start = Number(currentAcademicYear().slice(0, 4));
  return [start - 1, start, start + 1].map((y) => `${y}-${y + 1}`);
}

/** Returns the single settings document, creating it with defaults on first use. */
export async function getSettings() {
  const existing = await SystemSettings.findOne({ key: 'global' });
  if (existing) return existing;
  return SystemSettings.findOneAndUpdate(
    { key: 'global' },
    { $setOnInsert: { activeAcademicYear: currentAcademicYear(), academicYears: defaultAcademicYears() } },
    { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
  ).orFail();
}

export async function updateSettings(changes: Partial<ISystemSettings>, updatedBy: Types.ObjectId) {
  const settings = await getSettings();
  if (changes.academicYears) {
    changes.academicYears = [...new Set(changes.academicYears)].sort();
  }
  if (changes.grading?.letterGrades) {
    changes.grading.letterGrades = [...changes.grading.letterGrades].sort((a, b) => b.minScore - a.minScore);
  }
  settings.set({ ...changes, updatedBy });

  const years = settings.academicYears;
  if (!years.includes(settings.activeAcademicYear)) {
    settings.academicYears = [...years, settings.activeAcademicYear].sort();
  }
  await settings.save();
  return settings;
}
