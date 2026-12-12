import fs from 'fs';
import path from 'path';

/**
 * Drawn sheets (exam papers inside Word/Excel reports, the optical form as PNG) need a font with
 * Turkish letters. Linux servers may have none installed, so the one shipped with the dependencies
 * is used (fonts.conf). Must run before the image library draws its first text.
 */
const file = path.resolve(__dirname, '../../fonts.conf');
if (process.platform === 'linux' && !process.env.FONTCONFIG_FILE && fs.existsSync(file)) process.env.FONTCONFIG_FILE = file;
