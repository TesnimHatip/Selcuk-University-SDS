import { Schema, model, type HydratedDocument, type Model, type Types } from 'mongoose';
import { COURSE_CATEGORIES, type CourseCategory } from '../utils/constants';

/**
 * Bologna catalogue data. CourseDefinition holds the CURRENT approved values;
 * every approved change also writes an immutable CourseDefinitionVersion, so
 * exams keep pointing at the exact outcome version they used.
 */

export type BolognaSourceType = 'FILE' | 'API' | 'WEB' | 'SYNTHETIC';

export interface IBolognaSource {
  type: BolognaSourceType;
  /** Human-readable source, e.g. file name or "Sentetik geliştirme verisi". */
  label: string;
  fileName?: string;
  sha256?: string;
  format?: 'XLSX' | 'CSV' | 'JSON';
}

export interface IOutcomeDefinition {
  code: string;
  description: string;
}

/** Fields compared during a Bologna update (the order is the display order). */
export const DEFINITION_FIELDS = [
  'name',
  'semester',
  'category',
  'credits',
  'ects',
  'theoryHours',
  'practiceHours',
  'language',
  'objectives',
  'content',
  'prerequisites',
] as const;
export type DefinitionField = (typeof DEFINITION_FIELDS)[number];

export const DEFINITION_FIELD_LABELS: Record<DefinitionField | 'outcomes', string> = {
  name: 'Ders adı',
  semester: 'Yarıyıl',
  category: 'Zorunlu/Seçmeli',
  credits: 'Kredi',
  ects: 'AKTS',
  theoryHours: 'Teori saati',
  practiceHours: 'Uygulama saati',
  language: 'Öğretim dili',
  objectives: 'Dersin amacı',
  content: 'Dersin içeriği',
  prerequisites: 'Ön koşullar',
  outcomes: 'Öğrenme çıktıları',
};

/** Normalised course data as read from a Bologna source. Missing fields stay null; they are never invented. */
export interface IDefinitionData {
  code: string;
  name: string;
  semester: number | null;
  category: CourseCategory | null;
  credits: number | null;
  ects: number | null;
  theoryHours: number | null;
  practiceHours: number | null;
  language: string | null;
  objectives: string | null;
  content: string | null;
  prerequisites: string | null;
  outcomes: IOutcomeDefinition[];
  /** Other columns present in the source, kept verbatim. */
  extra: Record<string, string>;
}

export interface ICourseDefinition extends IDefinitionData {
  department: Types.ObjectId;
  version: number;
  source: IBolognaSource & { importId?: Types.ObjectId; importedAt?: Date };
  /** KAYNAKTA_YOK: the latest approved import did not contain the course (it is kept, not deleted). */
  sourceStatus: 'KAYNAKTA_VAR' | 'KAYNAKTA_YOK';
  createdBy: Types.ObjectId;
  updatedBy?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}
export type CourseDefinitionDocument = HydratedDocument<ICourseDefinition>;

const outcomeSchema = new Schema<IOutcomeDefinition>(
  { code: { type: String, required: true, trim: true, maxlength: 20 }, description: { type: String, required: true, maxlength: 1000 } },
  { _id: false },
);

const sourceSchema = new Schema(
  {
    type: { type: String, enum: ['FILE', 'API', 'WEB', 'SYNTHETIC'], required: true },
    label: { type: String, required: true, maxlength: 255 },
    fileName: { type: String, maxlength: 255 },
    sha256: { type: String },
    format: { type: String, enum: ['XLSX', 'CSV', 'JSON'] },
    importId: { type: Schema.Types.ObjectId, ref: 'BolognaImport' },
    importedAt: { type: Date },
  },
  { _id: false },
);

const definitionFields = {
  code: { type: String, required: true, trim: true, maxlength: 15 },
  name: { type: String, required: true, trim: true, maxlength: 200 },
  semester: { type: Number, default: null, min: 1, max: 12 },
  category: { type: String, enum: [...Object.values(COURSE_CATEGORIES), null], default: null },
  credits: { type: Number, default: null, min: 0 },
  ects: { type: Number, default: null, min: 0 },
  theoryHours: { type: Number, default: null, min: 0 },
  practiceHours: { type: Number, default: null, min: 0 },
  language: { type: String, default: null, maxlength: 50 },
  objectives: { type: String, default: null, maxlength: 5000 },
  content: { type: String, default: null, maxlength: 10000 },
  prerequisites: { type: String, default: null, maxlength: 1000 },
  outcomes: { type: [outcomeSchema], default: [] },
  extra: { type: Schema.Types.Mixed, default: {} },
};

const courseDefinitionSchema = new Schema<ICourseDefinition>(
  {
    department: { type: Schema.Types.ObjectId, ref: 'Department', required: true },
    ...definitionFields,
    version: { type: Number, default: 1 },
    source: { type: sourceSchema, required: true },
    sourceStatus: { type: String, enum: ['KAYNAKTA_VAR', 'KAYNAKTA_YOK'], default: 'KAYNAKTA_VAR' },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true, optimisticConcurrency: true, toJSON: { versionKey: false } },
);
courseDefinitionSchema.index({ department: 1, code: 1 }, { unique: true });
export const CourseDefinition: Model<ICourseDefinition> = model<ICourseDefinition>('CourseDefinition', courseDefinitionSchema);

