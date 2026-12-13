import { execFileSync } from 'child_process';
import fs from 'fs';

/**
 * Restricts a first-login file to the account running the command: on Windows only that user keeps access
 * (inherited permissions removed), elsewhere mode 600. Returns false when the restriction could not be applied.
 */
export function protectFile(file: string): boolean {
  try {
    if (process.platform === 'win32') {
      const user = process.env.USERNAME;
      if (!user) return false;
      const who = process.env.USERDOMAIN ? `${process.env.USERDOMAIN}\\${user}` : user;
      execFileSync('icacls', [file, '/inheritance:r', '/grant:r', `${who}:F`], { stdio: 'ignore' });
    } else {
      fs.chmodSync(file, 0o600);
    }
    return true;
  } catch {
    return false;
  }
}

const stamp = (d: Date) => {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
};

/**
 * Writes a first-login file (temporary passwords). An existing file is never overwritten: it is renamed to
 * "<name>.onceki-<time>.txt", marked as no longer valid and protected like the new file. Nothing is printed.
 */
export function writeCredentialsFile(file: string, header: string[], lines: string[]) {
  let previous: string | null = null;
  const now = new Date();
  if (fs.existsSync(file)) {
    previous = `${file.replace(/\.txt$/i, '')}.onceki-${stamp(now)}.txt`;
    fs.renameSync(file, previous);
    const old = fs.readFileSync(previous, 'utf8');
    fs.writeFileSync(previous, `GEÇERSİZ: Bu dosyadaki şifreler ${now.toLocaleString('tr-TR')} tarihinde yenilendi ve artık çalışmaz. Yalnızca kayıt için saklanır.\r\n\r\n${old}`);
    protectFile(previous);
  }
  fs.writeFileSync(file, `${header.join('\r\n')}\r\n\r\n${lines.join('\r\n')}\r\n`, { mode: 0o600 });
  return { file, previous, protectedFile: protectFile(file) };
}
