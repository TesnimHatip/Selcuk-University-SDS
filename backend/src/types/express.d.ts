import type { CourseDocument } from '../models/Course';
import type { ExamDocument } from '../models/Exam';
import type { UserDocument } from '../models/User';
import type { CourseAccess } from '../services/courseAccessService';

declare global {
  namespace Express {
    interface Request {
      /** Set by the authenticate middleware. */
      user?: UserDocument;
      /** Set by the requireCourseAccess / requireExamAccess middleware. */
      course?: CourseDocument;
      /** Assignment role and writability of the course for the signed-in user. */
      courseAccess?: CourseAccess;
      /** Set by the requireExamAccess middleware. */
      exam?: ExamDocument;
    }
  }
}

export {};
