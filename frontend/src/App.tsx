import { lazy } from 'react';
import { Navigate, Outlet, Route, Routes } from 'react-router-dom';
import { AppLayout } from './components/layout/AppLayout';
import { OpenLayout, ProtectedRoute, PublicOnlyRoute, RoleRoute, SettingsRoute, StartPage, TeachingRoute } from './components/routing/Guards';
import { MANAGEMENT_ROLES } from './lib/roles';
import { AdminOverviewPage } from './pages/admin/AdminOverviewPage';
import { AuditLogPage } from './pages/admin/AuditLogPage';
import { DepartmentsPage } from './pages/admin/DepartmentsPage';
import { ErrorLogsPage } from './pages/admin/ErrorLogsPage';
import { FacultiesPage, TermsPage } from './pages/admin/OrgPages';
import { PoliciesPage } from './pages/admin/PoliciesPage';
import { UsersPage } from './pages/admin/UsersPage';
import { ChangePasswordPage } from './pages/auth/ChangePasswordPage';
import { ForgotPasswordPage } from './pages/auth/ForgotPasswordPage';
import { LoginPage } from './pages/auth/LoginPage';
import { CourseDetailPage } from './pages/courses/CourseDetailPage';
import { CoursesPage } from './pages/courses/CoursesPage';
import { BolognaPage, ImportReviewPage } from './pages/department/BolognaPages';
import { CompletionPage } from './pages/department/CompletionPage';
import { DepartmentLayout } from './pages/department/DepartmentLayout';
import { DepartmentOverviewPage } from './pages/department/DepartmentOverviewPage';
import { LegacyMappingPage } from './pages/department/LegacyMappingPage';
import { OfferingsPage } from './pages/department/OfferingsPage';
import { SubmittedReportPage, SubmittedReportsPage } from './pages/department/SubmittedReportsPage';
import { NotFoundPage } from './pages/ErrorPages';
import { ExamWizardPage } from './pages/exams/ExamWizardPage';
import { HelpPage } from './pages/HelpPage';
import { OverviewTourPage } from './pages/public/OverviewTourPage';

// Larger screens are loaded on demand (Suspense boundary in AppLayout).
const SystemSettingsPage = lazy(() => import('./pages/admin/SystemSettingsPage').then((m) => ({ default: m.SystemSettingsPage })));
const OpticalTemplatesPage = lazy(() => import('./pages/admin/OpticalTemplatesPage').then((m) => ({ default: m.OpticalTemplatesPage })));
const AnswerKeyReviewPage = lazy(() => import('./pages/phase4/AnswerKeyReviewPage').then((m) => ({ default: m.AnswerKeyReviewPage })));
const OmrPage = lazy(() => import('./pages/phase4/OmrPage').then((m) => ({ default: m.OmrPage })));
const OpenScoringPage = lazy(() => import('./pages/phase4/OpenScoringPage').then((m) => ({ default: m.OpenScoringPage })));
const OutcomeMappingPage = lazy(() => import('./pages/phase4/OutcomeMappingPage').then((m) => ({ default: m.OutcomeMappingPage })));
const QuestionBankPage = lazy(() => import('./pages/phase4/QuestionBankPage').then((m) => ({ default: m.QuestionBankPage })));
const ReportsPage = lazy(() => import('./pages/reports/ReportsPage').then((m) => ({ default: m.ReportsPage })));
const FacultyReportPage = lazy(() => import('./pages/reports/ReportsPage').then((m) => ({ default: m.FacultyReportPage })));
const ArchivePage = lazy(() => import('./pages/phase4/ArchivePages').then((m) => ({ default: m.ArchivePage })));
const OfferingArchivePage = lazy(() => import('./pages/phase4/ArchivePages').then((m) => ({ default: m.OfferingArchivePage })));
const ExamAnalysisPage = lazy(() => import('./pages/exams/ExamAnalysisPage').then((m) => ({ default: m.ExamAnalysisPage })));
const TermComparisonPage = lazy(() => import('./pages/phase4/TermComparisonPage').then((m) => ({ default: m.TermComparisonPage })));

