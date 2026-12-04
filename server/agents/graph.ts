import { GenerateContentResponse, Type } from '@google/genai';
import Database from 'better-sqlite3';
import { AuthUserPayload } from '../middleware/auth.ts';
import { RetrievedChunk } from '../rag/vectorStore.ts';
import { getGeminiClient, withRetry } from '../services/gemini.ts';
import {
  logAgentExecution,
  toolCreateSupportTicket,
  toolGetOrderStatus,
  toolSearchFaq,
  toolSearchKnowledgeBase,
} from '../tools/supportTools.ts';

export type AgentIntent =
  | 'KNOWLEDGE'
  | 'ORDER_SUPPORT'
  | 'FAQ'
  | 'ESCALATION'
  | 'GENERAL';

export interface AgentTraceStep {
  agent: string;
  action: string;
  detail: string;
  latencyMs: number;
}

export interface CitationItem {
  index: number;
  docId: string;
  docName: string;
  category: string;
  chunkIndex: number;
  similarity: number;
  excerpt: string;
}

export interface AgentGraphResult {
  answer: string;
  intent: AgentIntent;
  citations: CitationItem[];
  trace: AgentTraceStep[];
  escalated: boolean;
  ticket: Record<string, any> | null;
  tokenUsage: { promptTokens: number; responseTokens: number; totalTokens: number };
  latencyMs: number;
  retrievedChunks: RetrievedChunk[];
}

interface AISettingsRow {
  model_name: string;
  chunk_size: number;
  chunk_overlap: number;
  top_k: number;
  similarity_threshold: number;
  system_prompt: string;
  auto_escalate_threshold: number;
}

export function getOrgAISettings(db: Database.Database, orgId: string): AISettingsRow {
  const row = db
    .prepare('SELECT * FROM ai_settings WHERE org_id = ?')
    .get(orgId) as AISettingsRow | undefined;

  return (
    row || {
      model_name: 'gemini-4-hydrogen',
      chunk_size: 600,
      chunk_overlap: 100,
      top_k: 5,
      similarity_threshold: 0.32,
      system_prompt: 'You are Kestrel, a grounded enterprise support assistant.',
      auto_escalate_threshold: 0.28,
    }
  );
}

/**
 * 1. Router Agent: Classifies customer intent and extracts structured parameters
 * using Gemini structured JSON schema.
 */
async function runRouterAgent(
  query: string,
  historyText: string,
  modelName: string
): Promise<{
  intent: AgentIntent;
  orderNumber: string | null;
  searchQuery: string;
  requestsHuman: boolean;
  reason: string;
}> {
  const ai = getGeminiClient();

  const orderMatch = query.match(/\b(ORD-\d{3,10})\b/i);
  const explicitOrder = orderMatch ? orderMatch[1].toUpperCase() : null;

  const response = await withRetry(() =>
    ai.models.generateContent({
      model: modelName,
      contents: `Recent conversation:\n${historyText || '(new conversation)'}\n\nLatest customer message:\n"${query}"`,
      config: {
        systemInstruction: `You are the Router Agent for an enterprise customer support system.
Classify the customer's latest message into exactly one intent:
- ORDER_SUPPORT: asking about an order status, shipment, tracking number, delivery ETA, or citing an ORD-XXXX ID.
- ESCALATION: explicitly asking to speak to a human, support agent, manager, requesting an urgent refund exception, or expressing frustration over an unresolved issue.
- FAQ: short account/billing/SSO/2FA/webhook question likely answered by standard FAQs.
- KNOWLEDGE: asking about SLAs, refund policy, warranties, API rate limits, authentication, shipping tiers, onboarding, or company documentation.
- GENERAL: greetings, thanks, or conversational follow-ups.

Also rewrite searchQuery as a clean standalone search phrase incorporating context from recent turns if the user used pronouns like "it" or "that".`,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            intent: {
              type: Type.STRING,
              enum: ['KNOWLEDGE', 'ORDER_SUPPORT', 'FAQ', 'ESCALATION', 'GENERAL'],
            },
            orderNumber: { type: Type.STRING, nullable: true },
            searchQuery: { type: Type.STRING },
            requestsHuman: { type: Type.BOOLEAN },
            reason: { type: Type.STRING },
          },
          required: ['intent', 'searchQuery', 'requestsHuman', 'reason'],
        },
      },
    })
  );

  try {
    const parsed = JSON.parse((response.text || '{}').trim());
    return {
      intent: (parsed.intent as AgentIntent) || (explicitOrder ? 'ORDER_SUPPORT' : 'KNOWLEDGE'),
      orderNumber: parsed.orderNumber || explicitOrder,
      searchQuery: parsed.searchQuery || query,
      requestsHuman: Boolean(parsed.requestsHuman),
      reason: parsed.reason || 'Classified query intent',
    };
  } catch {
    return {
      intent: explicitOrder ? 'ORDER_SUPPORT' : 'KNOWLEDGE',
      orderNumber: explicitOrder,
      searchQuery: query,
      requestsHuman: /\b(human|agent|representative|person|escalate|ticket)\b/i.test(query),
      reason: 'Fallback deterministic routing',
    };
  }
}

