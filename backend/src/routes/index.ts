import { Router } from 'express';
import mongoose from 'mongoose';
import adminRoutes from './adminRoutes';
import auditRoutes from './auditRoutes';
import authRoutes from './authRoutes';
import courseRoutes from './courseRoutes';
import departmentRoutes from './departmentRoutes';
import examRoutes from './examRoutes';
import orgRoutes from './orgRoutes';
import { aiRoutes, bankRoutes, historyRoutes, improvementRoutes, programOutcomeRoutes, reportRoutes } from './phase4Routes';
import { pendingMigrations } from '../migrations';
import { sendSuccess } from '../utils/apiResponse';

const router = Router();

router.get('/health', async (_req, res) => {
  const connected = mongoose.connection.readyState === 1;
  sendSuccess(res, {
    status: 'ok',
    database: connected ? 'connected' : 'disconnected',
    pendingMigrations: connected ? await pendingMigrations(mongoose.connection).catch(() => []) : [],
    time: new Date().toISOString(),
  });
});

router.use('/auth', authRoutes);
router.use('/courses', courseRoutes);
router.use('/exams', examRoutes);
router.use('/admin', adminRoutes);
router.use('/org', orgRoutes);
router.use('/department', departmentRoutes);
router.use('/audit', auditRoutes);
router.use('/ai', aiRoutes);
router.use('/reports', reportRoutes);
router.use('/history', historyRoutes);
router.use('/improvements', improvementRoutes);
router.use('/question-bank', bankRoutes);
router.use('/program-outcomes', programOutcomeRoutes);

export default router;
