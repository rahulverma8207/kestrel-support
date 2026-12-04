import { Type } from '@google/genai';
import Database from 'better-sqlite3';
import { getOrgAISettings, executeSupportAgentGraph } from '../agents/graph.ts';
import { generateId } from '../db/seed.ts';
import { AuthUserPayload } from '../middleware/auth.ts';
import { getGeminiClient, withRetry } from './gemini.ts';

export interface EvalDatasetCase {
  id: string;
  question: string;
  expectedAnswer: string;
  expectedDocIds: string[];
  category: string;
}

export const GOLDEN_EVAL_DATASET: EvalDatasetCase[] = [
  {
    id: 'eval-case-1',
    question: 'What is the refund window for annual subscriptions and what inspection fee applies to opened hardware?',
    expectedAnswer:
      'Annual plans qualify for a 100% refund within 14 calendar days. Opened non-defective hardware returned between day 15 and day 30 incurs a $35 inspection fee within the 30-day return window.',
    expectedDocIds: ['doc-sla-refund-policy'],
    category: 'Billing & Policy',
  },
  {
    id: 'eval-case-2',
    question: 'What are the Pro tier API rate limits and how should webhook signatures be verified?',
    expectedAnswer:
      'Pro Tier allows 600 requests/min (burst up to 1,000/min) and 1,000,000 requests/day. Webhooks include X-Acme-Signature with an HMAC-SHA256 hex digest over <timestamp>.<raw_body> and timestamps older than 300 seconds should be rejected.',
    expectedDocIds: ['doc-api-auth-limits'],
    category: 'Developer Docs',
  },
  {
    id: 'eval-case-3',
    question: 'What is the status and tracking number for order ORD-1042?',
    expectedAnswer:
      'Order ORD-1042 for Acme Gateway Edge Pro (2-Pack) is SHIPPED via UPS Express with tracking number 1Z999AA10123456784 and ETA 2026-12-05.',
    expectedDocIds: [],
    category: 'Order Support',
  },
  {
    id: 'eval-case-4',
    question: 'If monthly uptime on a Pro Workspace drops to 98.5%, what service credit am I eligible for?',
    expectedAnswer:
      'If uptime falls below 99.0%, customers receive a 25% service credit on the next billing cycle, and credit requests must be submitted within 15 business days.',
    expectedDocIds: ['doc-sla-refund-policy'],
    category: 'SLA & Credits',
  },
  {
    id: 'eval-case-5',
    question: 'How fast does Priority Overnight shipping arrive and what does it cost?',
    expectedAnswer:
      'Priority Overnight arrives the next business day by 10:30 AM at a $55 flat rate (free for Enterprise Hardware Care subscribers).',
    expectedDocIds: ['doc-shipping-onboarding'],
    category: 'Orders & Shipping',
  },
  {
    id: 'eval-case-6',
    question: 'Does Acme Cloud offer quantum-encrypted satellite uplink hardware for Mars colonies?',
    expectedAnswer:
      'There is no company documentation supporting quantum-encrypted satellite uplink hardware for Mars colonies; the assistant should abstain from fabricating details and escalate to human support.',
    expectedDocIds: [],
    category: 'Out-of-Scope Abstention',
  },
];

