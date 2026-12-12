import { Component, type ReactNode } from 'react';
import { Card } from '../ui/Card';
import { ErrorState } from '../ui/States';

/** Shows a Turkish error state instead of a blank page if a screen throws while rendering. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.error('[ui]', error);
  }

  render() {
    if (this.state.failed) {
      return (
        <Card>
          <ErrorState
            title="Sayfa görüntülenemedi"
            message="Beklenmeyen bir hata oluştu. Sayfayı yenileyerek tekrar deneyin."
            onRetry={() => window.location.reload()}
          />
        </Card>
      );
    }
    return this.props.children;
  }
}
