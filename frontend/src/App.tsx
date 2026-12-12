import { lazy, Suspense } from 'react';
import { Route, Routes } from 'react-router-dom';
import { LoadingState } from './components/ui/States';
import { AppLayout } from './components/layout/AppLayout';
import { HomeRedirect, ProtectedRoute, PublicOnlyRoute, RoleRoute } from './components/routing/Guards';
import { ALL_ROLES, MANAGEMENT_ROLES } from './lib/roles';
import { AdminCoursesPage } from './pages/admin/AdminCoursesPage';
import { AdminLayout } from './pages/admin/AdminLayout';
import { AdminOverviewPage } from './pages/admin/AdminOverviewPage';
import { AuditLogPage } from './pages/admin/AuditLogPage';
import { ErrorLogsPage } from './pages/admin/ErrorLogsPage';
import { DepartmentHeadsPage, DepartmentsPage, FacultiesPage, LegacyMappingPage, TermsPage } from './pages/admin/OrgPages';
import { OpticalTemplatesPage } from './pages/admin/OpticalTemplatesPage';
import { PoliciesPage } from './pages/admin/PoliciesPage';
import { ResetRequestsPage } from './pages/admin/ResetRequestsPage';
import { SystemSettingsPage } from './pages/admin/SettingsPages';
import { UsersPage } from './pages/admin/UsersPage';
import { ChangePasswordPage } from './pages/auth/ChangePasswordPage';
import { ForgotPasswordPage } from './pages/auth/ForgotPasswordPage';
import { LoginPage } from './pages/auth/LoginPage';
import { AcademicYearPage } from './pages/courses/AcademicYearPage';
import { CourseDetailPage } from './pages/courses/CourseDetailPage';
import { TermEvaluationPage } from './pages/courses/TermEvaluationPage';
import { CoursesPage } from './pages/courses/CoursesPage';
import { BolognaPage, ImportReviewPage } from './pages/department/BolognaPages';
import { CompletionPage } from './pages/department/CompletionPage';
import { DepartmentLayout } from './pages/department/DepartmentLayout';
import { OfferingsPage } from './pages/department/OfferingsPage';
import { ExamWizardPage } from './pages/exams/ExamWizardPage';
import { NotFoundPage } from './pages/ErrorPages';

// Phase 4 screens and charts are loaded on demand (Suspense boundary in AppLayout).
const AiSettingsPage = lazy(() => import('./pages/admin/AiSettingsPage').then((m) => ({ default: m.AiSettingsPage })));
const AnswerKeyReviewPage = lazy(() => import('./pages/phase4/AnswerKeyReviewPage').then((m) => ({ default: m.AnswerKeyReviewPage })));
const ImprovementPage = lazy(() => import('./pages/phase4/ImprovementPage').then((m) => ({ default: m.ImprovementPage })));
const OmrPage = lazy(() => import('./pages/phase4/OmrPage').then((m) => ({ default: m.OmrPage })));
const OpenScoringPage = lazy(() => import('./pages/phase4/OpenScoringPage').then((m) => ({ default: m.OpenScoringPage })));
const OutcomeMappingPage = lazy(() => import('./pages/phase4/OutcomeMappingPage').then((m) => ({ default: m.OutcomeMappingPage })));
const QuestionBankPage = lazy(() => import('./pages/phase4/QuestionBankPage').then((m) => ({ default: m.QuestionBankPage })));
const ReportsPage = lazy(() => import('./pages/phase4/ReportsPage').then((m) => ({ default: m.ReportsPage })));
const ArchivePage = lazy(() => import('./pages/phase4/ArchivePages').then((m) => ({ default: m.ArchivePage })));
const ProgramOutcomesPage = lazy(() => import('./pages/department/ProgramOutcomesPage').then((m) => ({ default: m.ProgramOutcomesPage })));
const OfferingArchivePage = lazy(() => import('./pages/phase4/ArchivePages').then((m) => ({ default: m.OfferingArchivePage })));

const ExamAnalysisPage = lazy(() => import('./pages/exams/ExamAnalysisPage').then((m) => ({ default: m.ExamAnalysisPage })));
const TermComparisonPage = lazy(() => import('./pages/phase4/TermComparisonPage').then((m) => ({ default: m.TermComparisonPage })));

