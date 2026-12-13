import { ArrowLeft, CheckCircle2, Mail, Send } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { AuthLayout } from '../../components/layout/AuthLayout';
import { Button, ButtonLink } from '../../components/ui/Button';
import { TextField } from '../../components/ui/FormControls';
import { useDocumentTitle } from '../../hooks/useDocumentTitle';
import { getErrorMessage } from '../../lib/api';
import { authService } from '../../services/authService';

export function ForgotPasswordPage() {
  useDocumentTitle('Şifremi Unuttum');
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [doneMessage, setDoneMessage] = useState('');

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError('E-posta adresi eksik veya hatalı. Örnek: ad.soyad@selcuk.edu.tr');
      return;
    }
    setError('');
    setSubmitting(true);
    try {
      setDoneMessage(await authService.forgotPassword(email.trim()));
    } catch (err) {
      setError(getErrorMessage(err, 'Talep gönderilemedi.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout>
      <Link to="/giris" className="mb-5 inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink">
        <ArrowLeft className="size-4" /> Giriş sayfasına dön
      </Link>

      <h1 className="text-2xl font-semibold text-ink">Şifremi Unuttum</h1>

      {doneMessage ? (
        <div className="mt-6 space-y-6">
          <div role="status" className="flex gap-3 rounded-xl border border-success/20 bg-success-soft p-4">
            <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-success" />
            <div>
              <p className="text-sm font-semibold text-ink">Talebiniz iletildi</p>
              <p className="mt-1 text-sm text-ink-700">{doneMessage}</p>
            </div>
          </div>
          <ButtonLink to="/giris" variant="dark" className="w-full">
            Giriş Sayfasına Dön
          </ButtonLink>
        </div>
      ) : (
        <>
          <p className="mt-2 text-sm text-muted">
            Kurumsal e-posta adresinizi yazın. Talebiniz biriminizin yöneticisine iletilir; onaylanınca size geçici bir şifre verilir.
          </p>
          <form onSubmit={handleSubmit} noValidate className="mt-6 space-y-5">
            <TextField
              label="E-posta"
              type="email"
              autoComplete="username"
              placeholder="ad.soyad@selcuk.edu.tr"
              icon={<Mail className="size-4" />}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              error={error}
              autoFocus
            />
            <Button type="submit" size="lg" className="w-full" loading={submitting} icon={<Send className="size-4" />}>
              Talep Gönder
            </Button>
          </form>
        </>
      )}
    </AuthLayout>
  );
}
