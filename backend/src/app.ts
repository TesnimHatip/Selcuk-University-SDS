import cors from 'cors';
import fs from 'fs';
import path from 'path';
import express from 'express';
import helmet from 'helmet';
import morgan from 'morgan';
import { env } from './config/env';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import apiRoutes from './routes';
import { z } from 'zod';

// Default validation messages in Turkish (field-specific messages in the schemas take precedence).
z.config(z.locales.tr());

export function createApp() {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          ...helmet.contentSecurityPolicy.getDefaultDirectives(),
          // Fonts of the web application; previews of the user's own images and PDFs use blob: URLs.
          'style-src': ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          'font-src': ["'self'", 'https://fonts.gstatic.com', 'data:'],
          'img-src': ["'self'", 'data:', 'blob:'],
          'frame-src': ["'self'", 'blob:'],
          'object-src': ["'none'"],
        },
      },
    }),
  );
  app.use(cors({ origin: env.clientUrls, credentials: false }));
  app.use(express.json({ limit: '1mb' }));
  if (!env.isProduction) app.use(morgan('dev'));

  app.use('/api', apiRoutes);

  // Single-service deployment: the built frontend from the same origin. Unknown /api paths still
  // return JSON errors; every other path is a screen of the web application (refresh works).
  if (env.webDir) {
    const index = path.join(env.webDir, 'index.html');
    if (!fs.existsSync(index)) throw new Error(`WEB_DIR içinde index.html bulunamadı: ${env.webDir}. Önce frontend derlemesini çalıştırın.`);
    app.use('/assets', express.static(path.join(env.webDir, 'assets'), { immutable: true, maxAge: '365d', fallthrough: true }));
    app.use(express.static(env.webDir, { index: false, maxAge: '1h' }));
    app.get(/^(?!\/api(?:\/|$)).*/, (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(index);
    });
  }

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
