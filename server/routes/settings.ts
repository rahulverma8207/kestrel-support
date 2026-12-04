import { Router } from 'express';
import { z } from 'zod';
import { getOrgAISettings } from '../agents/graph.ts';
import { getDb } from '../db/database.ts';
import { generateId } from '../db/seed.ts';
import { AuthenticatedRequest, requireAuth, requireRole } from '../middleware/auth.ts';

const router = Router();

const UpdateSettingsSchema = z.object({
  modelName: z.enum(['gemini-4-hydrogen', 'gemini-3.1-flash-lite']).optional(),
  chunkSize: z.number().int().min(200).max(2000).optional(),
  chunkOverlap: z.number().int().min(0).max(500).optional(),
  topK: z.number().int().min(1).max(12).optional(),
  similarityThreshold: z.number().min(0.05).max(0.95).optional(),
  autoEscalateThreshold: z.number().min(0.05).max(0.95).optional(),
  systemPrompt: z.string().min(20).max(4000).optional(),
});

const CreateFaqSchema = z.object({
  question: z.string().min(5).max(300),
  answer: z.string().min(5).max(2000),
  category: z.string().min(2).max(80).default('General'),
});

router.get('/settings', requireAuth, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const s = getOrgAISettings(db, req.user!.orgId);
  res.json({
    settings: {
      modelName: s.model_name,
      chunkSize: s.chunk_size,
      chunkOverlap: s.chunk_overlap,
      topK: s.top_k,
      similarityThreshold: s.similarity_threshold,
      autoEscalateThreshold: s.auto_escalate_threshold,
      systemPrompt: s.system_prompt,
    },
  });
});

router.patch(
  '/settings',
  requireAuth,
  requireRole(['ADMIN']),
  (req: AuthenticatedRequest, res) => {
    const parsed = UpdateSettingsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid settings' });
      return;
    }

    const db = getDb();
    const current = getOrgAISettings(db, req.user!.orgId);

    const next = {
      model_name: parsed.data.modelName ?? current.model_name,
      chunk_size: parsed.data.chunkSize ?? current.chunk_size,
      chunk_overlap: parsed.data.chunkOverlap ?? current.chunk_overlap,
      top_k: parsed.data.topK ?? current.top_k,
      similarity_threshold: parsed.data.similarityThreshold ?? current.similarity_threshold,
      auto_escalate_threshold:
        parsed.data.autoEscalateThreshold ?? current.auto_escalate_threshold,
      system_prompt: parsed.data.systemPrompt ?? current.system_prompt,
    };

    if (next.chunk_overlap >= next.chunk_size) {
      res.status(400).json({ error: 'Chunk overlap must be smaller than chunk size.' });
      return;
    }

    db.prepare(
      `UPDATE ai_settings
       SET model_name = ?, chunk_size = ?, chunk_overlap = ?, top_k = ?,
           similarity_threshold = ?, auto_escalate_threshold = ?, system_prompt = ?,
           updated_at = datetime('now')
       WHERE org_id = ?`
    ).run(
      next.model_name,
      next.chunk_size,
      next.chunk_overlap,
      next.top_k,
      next.similarity_threshold,
      next.auto_escalate_threshold,
      next.system_prompt,
      req.user!.orgId
    );

    res.json({
      settings: {
        modelName: next.model_name,
        chunkSize: next.chunk_size,
        chunkOverlap: next.chunk_overlap,
        topK: next.top_k,
        similarityThreshold: next.similarity_threshold,
        autoEscalateThreshold: next.auto_escalate_threshold,
        systemPrompt: next.system_prompt,
      },
    });
  }
);

router.get('/faqs', requireAuth, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const faqs = db
    .prepare(
      `SELECT id, question, answer, category, hit_count as hitCount, created_at as createdAt
       FROM faqs WHERE org_id = ? ORDER BY hit_count DESC`
    )
    .all(req.user!.orgId);
  res.json({ faqs });
});

router.post(
  '/faqs',
  requireAuth,
  requireRole(['ADMIN']),
  (req: AuthenticatedRequest, res) => {
    const parsed = CreateFaqSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid FAQ' });
      return;
    }

    const db = getDb();
    const id = generateId('faq');
    db.prepare(
      `INSERT INTO faqs (id, org_id, question, answer, category) VALUES (?, ?, ?, ?, ?)`
    ).run(
      id,
      req.user!.orgId,
      parsed.data.question.trim(),
      parsed.data.answer.trim(),
      parsed.data.category.trim()
    );
    const faq = db
      .prepare('SELECT id, question, answer, category, hit_count as hitCount FROM faqs WHERE id = ?')
      .get(id);
    res.status(201).json({ faq });
  }
);

router.delete(
  '/faqs/:id',
  requireAuth,
  requireRole(['ADMIN']),
  (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const resDel = db
      .prepare('DELETE FROM faqs WHERE id = ? AND org_id = ?')
      .run(req.params.id, req.user!.orgId);
    if (resDel.changes === 0) {
      res.status(404).json({ error: 'FAQ not found.' });
      return;
    }
    res.json({ success: true });
  }
);

router.get('/orders', requireAuth, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const orders = db
    .prepare(
      `SELECT id, order_number as orderNumber, customer_email as customerEmail,
              customer_name as customerName, product_name as productName,
              status, tracking_number as trackingNumber, carrier,
              eta_date as etaDate, total_amount as totalAmount, updated_at as updatedAt
       FROM orders WHERE org_id = ? ORDER BY order_number ASC`
    )
    .all(req.user!.orgId);
  res.json({ orders });
});

export default router;
