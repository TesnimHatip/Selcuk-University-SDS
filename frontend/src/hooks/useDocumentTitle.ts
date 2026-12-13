import { useEffect } from 'react';

/** Browser tab title; screen readers announce it when the page changes. */
export function useDocumentTitle(title?: string) {
  useEffect(() => {
    document.title = title ? `${title} | SDS` : 'SDS | Selçuk Üniversitesi';
  }, [title]);
}
