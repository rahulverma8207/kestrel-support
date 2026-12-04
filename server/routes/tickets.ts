import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db/database.ts';
import { generateId } from '../db/seed.ts';
import { AuthenticatedRequest, requireAuth, requireRole } from '../middleware/auth.ts';
import { toolCreateSupportTicket } from '../tools/supportTools.ts';

const router = Router();

const CreateTicketSchema = z.object({
  subject: z.string().min(3).max(200),
  description: z.string().min(5).max(3000),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']).default('MEDIUM'),
  escalationReason: z.string().min(3).max(500).default('Submitted manually by user'),
  conversationId: z.string().optional(),
});

const UpdateTicketSchema = z.object({
  status: z.enum(['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED']).optional(),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']).optional(),
  assignedAgentId: z.string().nullable().optional(),
});

const ReplySchema = z.object({
  body: z.string().min(1).max(4000),
});

router.get('/', requireAuth, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const user = req.user!;
  const status = typeof req.query.status === 'string' ? req.query.status : '';

  let sql = `
    SELECT t.*,
           c_user.name as customerName, c_user.email as customerEmail,
           a_user.name as assignedAgentName, a_user.email as assignedAgentEmail
    FROM support_tickets t
    JOIN users c_user ON c_user.id = t.customer_id
    LEFT JOIN users a_user ON a_user.id = t.assigned_agent_id
    WHERE t.org_id = ?
  `;
  const args: any[] = [user.orgId];

  if (user.role === 'CUSTOMER') {
    sql += ' AND t.customer_id = ?';
    args.push(user.id);
  }
  if (status && status !== 'ALL') {
    sql += ' AND t.status = ?';
    args.push(status);
  }
  sql += ' ORDER BY t.updated_at DESC';

  const tickets = db.prepare(sql).all(...args);
  res.json({ tickets });
});

router.get('/:id', requireAuth, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const user = req.user!;
  const ticket = db
    .prepare(
      `SELECT t.*,
              c_user.name as customerName, c_user.email as customerEmail,
              a_user.name as assignedAgentName, a_user.email as assignedAgentEmail
       FROM support_tickets t
       JOIN users c_user ON c_user.id = t.customer_id
       LEFT JOIN users a_user ON a_user.id = t.assigned_agent_id
       WHERE t.id = ? AND t.org_id = ?`
    )
    .get(req.params.id, user.orgId) as Record<string, any> | undefined;

  if (!ticket) {
    res.status(404).json({ error: 'Support ticket not found.' });
    return;
  }
  if (user.role === 'CUSTOMER' && ticket.customer_id !== user.id) {
    res.status(403).json({ error: 'Access denied to this support ticket.' });
    return;
  }

  const replies = db
    .prepare(
      `SELECT id, ticket_id as ticketId, user_id as userId, author_name as authorName,
              author_role as authorRole, body, created_at as createdAt
       FROM ticket_replies
       WHERE ticket_id = ?
       ORDER BY created_at ASC`
    )
    .all(ticket.id);

  let conversationMessages: any[] = [];
  if (ticket.conversation_id) {
    conversationMessages = db
      .prepare(
        `SELECT id, role, content, created_at as createdAt
         FROM messages
         WHERE conversation_id = ?
         ORDER BY created_at ASC`
      )
      .all(ticket.conversation_id);
  }

  res.json({ ticket, replies, conversationMessages });
});

router.post('/', requireAuth, (req: AuthenticatedRequest, res) => {
  const parsed = CreateTicketSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid ticket data' });
    return;
  }

  const db = getDb();
  const result = toolCreateSupportTicket(db, req.user!, parsed.data);
  if (result.error || !result.ticket) {
    res.status(400).json({ error: result.error || 'Failed to create ticket.' });
    return;
  }

  res.status(201).json({ ticket: result.ticket });
});

