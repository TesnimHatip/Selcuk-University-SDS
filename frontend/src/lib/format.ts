const dateTimeFormatter = new Intl.DateTimeFormat('tr-TR', {
  day: '2-digit',
  month: 'long',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

const dateFormatter = new Intl.DateTimeFormat('tr-TR', { day: '2-digit', month: 'long', year: 'numeric' });

export const formatDateTime = (value?: string) => (value ? dateTimeFormatter.format(new Date(value)) : '—');
export const formatDate = (value?: string) => (value ? dateFormatter.format(new Date(value)) : '—');

export const ACADEMIC_YEAR_PATTERN = /^(\d{4})-(\d{4})$/;

export function isValidAcademicYear(value: string): boolean {
  const match = ACADEMIC_YEAR_PATTERN.exec(value);
  return !!match && Number(match[2]) === Number(match[1]) + 1;
}