/**
 * Executes the full LangGraph-style multi-agent state pipeline and optionally
 * streams chunks from the Response Agent back to an SSE callback.
 */
export async function executeSupportAgentGraph(
  db: Database.Database,
  params: {
    user: AuthUserPayload;
    conversationId: string;
    query: string;
    history: Array<{ role: string; content: string }>;
    onChunk?: (textDelta: string) => void;
    onTrace?: (step: AgentTraceStep) => void;
  }
): Promise<AgentGraphResult> {
  const pipelineStart = Date.now();
  const settings = getOrgAISettings(db, params.user.orgId);
  const trace: AgentTraceStep[] = [];
  const emitTrace = (step: AgentTraceStep) => {
    trace.push(step);
    params.onTrace?.(step);
  };

  const recentHistory = params.history.slice(-8);
  const historyText = recentHistory
    .map((m) => `${m.role.toUpperCase()}: ${m.content}`)
    .join('\n');

  // Step 1: Router Agent
  const routerStart = Date.now();
  const route = await runRouterAgent(params.query, historyText, settings.model_name);
  const routerLatency = Date.now() - routerStart;
  logAgentExecution(db, {
    orgId: params.user.orgId,
    conversationId: params.conversationId,
    agentName: 'RouterAgent',
    stepAction: 'classify_intent',
    inputSummary: params.query,
    outputSummary: `intent=${route.intent} searchQuery="${route.searchQuery}"`,
    latencyMs: routerLatency,
  });
  emitTrace({
    agent: 'Router Agent',
    action: `Routed to ${route.intent}`,
    detail: route.reason,
    latencyMs: routerLatency,
  });

  let retrievedChunks: RetrievedChunk[] = [];
  let faqMatches: Array<{ id: string; question: string; answer: string; category: string; score: number }> = [];
  let orderResult: Record<string, any> | null = null;
  let orderError: string | undefined;
  let needsEscalation = route.requestsHuman || route.intent === 'ESCALATION';
  let escalationReason = route.requestsHuman
    ? 'Customer requested human support agent.'
    : '';
  let ticket: Record<string, any> | null = null;

  // Step 2: Conditional Branch Execution
  if (route.intent === 'ORDER_SUPPORT') {
    const orderStart = Date.now();
    if (route.orderNumber) {
      const res = toolGetOrderStatus(
        db,
        params.user,
        { orderNumber: route.orderNumber },
        params.conversationId
      );
      orderResult = res.order;
      orderError = res.error;

      if (orderResult && orderResult.status === 'DELAYED') {
        // Also fetch shipping delay policy from Knowledge Base so agent gives grounded next steps
        const kb = await toolSearchKnowledgeBase(
          db,
          params.user,
          { query: 'delayed shipment replacement refund policy' },
          settings,
          params.conversationId
        );
        retrievedChunks = kb.chunks;
      }
      emitTrace({
        agent: 'Order Support Agent',
        action: orderResult ? `Found ${orderResult.order_number}` : 'Order lookup returned no match',
        detail: orderResult
          ? `Status: ${orderResult.status} · Carrier: ${orderResult.carrier}`
          : orderError || 'Order ID not found',
        latencyMs: Date.now() - orderStart,
      });
    } else {
      emitTrace({
        agent: 'Order Support Agent',
        action: 'Awaiting order ID',
        detail: 'No ORD-XXXX identifier supplied in message.',
        latencyMs: Date.now() - orderStart,
      });
    }
  }

  if (route.intent === 'FAQ' || route.intent === 'KNOWLEDGE') {
    const faqStart = Date.now();
    const faqRes = toolSearchFaq(
      db,
      params.user,
      { query: route.searchQuery },
      params.conversationId
    );
    faqMatches = faqRes.faqs;
    if (faqMatches.length > 0) {
      emitTrace({
        agent: 'FAQ Agent',
        action: `Matched ${faqMatches.length} FAQ item(s)`,
        detail: `Top match: "${faqMatches[0].question}" (${Math.round(faqMatches[0].score * 100)}%)`,
        latencyMs: Date.now() - faqStart,
      });
    }
  }

  if (
    route.intent === 'KNOWLEDGE' ||
    (route.intent === 'FAQ' && faqMatches.length === 0) ||
    (route.intent === 'ESCALATION' && !route.requestsHuman)
  ) {
    const kbStart = Date.now();
    const kb = await toolSearchKnowledgeBase(
      db,
      params.user,
      { query: route.searchQuery },
      settings,
      params.conversationId
    );
    retrievedChunks = kb.chunks;
    emitTrace({
      agent: 'Knowledge Agent',
      action: `Retrieved ${retrievedChunks.length} document chunk(s)`,
      detail:
        retrievedChunks.length > 0
          ? `Top source: ${retrievedChunks[0].docName} (${Math.round(retrievedChunks[0].combinedScore * 100)}%)`
          : 'No knowledge base chunks exceeded similarity threshold.',
      latencyMs: Date.now() - kbStart,
    });

    // Detect questions the knowledge base cannot answer reliably
    const topScore = retrievedChunks[0]?.combinedScore ?? 0;
    if (
      (retrievedChunks.length === 0 || topScore < settings.auto_escalate_threshold) &&
      faqMatches.length === 0
    ) {
      needsEscalation = true;
      escalationReason =
        'No verified company documentation matched this inquiry above the confidence threshold.';
    }
  }

  // Step 3: Escalation Agent (when unresolved or requested)
  if (needsEscalation) {
    const escStart = Date.now();
    // Avoid creating duplicate open tickets for the same conversation
    const existingTicket = db
      .prepare(
        `SELECT t.*, u.name as assigned_agent_name
         FROM support_tickets t
         LEFT JOIN users u ON u.id = t.assigned_agent_id
         WHERE t.conversation_id = ? AND t.status IN ('OPEN', 'IN_PROGRESS')
         LIMIT 1`
      )
      .get(params.conversationId) as Record<string, any> | undefined;

    if (existingTicket) {
      ticket = existingTicket;
    } else {
      const created = toolCreateSupportTicket(db, params.user, {
        subject: params.query.slice(0, 110),
        description: `Customer inquiry escalated automatically.\n\nLatest Question: ${params.query}\n\nRecent Context:\n${historyText || 'None'}`,
        priority: route.requestsHuman ? 'HIGH' : 'MEDIUM',
        escalationReason: escalationReason || 'Complex issue requiring human review.',
        conversationId: params.conversationId,
      });
      ticket = created.ticket;
    }

    emitTrace({
      agent: 'Escalation Agent',
      action: ticket ? `Ticket ${ticket.id.slice(0, 10)} active` : 'Escalation flagged',
      detail: escalationReason || 'Handed off to human support desk.',
      latencyMs: Date.now() - escStart,
    });
  }

  // Build numbered citations
  const citations: CitationItem[] = retrievedChunks.map((c, idx) => ({
    index: idx + 1,
    docId: c.docId,
    docName: c.docName,
    category: c.category,
    chunkIndex: c.chunkIndex,
    similarity: c.combinedScore,
    excerpt: c.content.slice(0, 280),
  }));

  // Step 4: Response Agent (Streaming Synthesis)
  const respStart = Date.now();
  const ai = getGeminiClient();

  const contextSections: string[] = [];
  if (citations.length > 0) {
    const formattedChunks = retrievedChunks
      .map(
        (c, i) =>
          `[${i + 1}] Source: ${c.docName} (Category: ${c.category}, Chunk #${c.chunkIndex}, Relevance: ${Math.round(c.combinedScore * 100)}%)\n${c.content}`
      )
      .join('\n\n---\n\n');
    contextSections.push(`RETRIEVED KNOWLEDGE BASE EXCERPTS:\n${formattedChunks}`);
  }

  if (faqMatches.length > 0) {
    const formattedFaqs = faqMatches
      .map((f, i) => `[FAQ-${i + 1}] Q: ${f.question}\nA: ${f.answer}`)
      .join('\n\n');
    contextSections.push(`MATCHED FAQ ENTRIES:\n${formattedFaqs}`);
  }

  if (orderResult) {
    contextSections.push(
      `VERIFIED ORDER DATABASE RECORD:\n${JSON.stringify(orderResult, null, 2)}`
    );
  } else if (orderError) {
    contextSections.push(`ORDER LOOKUP RESULT:\n${orderError}`);
  }

  if (ticket) {
    contextSections.push(
      `HUMAN SUPPORT TICKET CREATED:\nTicket ID: ${ticket.id}\nStatus: ${ticket.status}\nPriority: ${ticket.priority}\nAssigned Agent: ${ticket.assigned_agent_name || 'Support Queue'}\nReason: ${ticket.escalation_reason}`
    );
  }

  const promptPayload = `${
    historyText ? `CONVERSATION HISTORY:\n${historyText}\n\n` : ''
  }${
    contextSections.length > 0
      ? `${contextSections.join('\n\n')}\n\n`
      : 'NO KNOWLEDGE BASE DOCUMENTS OR ORDER RECORDS MATCHED.\n\n'
  }CUSTOMER QUESTION:\n${params.query}

INSTRUCTIONS:
- Answer clearly using clean Markdown formatting.
- Cite knowledge base sources inline as [1], [2], etc. whenever using facts from RETRIEVED KNOWLEDGE BASE EXCERPTS.
- Never fabricate facts, pricing, API endpoints, or order numbers not present above.
- If NO KNOWLEDGE BASE DOCUMENTS MATCHED and this is not a simple greeting or valid order lookup, explicitly state that you could not find verified company documentation for the request and confirm that a human support ticket has been created (reference the Ticket ID if provided above).`;

  let fullAnswer = '';
  let promptTokens = 0;
  let responseTokens = 0;
  let totalTokens = 0;

  if (params.onChunk) {
    const stream = await withRetry(() =>
      ai.models.generateContentStream({
        model: settings.model_name,
        contents: promptPayload,
        config: {
          systemInstruction: settings.system_prompt,
        },
      })
    );

    for await (const rawChunk of stream) {
      const c = rawChunk as GenerateContentResponse;
      if (c.text) {
        fullAnswer += c.text;
        params.onChunk(c.text);
      }
      if (c.usageMetadata) {
        promptTokens = c.usageMetadata.promptTokenCount || promptTokens;
        responseTokens = c.usageMetadata.candidatesTokenCount || responseTokens;
        totalTokens = c.usageMetadata.totalTokenCount || totalTokens;
      }
    }
  } else {
    const resp = await withRetry(() =>
      ai.models.generateContent({
        model: settings.model_name,
        contents: promptPayload,
        config: {
          systemInstruction: settings.system_prompt,
        },
      })
    );
    fullAnswer = resp.text || '';
    promptTokens = resp.usageMetadata?.promptTokenCount || 0;
    responseTokens = resp.usageMetadata?.candidatesTokenCount || 0;
    totalTokens = resp.usageMetadata?.totalTokenCount || promptTokens + responseTokens;
  }

  const respLatency = Date.now() - respStart;
  logAgentExecution(db, {
    orgId: params.user.orgId,
    conversationId: params.conversationId,
    agentName: 'ResponseAgent',
    stepAction: 'synthesize_response',
    inputSummary: `citations=${citations.length} escalated=${needsEscalation}`,
    outputSummary: `chars=${fullAnswer.length} tokens=${totalTokens}`,
    latencyMs: respLatency,
  });
  emitTrace({
    agent: 'Response Agent',
    action: 'Synthesized grounded reply',
    detail: `${citations.length} citation(s) · ${totalTokens || Math.ceil(fullAnswer.length / 4)} tokens`,
    latencyMs: respLatency,
  });

  // Update short conversation summary asynchronously / inline quickly
  const summarySnippet = `${params.query.slice(0, 80)} -> ${fullAnswer.slice(0, 120).replace(/\n+/g, ' ')}`;
  db.prepare(
    `UPDATE conversations SET summary = ?, updated_at = datetime('now') WHERE id = ?`
  ).run(summarySnippet, params.conversationId);

  return {
    answer: fullAnswer,
    intent: route.intent,
    citations,
    trace,
    escalated: needsEscalation,
    ticket,
    tokenUsage: { promptTokens, responseTokens, totalTokens },
    latencyMs: Date.now() - pipelineStart,
    retrievedChunks,
  };
}
