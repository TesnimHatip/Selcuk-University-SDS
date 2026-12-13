import { LogIn, Lock, Mail } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { AuthLayout } from '../../components/layout/AuthLayout';
import { Button } from '../../components/ui/Button';
import { PasswordField, TextField } from '../../components/ui/FormControls';
import { useAuth } from '../../context/AuthContext';
import { useDocumentTitle } from '../../hooks/useDocumentTitle';
import { getErrorMessage } from '../../lib/api';
import { homePathFor } from '../../lib/roles';

export function LoginPage() {
  useDocumentTitle('Giriş');
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from;

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({});
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const nextErrors: typeof errors = {};
    if (!email.trim()) nextErrors.email = 'E-posta adresinizi yazın.';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) nextErrors.email = 'E-posta adresi eksik veya hatalı. Örnek: ad.soyad@selcuk.edu.tr';
    if (!password) nextErrors.password = 'Şifrenizi yazın.';
    setErrors(nextErrors);
    setFormError('');
    if (Object.keys(nextErrors).length > 0) return;

    setSubmitting(true);
    try {
      const user = await login(email.trim(), password);
      const target = user.mustChangePassword ? '/sifre-degistir' : from && from !== '/' ? from : homePathFor(user);
      navigate(target, { replace: true });
    } catch (error) {
      setFormError(getErrorMessage(error, 'Giriş yapılamadı.'));
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout>
      <div className="mb-6 border-b border-line pb-5">
        <h1 className="text-2xl font-semibold text-ink">Sisteme Giriş</h1>
        <p className="mt-1.5 text-sm text-muted">Kurumsal e-posta adresiniz ve şifrenizle giriş yapın.</p>
      </div>

      <form onSubmit={handleSubmit} noValidate className="space-y-5">
        {formError && (
          <div role="alert" className="rounded-lg border border-danger/20 bg-danger-soft px-4 py-3 text-sm text-danger">
            {formError}
          </div>
        )}

        <TextField
          label="E-posta"
          type="email"
          autoComplete="username"
          placeholder="ad.soyad@selcuk.edu.tr"
          icon={<Mail className="size-4" />}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          error={errors.email}
          autoFocus
        />

        <PasswordField
          label="Şifre"
          autoComplete="current-password"
          placeholder="Şifreniz"
          icon={<Lock className="size-4" />}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={errors.password}
        />

        <Button type="submit" size="lg" className="w-full" loading={submitting} icon={<LogIn className="size-4" />}>
          Giriş Yap
        </Button>
        <p className="text-center">
          <Link to="/sifremi-unuttum" className="text-sm font-medium text-ink-700 underline underline-offset-4 hover:text-ink">
            Şifremi Unuttum
          </Link>
        </p>
      </form>

      <p className="mt-6 border-t border-line pt-5 text-center text-sm text-muted">Hesabınız yoksa bölüm başkanlığınıza başvurun.</p>
    </AuthLayout>
  );
}