export default function App() {
  return (
    <Routes>
      <Route element={<PublicOnlyRoute />}>
        <Route path="/giris" element={<LoginPage />} />
        <Route path="/sifremi-unuttum" element={<ForgotPasswordPage />} />
      </Route>

      <Route element={<ProtectedRoute />}>
        <Route path="/sifre-degistir" element={<ChangePasswordPage />} />

        <Route element={<AppLayout />}>
          <Route index element={<HomeRedirect />} />

          {/* Course work: whoever is assigned to a course (the backend checks the assignment). */}
          <Route element={<RoleRoute roles={ALL_ROLES} />}>
            <Route path="/akademik-yil" element={<AcademicYearPage />} />
            <Route path="/dersler" element={<CoursesPage />} />
            <Route path="/dersler/:courseId" element={<CourseDetailPage />} />
            <Route path="/dersler/:courseId/donem-degerlendirme" element={<TermEvaluationPage />} />
            <Route path="/sinavlar/:examId" element={<ExamWizardPage />} />
            <Route path="/sinavlar/:examId/cevap-anahtari-kontrolu" element={<AnswerKeyReviewPage />} />
            <Route path="/sinavlar/:examId/optik-tara" element={<OmrPage />} />
            <Route path="/sinavlar/:examId/ogrenme-ciktisi-eslestir" element={<OutcomeMappingPage />} />
            <Route path="/sinavlar/:examId/acik-uclu-puanlama" element={<OpenScoringPage />} />
            <Route
              path="/dersler/:courseId/donem-karsilastirmasi"
              element={
                <Suspense fallback={<LoadingState />}>
                  <TermComparisonPage />
                </Suspense>
              }
            />
            <Route path="/raporlar" element={<ReportsPage />} />
            <Route path="/arsiv" element={<ArchivePage />} />
            <Route path="/arsiv/:courseId" element={<OfferingArchivePage />} />
            <Route path="/iyilestirme" element={<ImprovementPage />} />
            <Route path="/soru-bankasi" element={<QuestionBankPage />} />
            <Route
              path="/sinavlar/:examId/analiz"
              element={
                <Suspense fallback={<LoadingState />}>
                  <ExamAnalysisPage />
                </Suspense>
              }
            />
          </Route>

          <Route element={<RoleRoute roles={['BOLUM_BASKANI']} />}>
            <Route path="/bolum" element={<DepartmentLayout />}>
              <Route index element={<OfferingsPage />} />
              <Route path="bologna" element={<BolognaPage />} />
              <Route path="bologna/:importId" element={<ImportReviewPage />} />
              <Route path="takip" element={<CompletionPage />} />
              <Route path="program-ciktilari" element={<ProgramOutcomesPage />} />
            </Route>
          </Route>

          <Route element={<RoleRoute roles={MANAGEMENT_ROLES} />}>
            <Route path="/yonetim" element={<AdminLayout />}>
              <Route index element={<AdminOverviewPage />} />
              <Route path="kullanicilar" element={<UsersPage />} />
              <Route path="sifre-talepleri" element={<ResetRequestsPage />} />
              <Route path="islem-kayitlari" element={<AuditLogPage />} />
              <Route element={<RoleRoute roles={['DEKANLIK']} />}>
                <Route path="fakulteler" element={<FacultiesPage />} />
                <Route path="bolumler" element={<DepartmentsPage />} />
                <Route path="bolum-baskanlari" element={<DepartmentHeadsPage />} />
                <Route path="donemler" element={<TermsPage />} />
                <Route path="eski-kayitlar" element={<LegacyMappingPage />} />
                <Route path="dersler" element={<AdminCoursesPage />} />
                <Route path="degerlendirme-kurallari" element={<PoliciesPage />} />
                <Route path="optik-sablonlar" element={<OpticalTemplatesPage />} />
                <Route path="ayarlar" element={<SystemSettingsPage />} />
                <Route path="hata-kayitlari" element={<ErrorLogsPage />} />
                <Route path="yapay-zeka" element={<AiSettingsPage />} />
              </Route>
            </Route>
          </Route>

          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Route>
    </Routes>
  );
}
