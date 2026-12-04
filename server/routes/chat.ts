import { ThinkingLevel, Type } from '@google/genai';
import { Router } from 'express';
import { z } from 'zod';
import { executeSupportAgentGraph, getOrgAISettings } from '../agents/graph.ts';
import { getDb } from '../db/database.ts';
import { generateId } from '../db/seed.ts';
import { AuthenticatedRequest, requireAuth } from '../middleware/auth.ts';
import { formatGeminiError, getGeminiClient, withRetry } from '../services/gemini.ts';

const router = Router();

const ChatRequestSchema = z.object({
  conversationId: z.string().optional(),
  message: z.string().min(1).max(4000),
  stream: z.boolean().optional().default(true),
});

const FeedbackSchema = z.object({
  messageId: z.string().min(1),
  conversationId: z.string().min(1),
  rating: z.union([z.literal(1), z.literal(-1)]),
  comment: z.string().max(1000).optional().default(''),
});

router.post('/', requireAuth, async (req: AuthenticatedRequest, res) => {
  const parsed = ChatRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid chat request' });
    return;
  }

  const db = getDb();
  const user = req.user!;
  let conversationId = parsed.data.conversationId;

  if (conversationId) {
    const conv = db
      .prepare('SELECT id, user_id, org_id FROM conversations WHERE id = ? AND org_id = ?')
      .get(conversationId, user.orgId) as
      | { id: string; user_id: string; org_id: string }
      | undefined;

    if (!conv) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    if (user.role === 'CUSTOMER' && conv.user_id !== user.id) {
      res.status(403).json({ error: 'Access denied to this conversation.' });
      return;
    }
  } else {
    conversationId = generateId('conv');
    const title = parsed.data.message.trim().slice(0, 72);
    db.prepare(
      `INSERT INTO conversations (id, org_id, user_id, title, status)
       VALUES (?, ?, ?, ?, 'AI_ACTIVE')`
    ).run(conversationId, user.orgId, user.id, title);
  }

  // Fetch conversation history BEFORE inserting current message
  const historyRows = db
    .prepare(
      `SELECT role, content FROM messages WHERE conversation_id = ? ORDER BY created_at ASC`
    )
    .all(conversationId) as Array<{ role: string; content: string }>;

  const userMsgId = generateId('msg');
  db.prepare(
    `INSERT INTO messages (id, conversation_id, role, content) VALUES (?, ?, 'user', ?)`
  ).run(userMsgId, conversationId, parsed.data.message.trim());

  if (parsed.data.stream) {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const sendEvent = (event: string, data: unknown) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    sendEvent('meta', { conversationId, userMessageId: userMsgId });

    try {
      const result = await executeSupportAgentGraph(db, {
        user,
        conversationId,
        query: parsed.data.message.trim(),
        history: historyRows,
        onTrace: (step) => sendEvent('trace', step),
        onChunk: (delta) => sendEvent('delta', { text: delta }),
      });

      const assistantMsgId = generateId('msg');
      db.prepare(
        `INSERT INTO messages (
          id, conversation_id, role, content, citations_json,
          agent_trace_json, token_usage_json, latency_ms
        ) VALUES (?, ?, 'assistant', ?, ?, ?, ?, ?)`
      ).run(
        assistantMsgId,
        conversationId,
        result.answer,
        JSON.stringify(result.citations),
        JSON.stringify(result.trace),
        JSON.stringify(result.tokenUsage),
        result.latencyMs
      );

      sendEvent('done', {
        conversationId,
        messageId: assistantMsgId,
        intent: result.intent,
        citations: result.citations,
        trace: result.trace,
        escalated: result.escalated,
        ticket: result.ticket,
        tokenUsage: result.tokenUsage,
        latencyMs: result.latencyMs,
      });
      res.end();
    } catch (err) {
      const formatted = formatGeminiError(err);
      sendEvent('error', { error: formatted.message, status: formatted.status });
      res.end();
    }
    return;
  }

  // Non-streaming JSON mode
  try {
    const result = await executeSupportAgentGraph(db, {
      user,
      conversationId,
      query: parsed.data.message.trim(),
      history: historyRows,
    });

    const assistantMsgId = generateId('msg');
    db.prepare(
      `INSERT INTO messages (
        id, conversation_id, role, content, citations_json,
        agent_trace_json, token_usage_json, latency_ms
      ) VALUES (?, ?, 'assistant', ?, ?, ?, ?, ?)`
    ).run(
      assistantMsgId,
      conversationId,
      result.answer,
      JSON.stringify(result.citations),
      JSON.stringify(result.trace),
      JSON.stringify(result.tokenUsage),
      result.latencyMs
    );

    res.json({
      conversationId,
      messageId: assistantMsgId,
      answer: result.answer,
      intent: result.intent,
      citations: result.citations,
      trace: result.trace,
      escalated: result.escalated,
      ticket: result.ticket,
      tokenUsage: result.tokenUsage,
      latencyMs: result.latencyMs,
    });
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

router.post('/regenerate', requireAuth, async (req: AuthenticatedRequest, res) => {
  const schema = z.object({ conversationId: z.string().min(1) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'conversationId is required.' });
    return;
  }

  const db = getDb();
  const user = req.user!;
  const conv = db
    .prepare('SELECT id, user_id FROM conversations WHERE id = ? AND org_id = ?')
    .get(parsed.data.conversationId, user.orgId) as
    | { id: string; user_id: string }
    | undefined;

  if (!conv) {
    res.status(404).json({ error: 'Conversation not found.' });
    return;
  }
  if (user.role === 'CUSTOMER' && conv.user_id !== user.id) {
    res.status(403).json({ error: 'Access denied.' });
    return;
  }

  const messages = db
    .prepare('SELECT id, role, content FROM messages WHERE conversation_id = ? ORDER BY created_at ASC')
    .all(conv.id) as Array<{ id: string; role: string; content: string }>;

  const lastUserIdx = [...messages].reverse().findIndex((m) => m.role === 'user');
  if (lastUserIdx === -1) {
    res.status(400).json({ error: 'No customer prompt found to regenerate.' });
    return;
  }

  const targetUserMsg = messages[messages.length - 1 - lastUserIdx];
  const historyBefore = messages.slice(0, messages.length - 1 - lastUserIdx);

  // Remove trailing assistant messages after the last user message
  db.prepare(
    `DELETE FROM messages WHERE conversation_id = ? AND rowid > (
      SELECT rowid FROM messages WHERE id = ?
    )`
  ).run(conv.id, targetUserMsg.id);

  try {
    const result = await executeSupportAgentGraph(db, {
      user,
      conversationId: conv.id,
      query: targetUserMsg.content,
      history: historyBefore,
    });

    const assistantMsgId = generateId('msg');
    db.prepare(
      `INSERT INTO messages (
        id, conversation_id, role, content, citations_json,
        agent_trace_json, token_usage_json, latency_ms
      ) VALUES (?, ?, 'assistant', ?, ?, ?, ?, ?)`
    ).run(
      assistantMsgId,
      conv.id,
      result.answer,
      JSON.stringify(result.citations),
      JSON.stringify(result.trace),
      JSON.stringify(result.tokenUsage),
      result.latencyMs
    );

    res.json({
      message: {
        id: assistantMsgId,
        conversationId: conv.id,
        role: 'assistant',
        content: result.answer,
        citations: result.citations,
        trace: result.trace,
        tokenUsage: result.tokenUsage,
        latencyMs: result.latencyMs,
      },
      escalated: result.escalated,
      ticket: result.ticket,
    });
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

router.post('/suggestions', requireAuth, async (req: AuthenticatedRequest, res) => {
  const schema = z.object({ conversationId: z.string().min(1).optional() });
  const parsed = schema.safeParse(req.body || {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid suggestions request.' });
    return;
  }

  const db = getDb();
  const user = req.user!;
  let convStatus = 'NEW';
  let recentMessages: Array<{ role: string; content: string }> = [];

  if (parsed.data.conversationId) {
    const conv = db
      .prepare('SELECT id, user_id, status FROM conversations WHERE id = ? AND org_id = ?')
      .get(parsed.data.conversationId, user.orgId) as
      | { id: string; user_id: string; status: string }
      | undefined;

    if (!conv) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    if (user.role === 'CUSTOMER' && conv.user_id !== user.id) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }

    convStatus = conv.status;
    recentMessages = db
      .prepare(
        `SELECT role, content FROM messages WHERE conversation_id = ?
         ORDER BY created_at DESC, rowid DESC LIMIT 4`
      )
      .all(conv.id) as Array<{ role: string; content: string }>;
  }

  // Load user's recent conversation & ticket history for cross-session context
  const userHistory = db
    .prepare(
      `SELECT title, summary, status FROM conversations
       WHERE org_id = ? AND user_id = ?
       ORDER BY updated_at DESC LIMIT 5`
    )
    .all(user.orgId, user.id) as Array<{ title: string; summary: string; status: string }>;

  const openTickets = db
    .prepare(
      `SELECT subject, status, priority FROM support_tickets
       WHERE org_id = ? AND customer_id = ? AND status IN ('OPEN', 'IN_PROGRESS')
       ORDER BY updated_at DESC LIMIT 3`
    )
    .all(user.orgId, user.id) as Array<{ subject: string; status: string; priority: string }>;

  const historyText = userHistory
    .map((h) => `- [${h.status}] ${h.title}${h.summary ? ` (${h.summary.slice(0, 100)})` : ''}`)
    .join('\n');

  const ticketText = openTickets
    .map((t) => `- [${t.status}/${t.priority}] ${t.subject}`)
    .join('\n');

  const transcript = [...recentMessages]
    .reverse()
    .map((m) => `${m.role.toUpperCase()}: ${m.content.slice(0, 500)}`)
    .join('\n\n');

  const combinedHistory = `${transcript} ${historyText} ${ticketText}`.toLowerCase();
  const fallbackSuggestions: string[] = [];
  if (convStatus === 'ESCALATED' || openTickets.length > 0) {
    fallbackSuggestions.push('Check ticket status');
  }
  if (/ord-\d+|order|ship|track|deliver|delay/.test(combinedHistory)) {
    fallbackSuggestions.push('Check order status', 'Request return');
  } else {
    fallbackSuggestions.push('Check order status');
  }
  if (/refund|return|warranty|sla|credit/.test(combinedHistory)) {
    fallbackSuggestions.push('Request return');
  }
  if (/api|webhook|rate limit|sso|2fa/.test(combinedHistory)) {
    fallbackSuggestions.push('API rate limits');
  }
  fallbackSuggestions.push('Speak to agent');
  const uniqueFallback = Array.from(new Set(fallbackSuggestions)).slice(0, 4);

  if (!process.env.GEMINI_API_KEY || process.env.GEMINI_API_KEY === 'MY_GEMINI_API_KEY') {
    res.json({ suggestions: uniqueFallback });
    return;
  }

  try {
    const ai = getGeminiClient();
    const settings = getOrgAISettings(db, user.orgId);

    const response = await withRetry(() =>
      ai.models.generateContent({
        model: settings.model_name,
        contents: `Active conversation status: ${convStatus}
User past conversations:
${historyText || '(none)'}

User active support tickets:
${ticketText || '(none)'}

Active conversation recent turns:
${transcript || '(new conversation)'}`,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          systemInstruction: `Generate 3 or 4 short, actionable Quick Reply suggestion buttons from the USER's perspective based on the active conversation and user history above.
Rules:
- Map common support intents cleanly (e.g., "Check order status", "Request return", "Speak to agent", "Check ticket status", "Request SLA credit", "API webhook help").
- If a specific order ID (e.g. ORD-1042) or policy topic appears in user history or recent turns, tailor 1-2 buttons to it while keeping clear intent labels.
- Keep every button under 40 characters.
- Return only a JSON array of 3-4 strings.`,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
        },
      })
    );

    const parsedList = JSON.parse((response.text || '[]').trim());
    const clean = Array.isArray(parsedList)
      ? parsedList
          .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
          .map((item) => item.trim().slice(0, 48))
          .slice(0, 4)
      : [];

    res.json({ suggestions: clean.length > 0 ? clean : uniqueFallback });
  } catch {
    res.json({ suggestions: uniqueFallback });
  }
});

router.get('/conversations', requireAuth, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const user = req.user!;
  const status = typeof req.query.status === 'string' ? req.query.status : '';
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';

  let sql = `
    SELECT c.id, c.org_id as orgId, c.user_id as userId, c.title, c.summary,
           c.status, c.assigned_agent_id as assignedAgentId,
           c.created_at as createdAt, c.updated_at as updatedAt,
           u.name as customerName, u.email as customerEmail,
           (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id) as messageCount
    FROM conversations c
    JOIN users u ON u.id = c.user_id
    WHERE c.org_id = ?
  `;
  const args: any[] = [user.orgId];

  if (user.role === 'CUSTOMER') {
    sql += ' AND c.user_id = ?';
    args.push(user.id);
  }
  if (status && status !== 'ALL') {
    sql += ' AND c.status = ?';
    args.push(status);
  }
  if (q) {
    sql += ' AND (LOWER(c.title) LIKE LOWER(?) OR LOWER(c.summary) LIKE LOWER(?))';
    args.push(`%${q}%`, `%${q}%`);
  }

  sql += ' ORDER BY c.updated_at DESC';
  const conversations = db.prepare(sql).all(...args);
  res.json({ conversations });
});

router.get('/conversations/:id', requireAuth, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const user = req.user!;
  const conv = db
    .prepare(
      `SELECT c.*, u.name as customerName, u.email as customerEmail
       FROM conversations c
       JOIN users u ON u.id = c.user_id
       WHERE c.id = ? AND c.org_id = ?`
    )
    .get(req.params.id, user.orgId) as Record<string, any> | undefined;

  if (!conv) {
    res.status(404).json({ error: 'Conversation not found.' });
    return;
  }
  if (user.role === 'CUSTOMER' && conv.user_id !== user.id) {
    res.status(403).json({ error: 'Access denied to this conversation.' });
    return;
  }

  const rawMessages = db
    .prepare(
      `SELECT m.*, f.rating as feedbackRating
       FROM messages m
       LEFT JOIN feedback f ON f.message_id = m.id AND f.user_id = ?
       WHERE m.conversation_id = ?
       ORDER BY m.created_at ASC, m.rowid ASC`
    )
    .all(user.id, conv.id) as any[];

  const messages = rawMessages.map((m) => ({
    id: m.id,
    conversationId: m.conversation_id,
    role: m.role,
    content: m.content,
    citations: JSON.parse(m.citations_json || '[]'),
    trace: JSON.parse(m.agent_trace_json || '[]'),
    tokenUsage: JSON.parse(m.token_usage_json || '{}'),
    latencyMs: m.latency_ms,
    feedbackRating: m.feedbackRating || null,
    createdAt: m.created_at,
  }));

  res.json({ conversation: conv, messages });
});

router.delete('/conversations/:id', requireAuth, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const user = req.user!;
  const conv = db
    .prepare('SELECT id, user_id FROM conversations WHERE id = ? AND org_id = ?')
    .get(req.params.id, user.orgId) as { id: string; user_id: string } | undefined;

  if (!conv) {
    res.status(404).json({ error: 'Conversation not found.' });
    return;
  }
  if (user.role === 'CUSTOMER' && conv.user_id !== user.id) {
    res.status(403).json({ error: 'Access denied.' });
    return;
  }

  db.prepare('DELETE FROM conversations WHERE id = ?').run(conv.id);
  res.json({ success: true });
});

router.post('/feedback', requireAuth, (req: AuthenticatedRequest, res) => {
  const parsed = FeedbackSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid feedback payload.' });
    return;
  }

  const db = getDb();
  const user = req.user!;
  const existing = db
    .prepare('SELECT id FROM feedback WHERE message_id = ? AND user_id = ?')
    .get(parsed.data.messageId, user.id) as { id: string } | undefined;

  if (existing) {
    db.prepare('UPDATE feedback SET rating = ?, comment = ? WHERE id = ?').run(
      parsed.data.rating,
      parsed.data.comment,
      existing.id
    );
  } else {
    db.prepare(
      `INSERT INTO feedback (id, org_id, message_id, conversation_id, user_id, rating, comment)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(
      generateId('fbk'),
      user.orgId,
      parsed.data.messageId,
      parsed.data.conversationId,
      user.id,
      parsed.data.rating,
      parsed.data.comment
    );
  }

  res.json({ success: true });
});

export default router;
