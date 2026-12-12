import { Schema, model, type Model, type Types } from 'mongoose';
import { isValidAcademicYear } from '../utils/constants';

export interface ILetterGrade {
  letter: string;
  minScore: number;
  coefficient: number;
}

export interface IGradingRules {
  midtermWeight: number;
  finalWeight: number;
  passingScore: number;
  minFinalScore: number;
  letterGrades: ILetterGrade[];
}

/** 1-based, inclusive column range in an optical reader line. null = field not present. */
export interface IFieldRange {
  startIndex: number;
  endIndex: number;
}

export const OPTICAL_FIELDS = ['studentNumber', 'studentName', 'bookletType', 'examType', 'answers'] as const;
export type OpticalField = (typeof OPTICAL_FIELDS)[number];
/** Fields that may be switched off when the form does not contain them. */
export const OPTIONAL_OPTICAL_FIELDS: OpticalField[] = ['studentName', 'bookletType', 'examType'];

export interface IOpticalFormSettings {
  /** Used when the file is not valid UTF-8. */
  encoding: 'windows-1254' | 'utf-8';
  fields: {
    studentNumber: IFieldRange;
    studentName: IFieldRange | null;
    bookletType: IFieldRange | null;
    examType: IFieldRange | null;
    answers: IFieldRange;
  };
}

export const DEFAULT_OPTICAL_FORM: IOpticalFormSettings = {
  encoding: 'windows-1254',
  fields: {
    studentNumber: { startIndex: 1, endIndex: 10 },
    studentName: { startIndex: 11, endIndex: 35 },
    bookletType: { startIndex: 36, endIndex: 36 },
    examType: { startIndex: 37, endIndex: 37 },
    answers: { startIndex: 38, endIndex: 137 },
  },
};

/** Single-document collection (key = "global"). */
export interface ISystemSettings {
  key: 'global';
  institutionName: string;
  activeAcademicYear: string;
  academicYears: string[];
  grading: IGradingRules;
  opticalForm: IOpticalFormSettings;
  /** Phase 4: what may be sent to an external AI service (KVKK). Both default to false. */
  aiPolicy: { allowExternalProcessing: boolean; allowStudentAnswerProcessing: boolean };
  /** Phase 4: statistical thresholds used by the analysis service. */
  analysis: { outcomeThreshold: number; minStudentsForOutcome: number; minStudentsForDiscrimination: number };
  updatedBy?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

export const DEFAULT_LETTER_GRADES: ILetterGrade[] = [
  { letter: 'AA', minScore: 90, coefficient: 4.0 },
  { letter: 'BA', minScore: 85, coefficient: 3.5 },
  { letter: 'BB', minScore: 80, coefficient: 3.0 },
  { letter: 'CB', minScore: 75, coefficient: 2.5 },
  { letter: 'CC', minScore: 65, coefficient: 2.0 },
  { letter: 'DC', minScore: 58, coefficient: 1.5 },
  { letter: 'DD', minScore: 50, coefficient: 1.0 },
  { letter: 'FD', minScore: 40, coefficient: 0.5 },
  { letter: 'FF', minScore: 0, coefficient: 0 },
];

const letterGradeSchema = new Schema<ILetterGrade>(
  {
    letter: { type: String, required: true, trim: true, uppercase: true, maxlength: 3 },
    minScore: { type: Number, required: true, min: 0, max: 100 },
    coefficient: { type: Number, required: true, min: 0, max: 4 },
  },
  { _id: false },
);

const fieldRangeSchema = new Schema<IFieldRange>(
  {
    startIndex: { type: Number, required: true, min: 1, max: 1000 },
    endIndex: { type: Number, required: true, min: 1, max: 1000 },
  },
  { _id: false },
);

const systemSettingsSchema = new Schema<ISystemSettings>(
  {
    key: { type: String, default: 'global', unique: true, immutable: true },
    institutionName: { type: String, default: 'Selçuk Üniversitesi', trim: true, maxlength: 150 },
    activeAcademicYear: {
      type: String,
      required: true,
      validate: { validator: isValidAcademicYear, message: 'Akademik yıl 2026-2027 biçiminde olmalıdır.' },
    },
    academicYears: {
      type: [String],
      validate: {
        validator: (years: string[]) => years.every(isValidAcademicYear),
        message: 'Akademik yıllar 2026-2027 biçiminde olmalıdır.',
      },
    },
    grading: {
      midtermWeight: { type: Number, default: 40, min: 0, max: 100 },
      finalWeight: { type: Number, default: 60, min: 0, max: 100 },
      passingScore: { type: Number, default: 50, min: 0, max: 100 },
      minFinalScore: { type: Number, default: 50, min: 0, max: 100 },
      letterGrades: { type: [letterGradeSchema], default: DEFAULT_LETTER_GRADES },
    },
    opticalForm: {
      encoding: { type: String, enum: ['windows-1254', 'utf-8'], default: 'windows-1254' },
      fields: {
        studentNumber: { type: fieldRangeSchema, default: () => ({ ...DEFAULT_OPTICAL_FORM.fields.studentNumber }) },
        studentName: { type: fieldRangeSchema, default: () => ({ ...DEFAULT_OPTICAL_FORM.fields.studentName! }) },
        bookletType: { type: fieldRangeSchema, default: () => ({ ...DEFAULT_OPTICAL_FORM.fields.bookletType! }) },
        examType: { type: fieldRangeSchema, default: () => ({ ...DEFAULT_OPTICAL_FORM.fields.examType! }) },
        answers: { type: fieldRangeSchema, default: () => ({ ...DEFAULT_OPTICAL_FORM.fields.answers }) },
      },
    },
    aiPolicy: {
      allowExternalProcessing: { type: Boolean, default: false },
      allowStudentAnswerProcessing: { type: Boolean, default: false },
    },
    analysis: {
      outcomeThreshold: { type: Number, default: 60, min: 0, max: 100 },
      minStudentsForOutcome: { type: Number, default: 5, min: 1, max: 1000 },
      minStudentsForDiscrimination: { type: Number, default: 20, min: 4, max: 1000 },
    },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true, toJSON: { versionKey: false } },
);

export const SystemSettings: Model<ISystemSettings> = model<ISystemSettings>(
  'SystemSettings',
  systemSettingsSchema,
);