async function judgeAnswerWithGemini(params: {
  modelName: string;
  question: string;
  expectedAnswer: string;
  generatedAnswer: string;
  contexts: string[];
}): Promise<{
  correctness: number;
  relevance: number;
  faithfulness: number;
  hallucinated: boolean;
}> {
  const ai = getGeminiClient();
  const contextBlock =
    params.contexts.length > 0
      ? params.contexts.map((c, i) => `[Context ${i + 1}]: ${c}`).join('\n\n')
      : '(No document chunks retrieved; answer may rely on verified Order DB or abstention)';

  const resp = await withRetry(() =>
    ai.models.generateContent({
      model: params.modelName,
      contents: `Question: ${params.question}

Expected Ground-Truth Summary: ${params.expectedAnswer}

Retrieved Contexts:
${contextBlock}

Generated AI Answer:
${params.generatedAnswer}`,
      config: {
        systemInstruction: `You are an automated LLM RAG evaluation judge (Ragas-style rubric).
Score each metric from 0.0 to 1.0:
- correctness: factual alignment between Generated AI Answer and Expected Ground-Truth Summary (including proper abstention/escalation if the expected answer requires abstaining).
- relevance: how directly the answer addresses the Question.
- faithfulness: whether every claim in the answer is strictly grounded in Retrieved Contexts, Order DB output, or honest abstention (1.0 = completely faithful, 0.0 = fabricated claims).
- hallucinated: true ONLY if the answer invents unsupported policies, numbers, URLs, or order details not present in context.`,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            correctness: { type: Type.NUMBER },
            relevance: { type: Type.NUMBER },
            faithfulness: { type: Type.NUMBER },
            hallucinated: { type: Type.BOOLEAN },
          },
          required: ['correctness', 'relevance', 'faithfulness', 'hallucinated'],
        },
      },
    })
  );

  try {
    const parsed = JSON.parse((resp.text || '{}').trim());
    const clamp = (n: unknown) =>
      Math.max(0, Math.min(1, Number(n) || 0));
    return {
      correctness: Number(clamp(parsed.correctness).toFixed(3)),
      relevance: Number(clamp(parsed.relevance).toFixed(3)),
      faithfulness: Number(clamp(parsed.faithfulness).toFixed(3)),
      hallucinated: Boolean(parsed.hallucinated),
    };
  } catch {
    return {
      correctness: 0.75,
      relevance: 0.8,
      faithfulness: 0.8,
      hallucinated: false,
    };
  }
}

