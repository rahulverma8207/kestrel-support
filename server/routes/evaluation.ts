import { Router } from 'express';
import { getDb } from '../db/database.ts';
import { AuthenticatedRequest, requireAuth, requireRole } from '../middleware/auth.ts';
import { formatGeminiError } from '../services/gemini.ts';
import { GOLDEN_EVAL_DATASET, runAutomatedEvaluation } from '../services/evaluator.ts';

const router = Router();

router.get('/dataset', requireAuth, (_req, res) => {
  res.json({ dataset: GOLDEN_EVAL_DATASET });
});

router.get('/runs', requireAuth, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const runs = db
    .prepare(
      `SELECT r.*, u.name as runByName
       FROM eval_runs r
       LEFT JOIN users u ON u.id = r.run_by
       WHERE r.org_id = ?
       ORDER BY r.created_at DESC
       LIMIT 20`
    )
    .all(req.user!.orgId);

  res.json({ runs });
});

router.get('/runs/:id', requireAuth, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const run = db
    .prepare('SELECT * FROM eval_runs WHERE id = ? AND org_id = ?')
    .get(req.params.id, req.user!.orgId);

  if (!run) {
    res.status(404).json({ error: 'Evaluation run not found.' });
    return;
  }

  const results = db
    .prepare('SELECT * FROM eval_results WHERE run_id = ?')
    .all(req.params.id);

  res.json({ run, results });
});

router.post(
  '/run',
  requireAuth,
  requireRole(['ADMIN']),
  async (req: AuthenticatedRequest, res) => {
    try {
      const db = getDb();
      const output = await runAutomatedEvaluation(db, req.user!);
      res.status(201).json(output);
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  }
);

export default router;
