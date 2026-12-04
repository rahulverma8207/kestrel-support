import dotenv from 'dotenv';
dotenv.config();

import express from 'express';
import rateLimit from 'express-rate-limit';
import path from 'path';
import { config } from './server/config.ts';
import { getDb } from './server/db/database.ts';
import { seedDatabase } from './server/db/seed.ts';
import analyticsRouter from './server/routes/analytics.ts';
import authRouter from './server/routes/auth.ts';
import chatRouter from './server/routes/chat.ts';
import documentsRouter from './server/routes/documents.ts';
import evaluationRouter from './server/routes/evaluation.ts';
import settingsRouter from './server/routes/settings.ts';
import ticketsRouter from './server/routes/tickets.ts';

export async function createApp() {
  const app = express();
  app.set('trust proxy', 1);

  // Initialize SQLite schema & idempotent seed data
  const db = getDb();
  seedDatabase(db);

  // Security headers & CORS (same-origin + configured APP_URL only)
  app.use((req, res, next) => {
    const allowedOrigin = process.env.APP_URL;
    const reqOrigin = req.headers.origin;
    if (reqOrigin && allowedOrigin && reqOrigin === allowedOrigin) {
      res.setHeader('Access-Control-Allow-Origin', reqOrigin);
      res.setHeader('Vary', 'Origin');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    if (req.method === 'OPTIONS') {
      res.sendStatus(204);
      return;
    }
    next();
  });

  app.use(express.json({ limit: '2mb' }));

  const apiLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 180,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Rate limit exceeded. Please pause briefly before retrying.' },
  });

  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 60,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many authentication attempts. Please try again later.' },
  });

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'kestrel-support' });
  });

  app.use('/api/auth', authLimiter, authRouter);
  app.use('/api/chat', apiLimiter, chatRouter);
  app.use('/api/conversations', apiLimiter, (req, res, next) => {
    req.url = `/conversations${req.url === '/' ? '' : req.url}`;
    chatRouter(req, res, next);
  });
  app.use('/api/feedback', apiLimiter, (req, res, next) => {
    req.url = `/feedback${req.url === '/' ? '' : req.url}`;
    chatRouter(req, res, next);
  });
  app.use('/api/documents', apiLimiter, documentsRouter);
  app.use('/api/tickets', apiLimiter, ticketsRouter);
  app.use('/api/analytics', apiLimiter, analyticsRouter);
  app.use('/api/evaluation', apiLimiter, evaluationRouter);
  app.use('/api', apiLimiter, settingsRouter);

  // API error handler
  app.use('/api', (err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error('API Error:', err);
    if (err?.code === 'LIMIT_FILE_SIZE') {
      res.status(413).json({ error: 'File exceeds the 10 MB upload limit.' });
      return;
    }
    res.status(err?.status || 500).json({ error: err?.message || 'Internal server error' });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  return app;
}

const isDirectRun =
  process.argv[1] &&
  (process.argv[1].endsWith('server.ts') || process.argv[1].endsWith('server.js'));

if (isDirectRun) {
  createApp().then((app) => {
    app.listen(config.port, '0.0.0.0', () => {
      console.log(`Kestrel Support server listening on http://0.0.0.0:${config.port}`);
    });
  });
}