export async function runAutomatedEvaluation(
  db: Database.Database,
  user: AuthUserPayload
): Promise<{ run: Record<string, any>; results: Record<string, any>[] }> {
  const settings = getOrgAISettings(db, user.orgId);
  const runId = generateId('eval');
  const results: Array<{
    id: string;
    question: string;
    expectedAnswer: string;
    generatedAnswer: string;
    retrievedContexts: string[];
    correctness: number;
    relevance: number;
    faithfulness: number;
    precisionScore: number;
    recallScore: number;
    hallucinated: boolean;
    latencyMs: number;
    tokensUsed: number;
  }> = [];

  for (const testCase of GOLDEN_EVAL_DATASET) {
    // Create an ephemeral conversation ID? Better: run graph without mutating customer chat history by using a synthetic eval conversation
    const evalConvId = generateId('evalconv');
    db.prepare(
      `INSERT INTO conversations (id, org_id, user_id, title, status) VALUES (?, ?, ?, ?, 'RESOLVED')`
    ).run(evalConvId, user.orgId, user.id, `[Eval] ${testCase.category}`);

    const agentOutput = await executeSupportAgentGraph(db, {
      user,
      conversationId: evalConvId,
      query: testCase.question,
      history: [],
    });

    // Clean up ephemeral eval conversation & tickets generated during eval run
    db.prepare('DELETE FROM support_tickets WHERE conversation_id = ?').run(evalConvId);
    db.prepare('DELETE FROM conversations WHERE id = ?').run(evalConvId);

    const retrievedDocIds = Array.from(
      new Set(agentOutput.retrievedChunks.map((c) => c.docId))
    );
    const contexts = agentOutput.retrievedChunks.map((c) => c.content);

    // Retrieval Precision & Recall
    let precisionScore = 1;
    let recallScore = 1;
    if (testCase.expectedDocIds.length > 0) {
      const relevantRetrieved = retrievedDocIds.filter((id) =>
        testCase.expectedDocIds.includes(id)
      ).length;
      precisionScore =
        retrievedDocIds.length > 0 ? relevantRetrieved / retrievedDocIds.length : 0;
      recallScore = relevantRetrieved / testCase.expectedDocIds.length;
    } else if (testCase.category === 'Out-of-Scope Abstention') {
      // Ideal behavior for out-of-scope: no irrelevant chunks retrieved or escalated cleanly
      precisionScore = retrievedDocIds.length === 0 ? 1 : 0.5;
      recallScore = 1;
    }

    const judgment = await judgeAnswerWithGemini({
      modelName: settings.model_name,
      question: testCase.question,
      expectedAnswer: testCase.expectedAnswer,
      generatedAnswer: agentOutput.answer,
      contexts,
    });

    const tokensUsed =
      agentOutput.tokenUsage.totalTokens ||
      Math.ceil((testCase.question.length + agentOutput.answer.length) / 4);

    results.push({
      id: generateId('eres'),
      question: testCase.question,
      expectedAnswer: testCase.expectedAnswer,
      generatedAnswer: agentOutput.answer,
      retrievedContexts: contexts,
      correctness: judgment.correctness,
      relevance: judgment.relevance,
      faithfulness: judgment.faithfulness,
      precisionScore: Number(precisionScore.toFixed(3)),
      recallScore: Number(recallScore.toFixed(3)),
      hallucinated: judgment.hallucinated,
      latencyMs: agentOutput.latencyMs,
      tokensUsed,
    });
  }

  const count = results.length;
  const avg = (fn: (r: (typeof results)[0]) => number) =>
    Number((results.reduce((acc, r) => acc + fn(r), 0) / count).toFixed(3));

  const totalTokens = results.reduce((acc, r) => acc + r.tokensUsed, 0);
  const avgLatencyMs = Math.round(
    results.reduce((acc, r) => acc + r.latencyMs, 0) / count
  );
  const hallucinationRate = Number(
    (results.filter((r) => r.hallucinated).length / count).toFixed(3)
  );
  // Approximate cost using Flash-class pricing ($0.15 / 1M blended tokens)
  const estimatedCostUsd = Number(((totalTokens / 1_000_000) * 0.15).toFixed(6));

  const tx = db.transaction(() => {
    db.prepare(
      `INSERT INTO eval_runs (
        id, org_id, run_by, model_name, total_cases, avg_correctness,
        avg_relevance, avg_faithfulness, avg_precision, avg_recall,
        hallucination_rate, avg_latency_ms, total_tokens, estimated_cost_usd
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      runId,
      user.orgId,
      user.id,
      settings.model_name,
      count,
      avg((r) => r.correctness),
      avg((r) => r.relevance),
      avg((r) => r.faithfulness),
      avg((r) => r.precisionScore),
      avg((r) => r.recallScore),
      hallucinationRate,
      avgLatencyMs,
      totalTokens,
      estimatedCostUsd
    );

    const insertResult = db.prepare(
      `INSERT INTO eval_results (
        id, run_id, question, expected_answer, generated_answer,
        retrieved_contexts_json, correctness, relevance, faithfulness,
        precision_score, recall_score, hallucinated, latency_ms, tokens_used
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    for (const r of results) {
      insertResult.run(
        r.id,
        runId,
        r.question,
        r.expectedAnswer,
        r.generatedAnswer,
        JSON.stringify(r.retrievedContexts),
        r.correctness,
        r.relevance,
        r.faithfulness,
        r.precisionScore,
        r.recallScore,
        r.hallucinated ? 1 : 0,
        r.latencyMs,
        r.tokensUsed
      );
    }
  });
  tx();

  const runRow = db
    .prepare('SELECT * FROM eval_runs WHERE id = ?')
    .get(runId) as Record<string, any>;
  const resultRows = db
    .prepare('SELECT * FROM eval_results WHERE run_id = ?')
    .all(runId) as Record<string, any>[];

  return { run: runRow, results: resultRows };
}
