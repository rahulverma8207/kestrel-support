import Database from 'better-sqlite3';
import { z } from 'zod';
import { generateId } from '../db/seed.ts';
import { AuthUserPayload } from '../middleware/auth.ts';
import { lexicalOverlapScore, RetrievedChunk, searchKnowledgeBase } from '../rag/vectorStore.ts';

export const SearchKnowledgeSchema = z.object({
  query: z.string().min(2).max(500),
  topK: z.number().int().min(1).max(15).optional(),
  category: z.string().max(100).optional(),
});

export const GetOrderStatusSchema = z.object({
  orderNumber: z
    .string()
    .trim()
    .regex(/^ORD-\d{3,10}$/i, 'Order number must match format ORD-XXXX'),
});

export const CreateSupportTicketSchema = z.object({
  subject: z.string().min(3).max(200),
  description: z.string().min(5).max(3000),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']).default('MEDIUM'),
  escalationReason: z.string().min(3).max(500),
  conversationId: z.string().optional(),
});

export const GetCustomerDetailsSchema = z.object({
  emailOrId: z.string().min(2).max(200),
});

export const SearchFaqSchema = z.object({
  query: z.string().min(2).max(400),
});

export function logAgentExecution(
  db: Database.Database,
  entry: {
    orgId: string;
    conversationId?: string | null;
    agentName: string;
    stepAction: string;
    toolName?: string | null;
    inputSummary: string;
    outputSummary: string;
    latencyMs: number;
    status?: string;
  }
): void {
  db.prepare(
    `INSERT INTO agent_logs (
      id, org_id, conversation_id, agent_name, step_action, tool_name,
      input_summary, output_summary, latency_ms, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    generateId('log'),
    entry.orgId,
    entry.conversationId || null,
    entry.agentName,
    entry.stepAction,
    entry.toolName || null,
    entry.inputSummary.slice(0, 400),
    entry.outputSummary.slice(0, 400),
    Math.max(0, Math.round(entry.latencyMs)),
    entry.status || 'OK'
  );
}

export async function toolSearchKnowledgeBase(
  db: Database.Database,
  user: AuthUserPayload,
  rawArgs: unknown,
  settings: { top_k: number; similarity_threshold: number },
  conversationId?: string
): Promise<{ chunks: RetrievedChunk[]; error?: string }> {
  const start = Date.now();
  const parsed = SearchKnowledgeSchema.safeParse(rawArgs);
  if (!parsed.success) {
    return { chunks: [], error: parsed.error.issues[0]?.message || 'Invalid search parameters' };
  }

  const chunks = await searchKnowledgeBase(db, {
    orgId: user.orgId,
    query: parsed.data.query,
    topK: parsed.data.topK ?? settings.top_k,
    similarityThreshold: settings.similarity_threshold,
    category: parsed.data.category,
  });

  logAgentExecution(db, {
    orgId: user.orgId,
    conversationId,
    agentName: 'KnowledgeAgent',
    stepAction: 'vector_retrieval',
    toolName: 'search_knowledge_base',
    inputSummary: `query="${parsed.data.query}"`,
    outputSummary: `retrieved=${chunks.length} topScore=${chunks[0]?.combinedScore ?? 0}`,
    latencyMs: Date.now() - start,
  });

  return { chunks };
}

export function toolGetOrderStatus(
  db: Database.Database,
  user: AuthUserPayload,
  rawArgs: unknown,
  conversationId?: string
): { order: Record<string, any> | null; error?: string } {
  const start = Date.now();
  const parsed = GetOrderStatusSchema.safeParse(rawArgs);
  if (!parsed.success) {
    logAgentExecution(db, {
      orgId: user.orgId,
      conversationId,
      agentName: 'OrderSupportAgent',
      stepAction: 'order_lookup',
      toolName: 'get_order_status',
      inputSummary: JSON.stringify(rawArgs),
      outputSummary: 'validation_failed',
      latencyMs: Date.now() - start,
      status: 'WARN',
    });
    return { order: null, error: parsed.error.issues[0]?.message || 'Invalid order number' };
  }

  const orderNum = parsed.data.orderNumber.toUpperCase();
  const order = db
    .prepare(
      `SELECT id, order_number, customer_email, customer_name, product_name,
              status, tracking_number, carrier, eta_date, total_amount, updated_at
       FROM orders
       WHERE org_id = ? AND UPPER(order_number) = ?`
    )
    .get(user.orgId, orderNum) as Record<string, any> | undefined;

  logAgentExecution(db, {
    orgId: user.orgId,
    conversationId,
    agentName: 'OrderSupportAgent',
    stepAction: 'order_lookup',
    toolName: 'get_order_status',
    inputSummary: `orderNumber=${orderNum}`,
    outputSummary: order ? `status=${order.status} carrier=${order.carrier}` : 'not_found',
    latencyMs: Date.now() - start,
    status: order ? 'OK' : 'NOT_FOUND',
  });

  if (!order) {
    return { order: null, error: `No order found with number ${orderNum}.` };
  }
  return { order };
}

export function toolGetCustomerDetails(
  db: Database.Database,
  user: AuthUserPayload,
  rawArgs: unknown,
  conversationId?: string
): { customer: Record<string, any> | null; error?: string } {
  const start = Date.now();
  const parsed = GetCustomerDetailsSchema.safeParse(rawArgs);
  if (!parsed.success) {
    return { customer: null, error: 'Invalid customer lookup input' };
  }

  // Customers may only look up their own profile; Agents/Admins can inspect org users
  const target = parsed.data.emailOrId.trim();
  if (user.role === 'CUSTOMER' && target.toLowerCase() !== user.email.toLowerCase() && target !== user.id) {
    return { customer: null, error: 'Permission denied: cannot access another customer profile.' };
  }

  const row = db
    .prepare(
      `SELECT id, email, name, role, created_at
       FROM users
       WHERE org_id = ? AND (LOWER(email) = LOWER(?) OR id = ?)`
    )
    .get(user.orgId, target, target) as Record<string, any> | undefined;

  logAgentExecution(db, {
    orgId: user.orgId,
    conversationId,
    agentName: 'OrderSupportAgent',
    stepAction: 'customer_lookup',
    toolName: 'get_customer_details',
    inputSummary: `target=${target}`,
    outputSummary: row ? `found role=${row.role}` : 'not_found',
    latencyMs: Date.now() - start,
  });

  return { customer: row || null };
}

export function toolSearchFaq(
  db: Database.Database,
  user: AuthUserPayload,
  rawArgs: unknown,
  conversationId?: string
): { faqs: Array<{ id: string; question: string; answer: string; category: string; score: number }>; error?: string } {
  const start = Date.now();
  const parsed = SearchFaqSchema.safeParse(rawArgs);
  if (!parsed.success) {
    return { faqs: [], error: 'Invalid FAQ query' };
  }

  const allFaqs = db
    .prepare('SELECT id, question, answer, category FROM faqs WHERE org_id = ?')
    .all(user.orgId) as Array<{ id: string; question: string; answer: string; category: string }>;

  const scored = allFaqs
    .map((f) => ({
      ...f,
      score: Number(
        Math.max(
          lexicalOverlapScore(parsed.data.query, f.question),
          lexicalOverlapScore(parsed.data.query, `${f.question} ${f.answer}`) * 0.9
        ).toFixed(4)
      ),
    }))
    .filter((f) => f.score >= 0.25)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

  if (scored.length > 0) {
    db.prepare('UPDATE faqs SET hit_count = hit_count + 1 WHERE id = ?').run(scored[0].id);
  }

  logAgentExecution(db, {
    orgId: user.orgId,
    conversationId,
    agentName: 'FAQAgent',
    stepAction: 'faq_lookup',
    toolName: 'search_faq',
    inputSummary: `query="${parsed.data.query}"`,
    outputSummary: `matches=${scored.length}`,
    latencyMs: Date.now() - start,
  });

  return { faqs: scored };
}

export function toolCreateSupportTicket(
  db: Database.Database,
  user: AuthUserPayload,
  rawArgs: unknown
): { ticket: Record<string, any> | null; error?: string } {
  const start = Date.now();
  const parsed = CreateSupportTicketSchema.safeParse(rawArgs);
  if (!parsed.success) {
    return { ticket: null, error: parsed.error.issues[0]?.message || 'Invalid ticket payload' };
  }

  // Assign to the least-loaded AGENT (or ADMIN if no AGENT exists yet)
  const assignee = db
    .prepare(
      `SELECT u.id, u.name, u.email
       FROM users u
       WHERE u.org_id = ? AND u.role IN ('AGENT', 'ADMIN')
       ORDER BY CASE WHEN u.role = 'AGENT' THEN 0 ELSE 1 END, u.created_at ASC
       LIMIT 1`
    )
    .get(user.orgId) as { id: string; name: string; email: string } | undefined;

  const ticketId = generateId('tkt');
  db.prepare(
    `INSERT INTO support_tickets (
      id, org_id, conversation_id, customer_id, assigned_agent_id,
      subject, description, priority, status, escalation_reason
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'OPEN', ?)`
  ).run(
    ticketId,
    user.orgId,
    parsed.data.conversationId || null,
    user.id,
    assignee?.id || null,
    parsed.data.subject,
    parsed.data.description,
    parsed.data.priority,
    parsed.data.escalationReason
  );

  if (parsed.data.conversationId) {
    db.prepare(
      `UPDATE conversations
       SET status = 'ESCALATED', assigned_agent_id = ?, updated_at = datetime('now')
       WHERE id = ? AND org_id = ?`
    ).run(assignee?.id || null, parsed.data.conversationId, user.orgId);
  }

  const created = db
    .prepare(
      `SELECT t.*, u.name as assigned_agent_name
       FROM support_tickets t
       LEFT JOIN users u ON u.id = t.assigned_agent_id
       WHERE t.id = ?`
    )
    .get(ticketId) as Record<string, any>;

  logAgentExecution(db, {
    orgId: user.orgId,
    conversationId: parsed.data.conversationId,
    agentName: 'EscalationAgent',
    stepAction: 'create_ticket',
    toolName: 'create_support_ticket',
    inputSummary: `subject="${parsed.data.subject}" priority=${parsed.data.priority}`,
    outputSummary: `ticketId=${ticketId} assignedTo=${assignee?.name || 'unassigned'}`,
    latencyMs: Date.now() - start,
  });

  return { ticket: created };
}
