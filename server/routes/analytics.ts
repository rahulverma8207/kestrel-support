import { Router } from 'express';
import { getDb } from '../db/database.ts';
import { AuthenticatedRequest, requireAuth, requireRole } from '../middleware/auth.ts';

const router = Router();

router.get('/overview', requireAuth, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const orgId = req.user!.orgId;
  const isCustomer = req.user!.role === 'CUSTOMER';

  const totalConversations = (
    isCustomer
      ? db
          .prepare('SELECT COUNT(*) as c FROM conversations WHERE org_id = ? AND user_id = ?')
          .get(orgId, req.user!.id)
      : db.prepare('SELECT COUNT(*) as c FROM conversations WHERE org_id = ?').get(orgId)
  ) as { c: number };

  const totalCustomers = (
    db
      .prepare("SELECT COUNT(*) as c FROM users WHERE org_id = ? AND role = 'CUSTOMER'")
      .get(orgId)
  ) as { c: number };

  const aiResolved = (
    db
      .prepare(
        `SELECT COUNT(*) as c FROM conversations
         WHERE org_id = ? AND status IN ('AI_ACTIVE', 'RESOLVED')`
      )
      .get(orgId)
  ) as { c: number };

  const escalated = (
    db
      .prepare("SELECT COUNT(*) as c FROM conversations WHERE org_id = ? AND status = 'ESCALATED'")
      .get(orgId)
  ) as { c: number };

  const openTickets = (
    isCustomer
      ? db
          .prepare(
            "SELECT COUNT(*) as c FROM support_tickets WHERE org_id = ? AND customer_id = ? AND status IN ('OPEN', 'IN_PROGRESS')"
          )
          .get(orgId, req.user!.id)
      : db
          .prepare(
            "SELECT COUNT(*) as c FROM support_tickets WHERE org_id = ? AND status IN ('OPEN', 'IN_PROGRESS')"
          )
          .get(orgId)
  ) as { c: number };

  const avgLatency = (
    db
      .prepare(
        `SELECT COALESCE(AVG(m.latency_ms), 0) as avgMs
         FROM messages m
         JOIN conversations c ON c.id = m.conversation_id
         WHERE c.org_id = ? AND m.role = 'assistant' AND m.latency_ms > 0`
      )
      .get(orgId)
  ) as { avgMs: number };

  const feedbackStats = db
    .prepare(
      `SELECT COUNT(*) as total,
              COALESCE(SUM(CASE WHEN rating = 1 THEN 1 ELSE 0 END), 0) as positive
       FROM feedback WHERE org_id = ?`
    )
    .get(orgId) as { total: number; positive: number };

  const csatPct =
    feedbackStats.total > 0
      ? Math.round((feedbackStats.positive / feedbackStats.total) * 100)
      : null;

  const docCount = (
    db
      .prepare("SELECT COUNT(*) as c FROM documents WHERE org_id = ? AND status = 'INDEXED'")
      .get(orgId)
  ) as { c: number };

  const chunkCount = (
    db
      .prepare('SELECT COUNT(*) as c FROM document_chunks WHERE org_id = ?')
      .get(orgId)
  ) as { c: number };

  const topFaqs = db
    .prepare(
      `SELECT id, question, category, hit_count as hitCount
       FROM faqs WHERE org_id = ? ORDER BY hit_count DESC LIMIT 5`
    )
    .all(orgId);

  res.json({
    totalConversations: totalConversations.c,
    totalCustomers: totalCustomers.c,
    aiResolvedConversations: aiResolved.c,
    escalatedConversations: escalated.c,
    openTickets: openTickets.c,
    avgResponseTimeMs: Math.round(avgLatency.avgMs),
    customerSatisfactionPct: csatPct,
    feedbackCount: feedbackStats.total,
    indexedDocuments: docCount.c,
    indexedChunks: chunkCount.c,
    topFaqs,
  });
});

router.get(
  '/conversations',
  requireAuth,
  requireRole(['ADMIN', 'AGENT']),
  (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const orgId = req.user!.orgId;

    const dailyTrends = db
      .prepare(
        `SELECT date(created_at) as date,
                COUNT(*) as total,
                SUM(CASE WHEN status IN ('AI_ACTIVE', 'RESOLVED') THEN 1 ELSE 0 END) as aiHandled,
                SUM(CASE WHEN status = 'ESCALATED' THEN 1 ELSE 0 END) as escalated
         FROM conversations
         WHERE org_id = ?
         GROUP BY date(created_at)
         ORDER BY date ASC
         LIMIT 30`
      )
      .all(orgId);

    const ticketBreakdown = db
      .prepare(
        `SELECT status, COUNT(*) as count
         FROM support_tickets
         WHERE org_id = ?
         GROUP BY status`
      )
      .all(orgId);

    res.json({ dailyTrends, ticketBreakdown });
  }
);

router.get(
  '/performance',
  requireAuth,
  requireRole(['ADMIN', 'AGENT']),
  (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const orgId = req.user!.orgId;

    const agentStats = db
      .prepare(
        `SELECT agent_name as agentName,
                COUNT(*) as invocations,
                ROUND(AVG(latency_ms), 1) as avgLatencyMs,
                SUM(CASE WHEN status = 'OK' THEN 1 ELSE 0 END) as successCount
         FROM agent_logs
         WHERE org_id = ?
         GROUP BY agent_name
         ORDER BY invocations DESC`
      )
      .all(orgId);

    const recentLogs = db
      .prepare(
        `SELECT id, conversation_id as conversationId, agent_name as agentName,
                step_action as stepAction, tool_name as toolName,
                input_summary as inputSummary, output_summary as outputSummary,
                latency_ms as latencyMs, status, created_at as createdAt
         FROM agent_logs
         WHERE org_id = ?
         ORDER BY created_at DESC
         LIMIT 50`
      )
      .all(orgId);

    res.json({ agentStats, recentLogs });
  }
);

export default router;