router.patch(
  '/:id',
  requireAuth,
  requireRole(['ADMIN', 'AGENT']),
  (req: AuthenticatedRequest, res) => {
    const parsed = UpdateTicketSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid ticket update' });
      return;
    }

    const db = getDb();
    const user = req.user!;
    const existing = db
      .prepare('SELECT id, conversation_id FROM support_tickets WHERE id = ? AND org_id = ?')
      .get(req.params.id, user.orgId) as
      | { id: string; conversation_id: string | null }
      | undefined;

    if (!existing) {
      res.status(404).json({ error: 'Support ticket not found.' });
      return;
    }

    const updates: string[] = ["updated_at = datetime('now')"];
    const args: any[] = [];

    if (parsed.data.status !== undefined) {
      updates.push('status = ?');
      args.push(parsed.data.status);
    }
    if (parsed.data.priority !== undefined) {
      updates.push('priority = ?');
      args.push(parsed.data.priority);
    }
    if (parsed.data.assignedAgentId !== undefined) {
      updates.push('assigned_agent_id = ?');
      args.push(parsed.data.assignedAgentId);
    }

    args.push(existing.id, user.orgId);
    db.prepare(
      `UPDATE support_tickets SET ${updates.join(', ')} WHERE id = ? AND org_id = ?`
    ).run(...args);

    // Sync linked conversation status when resolved/closed
    if (
      existing.conversation_id &&
      (parsed.data.status === 'RESOLVED' || parsed.data.status === 'CLOSED')
    ) {
      db.prepare(
        `UPDATE conversations SET status = 'RESOLVED', updated_at = datetime('now') WHERE id = ?`
      ).run(existing.conversation_id);
    }

    const updated = db
      .prepare(
        `SELECT t.*, c_user.name as customerName, a_user.name as assignedAgentName
         FROM support_tickets t
         JOIN users c_user ON c_user.id = t.customer_id
         LEFT JOIN users a_user ON a_user.id = t.assigned_agent_id
         WHERE t.id = ?`
      )
      .get(existing.id);

    res.json({ ticket: updated });
  }
);

router.post('/:id/replies', requireAuth, (req: AuthenticatedRequest, res) => {
  const parsed = ReplySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Reply body cannot be empty.' });
    return;
  }

  const db = getDb();
  const user = req.user!;
  const ticket = db
    .prepare('SELECT id, customer_id, conversation_id, status FROM support_tickets WHERE id = ? AND org_id = ?')
    .get(req.params.id, user.orgId) as
    | { id: string; customer_id: string; conversation_id: string | null; status: string }
    | undefined;

  if (!ticket) {
    res.status(404).json({ error: 'Support ticket not found.' });
    return;
  }
  if (user.role === 'CUSTOMER' && ticket.customer_id !== user.id) {
    res.status(403).json({ error: 'Access denied.' });
    return;
  }

  const replyId = generateId('rep');
  db.prepare(
    `INSERT INTO ticket_replies (id, ticket_id, user_id, author_name, author_role, body)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(replyId, ticket.id, user.id, user.name, user.role, parsed.data.body.trim());

  // Automatically move ticket to IN_PROGRESS and assign agent on first agent reply
  if (user.role === 'AGENT' || user.role === 'ADMIN') {
    if (ticket.status === 'OPEN') {
      db.prepare(
        `UPDATE support_tickets
         SET status = 'IN_PROGRESS', assigned_agent_id = COALESCE(assigned_agent_id, ?), updated_at = datetime('now')
         WHERE id = ?`
      ).run(user.id, ticket.id);
    } else {
      db.prepare("UPDATE support_tickets SET updated_at = datetime('now') WHERE id = ?").run(ticket.id);
    }

    // Mirror human agent reply into the linked conversation transcript
    if (ticket.conversation_id) {
      db.prepare(
        `INSERT INTO messages (id, conversation_id, role, content)
         VALUES (?, ?, 'agent', ?)`
      ).run(
        generateId('msg'),
        ticket.conversation_id,
        `**${user.name} (Support Agent):** ${parsed.data.body.trim()}`
      );
      db.prepare("UPDATE conversations SET updated_at = datetime('now') WHERE id = ?").run(
        ticket.conversation_id
      );
    }
  }

  const reply = db
    .prepare(
      `SELECT id, ticket_id as ticketId, user_id as userId, author_name as authorName,
              author_role as authorRole, body, created_at as createdAt
       FROM ticket_replies WHERE id = ?`
    )
    .get(replyId);

  res.status(201).json({ reply });
});

export default router;
