import { ArrowLeft, Check, Circle, ShieldAlert } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { AuthLayout } from '../../components/layout/AuthLayout';
import { Button } from '../../components/ui/Button';
import { PasswordField } from '../../components/ui/FormControls';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useDocumentTitle } from '../../hooks/useDocumentTitle';
import { getErrorMessage, getFieldErrors } from '../../lib/api';
import { cn } from '../../lib/cn';
import { homePathFor } from '../../lib/roles';
import { authService } from '../../services/authService';

const RULES = [
  { label: 'En az 8 karakter', test: (p: string) => p.length >= 8 },
  { label: 'En az bir harf', test: (p: string) => /[A-Za-zÇĞİÖŞÜçğıöşü]/.test(p) },
  { label: 'En az bir rakam', test: (p: string) => /[0-9]/.test(p) },
];

type Fields = 'currentPassword' | 'newPassword' | 'confirmPassword';

export function ChangePasswordPage() {
  useDocumentTitle('Şifre Değiştir');
  const { user, setSession, logout } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const forced = !!user?.mustChangePassword;

  const [values, setValues] = useState<Record<Fields, string>>({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  });
  const [errors, setErrors] = useState<Partial<Record<Fields, string>>>({});
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const set = (field: Fields) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setValues((v) => ({ ...v, [field]: e.target.value }));

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const next: typeof errors = {};
    if (!values.currentPassword) next.currentPassword = 'Mevcut şifrenizi giriniz.';
    if (!RULES.every((r) => r.test(values.newPassword))) next.newPassword = 'Yeni şifre kurallara uymuyor.';
    else if (values.newPassword === values.currentPassword) next.newPassword = 'Yeni şifre mevcut şifreden farklı olmalıdır.';
    if (values.confirmPassword !== values.newPassword) next.confirmPassword = 'Şifreler eşleşmiyor.';
    setErrors(next);
    setFormError('');
    if (Object.keys(next).length > 0) return;

    setSubmitting(true);
    try {
      const session = await authService.changePassword(values);
      setSession(session.token, session.user);
      toast.success('Şifreniz değiştirildi.');
      navigate(homePathFor(session.user), { replace: true });
    } catch (error) {
      setErrors(getFieldErrors(error) as typeof errors);
      setFormError(getErrorMessage(error, 'Şifre değiştirilemedi.'));
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout>
      {!forced && (
        <button
          type="button"
          onClick={() => navigate(-1)}
          className="mb-5 inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink"
        >
          <ArrowLeft className="size-4" /> Geri dön
        </button>
      )}

      <h1 className="text-2xl font-semibold text-ink">{forced ? 'Yeni Şifrenizi Belirleyin' : 'Şifre Değiştir'}</h1>

      {forced ? (
        <div className="mt-4 flex gap-3 rounded-xl border border-gold-200 bg-gold-50 p-4">
          <ShieldAlert className="mt-0.5 size-5 shrink-0 text-gold-700" />
          <p className="text-sm text-ink-700">
            Geçici şifreyle giriş yaptınız. Devam etmek için kendi şifrenizi belirleyin.
          </p>
        </div>
      ) : (
        <p className="mt-2 text-sm text-muted">Şifreniz değiştiğinde diğer cihazlardaki oturumlarınız kapatılır.</p>
      )}

      <form onSubmit={handleSubmit} noValidate className="mt-6 space-y-5">
        {formError && (
          <div role="alert" className="rounded-lg border border-danger/20 bg-danger-soft px-4 py-3 text-sm text-danger">
            {formError}
          </div>
        )}
        <PasswordField
          label={forced ? 'Geçici Şifre' : 'Mevcut Şifre'}
          autoComplete="current-password"
          value={values.currentPassword}
          onChange={set('currentPassword')}
          error={errors.currentPassword}
          autoFocus
        />
        <PasswordField
          label="Yeni Şifre"
          autoComplete="new-password"
          value={values.newPassword}
          onChange={set('newPassword')}
          error={errors.newPassword}
        />
        <ul className="grid gap-1.5 sm:grid-cols-3" aria-label="Şifre kuralları">
          {RULES.map((rule) => {
            const ok = rule.test(values.newPassword);
            return (
              <li key={rule.label} className={cn('flex items-center gap-1.5 text-xs', ok ? 'text-success' : 'text-muted')}>
                {ok ? <Check className="size-3.5" /> : <Circle className="size-3" />}
                {rule.label}
              </li>
            );
          })}
        </ul>
        <PasswordField
          label="Yeni Şifre (Tekrar)"
          autoComplete="new-password"
          value={values.confirmPassword}
          onChange={set('confirmPassword')}
          error={errors.confirmPassword}
        />

        <Button type="submit" size="lg" className="w-full" loading={submitting}>
          Şifremi Değiştir
        </Button>
        {forced && (
          <Button
            variant="ghost"
            className="w-full"
            onClick={async () => {
              await logout();
              navigate('/giris', { replace: true });
            }}
          >
            Çıkış Yap
          </Button>
        )}
      </form>
    </AuthLayout>
  );
}
