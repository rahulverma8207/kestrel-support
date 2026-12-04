export type UserRole = 'ADMIN' | 'AGENT' | 'CUSTOMER';

export interface AuthUser {
  id: string;
  orgId: string;
  email: string;
  name: string;
  role: UserRole;
  orgName?: string;
  createdAt?: string;
}

export interface DocumentItem {
  id: string;
  orgId: string;
  filename: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  status: 'PROCESSING' | 'INDEXED' | 'FAILED';
  chunkCount: number;
  errorMessage?: string | null;
  category: string;
  uploadedByName?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DocumentChunk {
  id: string;
  chunkIndex: number;
  content: string;
  tokenEstimate: number;
  hasEmbedding: number;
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

export interface AgentTraceStep {
  agent: string;
  action: string;
  detail: string;
  latencyMs: number;
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  role: 'user' | 'assistant' | 'agent' | 'system';
  content: string;
  citations: CitationItem[];
  trace: AgentTraceStep[];
  tokenUsage?: { promptTokens?: number; responseTokens?: number; totalTokens?: number };
  latencyMs?: number;
  feedbackRating?: 1 | -1 | null;
  createdAt: string;
}

export interface ConversationSummary {
  id: string;
  orgId: string;
  userId: string;
  title: string;
  summary: string;
  status: 'AI_ACTIVE' | 'ESCALATED' | 'RESOLVED';
  assignedAgentId?: string | null;
  customerName?: string;
  customerEmail?: string;
  messageCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface SupportTicket {
  id: string;
  org_id: string;
  conversation_id?: string | null;
  customer_id: string;
  assigned_agent_id?: string | null;
  subject: string;
  description: string;
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  status: 'OPEN' | 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED';
  escalation_reason: string;
  customerName?: string;
  customerEmail?: string;
  assignedAgentName?: string | null;
  assignedAgentEmail?: string | null;
  created_at: string;
  updated_at: string;
}

export interface TicketReply {
  id: string;
  ticketId: string;
  userId: string;
  authorName: string;
  authorRole: UserRole;
  body: string;
  createdAt: string;
}

export interface AnalyticsOverview {
  totalConversations: number;
  totalCustomers: number;
  aiResolvedConversations: number;
  escalatedConversations: number;
  openTickets: number;
  avgResponseTimeMs: number;
  customerSatisfactionPct: number | null;
  feedbackCount: number;
  indexedDocuments: number;
  indexedChunks: number;
  topFaqs: Array<{ id: string; question: string; category: string; hitCount: number }>;
}

export interface AISettings {
  modelName: 'gemini-4-hydrogen' | 'gemini-3.1-flash-lite';
  chunkSize: number;
  chunkOverlap: number;
  topK: number;
  similarityThreshold: number;
  autoEscalateThreshold: number;
  systemPrompt: string;
}

export interface FAQItem {
  id: string;
  question: string;
  answer: string;
  category: string;
  hitCount: number;
}

export interface OrderItem {
  id: string;
  orderNumber: string;
  customerEmail: string;
  customerName: string;
  productName: string;
  status: 'PROCESSING' | 'SHIPPED' | 'DELIVERED' | 'DELAYED' | 'CANCELLED';
  trackingNumber: string | null;
  carrier: string | null;
  etaDate: string | null;
  totalAmount: number;
}

export interface EvalRun {
  id: string;
  model_name: string;
  total_cases: number;
  avg_correctness: number;
  avg_relevance: number;
  avg_faithfulness: number;
  avg_precision: number;
  avg_recall: number;
  hallucination_rate: number;
  avg_latency_ms: number;
  total_tokens: number;
  estimated_cost_usd: number;
  runByName?: string;
  created_at: string;
}

export interface EvalResultRow {
  id: string;
  run_id: string;
  question: string;
  expected_answer: string;
  generated_answer: string;
  retrieved_contexts_json: string;
  correctness: number;
  relevance: number;
  faithfulness: number;
  precision_score: number;
  recall_score: number;
  hallucinated: number;
  latency_ms: number;
  tokens_used: number;
}