// ------------------------------------------------------------------ versions

export interface IFieldChange {
  field: string;
  label: string;
  oldValue: unknown;
  newValue: unknown;
}

export interface ICourseDefinitionVersion {
  definition: Types.ObjectId;
  department: Types.ObjectId;
  version: number;
  snapshot: IDefinitionData;
  changeType: 'OLUSTURULDU' | 'GUNCELLENDI';
  fieldChanges: IFieldChange[];
  source: IBolognaSource;
  importId?: Types.ObjectId;
  approvedBy: Types.ObjectId;
  approvedAt: Date;
}

const fieldChangeSchema = new Schema<IFieldChange>(
  { field: String, label: String, oldValue: Schema.Types.Mixed, newValue: Schema.Types.Mixed },
  { _id: false },
);

const definitionVersionSchema = new Schema<ICourseDefinitionVersion>(
  {
    definition: { type: Schema.Types.ObjectId, ref: 'CourseDefinition', required: true },
    department: { type: Schema.Types.ObjectId, ref: 'Department', required: true },
    version: { type: Number, required: true },
    snapshot: { type: Schema.Types.Mixed, required: true },
    changeType: { type: String, enum: ['OLUSTURULDU', 'GUNCELLENDI'], required: true },
    fieldChanges: { type: [fieldChangeSchema], default: [] },
    source: { type: sourceSchema, required: true },
    importId: { type: Schema.Types.ObjectId, ref: 'BolognaImport' },
    approvedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    approvedAt: { type: Date, required: true },
  },
  { timestamps: true, toJSON: { versionKey: false } },
);
definitionVersionSchema.index({ definition: 1, version: 1 }, { unique: true });
export const CourseDefinitionVersion: Model<ICourseDefinitionVersion> = model<ICourseDefinitionVersion>(
  'CourseDefinitionVersion',
  definitionVersionSchema,
);

// ------------------------------------------------------------------ import batches

export type ImportChangeType = 'YENI' | 'GUNCELLENEN' | 'DEGISMEYEN' | 'KAYNAKTA_YOK';

export interface IImportItem {
  code: string;
  name: string;
  changeType: ImportChangeType;
  definition?: Types.ObjectId;
  /** Normalised incoming data (absent for KAYNAKTA_YOK). */
  incoming?: IDefinitionData;
  fieldChanges: IFieldChange[];
  /** Whether the department head selected the item for application. */
  selected: boolean;
}

export interface IBolognaImport {
  department: Types.ObjectId;
  source: IBolognaSource;
  status: 'BEKLIYOR' | 'UYGULANDI' | 'REDDEDILDI';
  items: IImportItem[];
  warnings: string[];
  /** Definition versions (by course code) the comparison was made against; used to refuse stale approvals. */
  baseVersions: Record<string, number>;
  /** Fields present in the source; others are neither compared nor overwritten. */
  sourceFields: string[];
  createdBy: Types.ObjectId;
  decidedBy?: Types.ObjectId;
  decidedAt?: Date;
  decisionNote?: string;
  appliedCount: number;
  createdAt: Date;
  updatedAt: Date;
}
export type BolognaImportDocument = HydratedDocument<IBolognaImport>;

const importItemSchema = new Schema<IImportItem>(
  {
    code: { type: String, required: true },
    name: { type: String, default: '' },
    changeType: { type: String, enum: ['YENI', 'GUNCELLENEN', 'DEGISMEYEN', 'KAYNAKTA_YOK'], required: true },
    definition: { type: Schema.Types.ObjectId, ref: 'CourseDefinition' },
    incoming: { type: Schema.Types.Mixed },
    fieldChanges: { type: [fieldChangeSchema], default: [] },
    selected: { type: Boolean, default: true },
  },
  { _id: false },
);

const bolognaImportSchema = new Schema<IBolognaImport>(
  {
    department: { type: Schema.Types.ObjectId, ref: 'Department', required: true },
    source: { type: sourceSchema, required: true },
    status: { type: String, enum: ['BEKLIYOR', 'UYGULANDI', 'REDDEDILDI'], default: 'BEKLIYOR' },
    items: { type: [importItemSchema], default: [] },
    warnings: { type: [String], default: [] },
    baseVersions: { type: Schema.Types.Mixed, default: {} },
    sourceFields: { type: [String], default: [] },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    decidedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    decidedAt: { type: Date },
    decisionNote: { type: String, maxlength: 300 },
    appliedCount: { type: Number, default: 0 },
  },
  { timestamps: true, optimisticConcurrency: true, toJSON: { versionKey: false } },
);
bolognaImportSchema.index({ department: 1, createdAt: -1 });
export const BolognaImport: Model<IBolognaImport> = model<IBolognaImport>('BolognaImport', bolognaImportSchema);