export default function App() {
  return (
    <Routes>
      {/* Open to everyone: general information, no academic data */}
      <Route index element={<StartPage />} />
      <Route element={<OpenLayout />}>
        <Route path="/hizli-tur" element={<OverviewTourPage />} />
        <Route path="/kilavuz" element={<HelpPage />} />
      </Route>

      {/* The former roles page: the role guides are in the user guide */}
      <Route path="/roller" element={<Navigate to="/kilavuz" replace />} />

      <Route element={<PublicOnlyRoute />}>
        <Route path="/giris" element={<LoginPage />} />
        <Route path="/sifremi-unuttum" element={<ForgotPasswordPage />} />
      </Route>

      <Route element={<ProtectedRoute />}>
        <Route path="/sifre-degistir" element={<ChangePasswordPage />} />

        <Route element={<AppLayout />}>
          {/* Teaching workspace: whoever is assigned to a course (the backend checks the assignment). */}
          <Route element={<TeachingRoute />}>
            <Route path="/dersler" element={<CoursesPage />} />
            <Route path="/dersler/:courseId" element={<CourseDetailPage />} />
            <Route path="/dersler/:courseId/donem-karsilastirmasi" element={<TermComparisonPage />} />
            <Route path="/sinavlar/:examId" element={<ExamWizardPage />} />
            <Route path="/sinavlar/:examId/analiz" element={<ExamAnalysisPage />} />
            <Route path="/sinavlar/:examId/cevap-anahtari-kontrolu" element={<AnswerKeyReviewPage />} />
            <Route path="/sinavlar/:examId/optik-tara" element={<OmrPage />} />
            <Route path="/sinavlar/:examId/ogrenme-ciktisi-eslestir" element={<OutcomeMappingPage />} />
            <Route path="/sinavlar/:examId/acik-uclu-puanlama" element={<OpenScoringPage />} />
            <Route path="/raporlar" element={<ReportsPage />} />
            <Route path="/soru-bankasi" element={<QuestionBankPage />} />
            <Route path="/arsiv" element={<ArchivePage />} />
            <Route path="/arsiv/:courseId" element={<OfferingArchivePage />} />
            <Route path="/kayitlar" element={<AuditLogPage />} />
            {/* Former addresses */}
            <Route path="/akademik-yil" element={<Navigate to="/dersler" replace />} />
            <Route path="/iyilestirme" element={<Navigate to="/dersler" replace />} />
          </Route>

          <Route element={<RoleRoute roles={['BOLUM_BASKANI']} />}>
            <Route path="/bolum" element={<DepartmentLayout />}>
              <Route index element={<DepartmentOverviewPage />} />
              <Route path="raporlar" element={<SubmittedReportsPage />} />
              <Route path="raporlar/:submissionId" element={<SubmittedReportPage />} />
              <Route path="dersler" element={<OfferingsPage />} />
              <Route path="eski-kayitlar" element={<LegacyMappingPage />} />
              <Route path="bologna" element={<BolognaPage />} />
              <Route path="bologna/:importId" element={<ImportReviewPage />} />
              <Route path="takip" element={<CompletionPage />} />
              {/* Former program-outcome screen: the data stays and is used in the MÜDEK report */}
              <Route path="program-ciktilari" element={<Navigate to="/bolum" replace />} />
            </Route>
          </Route>

          <Route element={<RoleRoute roles={MANAGEMENT_ROLES} />}>
            <Route path="/yonetim" element={<Outlet />}>
              <Route path="kullanicilar" element={<UsersPage />} />
              <Route path="sifre-talepleri" element={<Navigate to="/yonetim/kullanicilar?sekme=talepler" replace />} />
              <Route path="islem-kayitlari" element={<AuditLogPage />} />
              <Route element={<RoleRoute roles={['DEKANLIK', 'BILGI_ISLEM']} />}>
                <Route index element={<AdminOverviewPage />} />
                {/* System settings belong to Bilgi İşlem; the Dekanlık finds the analysis thresholds in its rules */}
                <Route path="ayarlar" element={<SettingsRoute element={<SystemSettingsPage />} />} />
                <Route path="hata-kayitlari" element={<ErrorLogsPage />} />
              </Route>
              <Route element={<RoleRoute roles={['DEKANLIK']} />}>
                <Route path="bolumler" element={<DepartmentsPage />} />
                <Route path="donemler" element={<TermsPage />} />
                <Route path="degerlendirme-kurallari" element={<PoliciesPage />} />
                <Route path="optik-sablonlar" element={<OpticalTemplatesPage />} />
                <Route path="fakulte-raporu" element={<FacultyReportPage />} />
              </Route>
              <Route element={<RoleRoute roles={['BILGI_ISLEM']} />}>
                <Route path="fakulteler" element={<FacultiesPage />} />
              </Route>
            </Route>
          </Route>

          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Route>
    </Routes>
  );
}
