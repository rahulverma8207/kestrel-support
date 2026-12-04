import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  FileText,
  GitBranch,
  LifeBuoy,
  Loader2,
  Plus,
  RefreshCw,
  Send,
  ThumbsDown,
  ThumbsUp,
  Trash2,
} from 'lucide-react';
import { StatusText } from '../components/StatusText';
import { api, streamChatMessage } from '../services/api';
import {
  AgentTraceStep,
  ChatMessage,
  CitationItem,
  ConversationSummary,
} from '../types';

const STARTER_PROMPTS = [
  'What is our refund window for annual plans and opened hardware returns?',
  'Check the status and tracking info for order ORD-1042.',
  'My shipment ORD-1043 is delayed — what are my options?',
  'What are the Pro tier API rate limits and webhook verification rules?',
  'Does Acme Cloud support quantum satellite uplinks for Mars colonies?',
];

export function ChatPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialConvId = searchParams.get('conversation');

  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(initialConvId);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [liveTrace, setLiveTrace] = useState<AgentTraceStep[]>([]);
  const [error, setError] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [expandedCitations, setExpandedCitations] = useState<Record<string, boolean>>({});
  const [expandedTraces, setExpandedTraces] = useState<Record<string, boolean>>({});
  const [escalating, setEscalating] = useState(false);
  const [quickReplies, setQuickReplies] = useState<string[]>([
    'Check order status',
    'Request return',
    'Annual refund policy',
    'Speak to agent',
  ]);
  const [loadingSuggestions, setLoadingSuggestions] = useState(false);

  const bottomRef = useRef<HTMLDivElement>(null);
  const conversationsRef = useRef<ConversationSummary[]>([]);

  const computeContextualFallback = useCallback(
    (
      msgs: ChatMessage[],
      convStatus?: string,
      historyList: ConversationSummary[] = conversationsRef.current
    ): string[] => {
      const historyCorpus = historyList
        .slice(0, 5)
        .map((c) => `${c.title} ${c.summary} ${c.status}`)
        .join(' ')
        .toLowerCase();

      if (msgs.length === 0) {
        const defaults: string[] = [];
        if (historyList.some((c) => c.status === 'ESCALATED')) {
          defaults.push('Check ticket status');
        }
        defaults.push('Check order status', 'Request return');
        if (/api|rate limit|webhook|sso/.test(historyCorpus)) {
          defaults.push('Pro tier API rate limits');
        } else {
          defaults.push('Annual refund policy');
        }
        defaults.push('Speak to agent');
        return Array.from(new Set(defaults)).slice(0, 4);
      }

      const lastMsg = [...msgs].reverse().find((m) => m.role === 'assistant' || m.role === 'agent');
      const combined = `${lastMsg?.content || ''} ${msgs[msgs.length - 1]?.content || ''}`.toLowerCase();

      if (convStatus === 'ESCALATED' || combined.includes('ticket')) {
        return [
          'Check ticket status',
          'Add details for agent',
          'Check order status',
          'Ask a different question',
        ];
      }
      if (/ord-\d+|tracking|shipped|delayed|carrier/.test(combined)) {
        return [
          'Check another order status',
          'Request return',
          'What if shipment is delayed?',
          'Speak to agent',
        ];
      }
      if (/refund|return|sla|uptime|credit|warranty/.test(combined)) {
        return [
          'Request return',
          'How do I claim SLA credit?',
          'Check hardware warranty',
          'Speak to agent',
        ];
      }
      if (/api|rate limit|webhook|token|sso|2fa/.test(combined)) {
        return [
          'Verify webhook signatures',
          'Enterprise rate limits',
          'Check order status',
          'Speak to agent',
        ];
      }
      return [
        'Check order status',
        'Request return',
        'Summarize in 3 bullets',
        'Speak to agent',
      ];
    },
    []
  );

  const fetchContextualSuggestions = useCallback(
    async (
      convId: string | null,
      msgs: ChatMessage[],
      convStatus?: string,
      historyList: ConversationSummary[] = conversationsRef.current
    ) => {
      setQuickReplies(computeContextualFallback(msgs, convStatus, historyList));
      if (!convId && historyList.length === 0) return;
      setLoadingSuggestions(true);
      try {
        const res = await api.post('/chat/suggestions', {
          conversationId: convId || undefined,
        });
        if (Array.isArray(res.data?.suggestions) && res.data.suggestions.length > 0) {
          setQuickReplies(res.data.suggestions);
        }
      } catch {
        // Keep deterministic contextual fallback on transient failures
      } finally {
        setLoadingSuggestions(false);
      }
    },
    [computeContextualFallback]
  );

  const loadConversations = useCallback(async () => {
    const res = await api.get('/conversations');
    const list = (res.data.conversations || []) as ConversationSummary[];
    conversationsRef.current = list;
    setConversations(list);
    return list;
  }, []);

  const loadConversationMessages = useCallback(
    async (
      convId: string,
      shouldFetchSuggestions = false,
      historyList: ConversationSummary[] = conversationsRef.current
    ) => {
      const res = await api.get(`/conversations/${convId}`);
      const loadedMsgs = (res.data.messages || []) as ChatMessage[];
      const convStatus = res.data.conversation?.status as string | undefined;
      setMessages(loadedMsgs);
      if (shouldFetchSuggestions) {
        fetchContextualSuggestions(convId, loadedMsgs, convStatus, historyList);
      } else {
        setQuickReplies(computeContextualFallback(loadedMsgs, convStatus, historyList));
      }
    },
    [computeContextualFallback, fetchContextualSuggestions]
  );

  useEffect(() => {
    loadConversations().then((list) => {
      if (!activeConvId && list.length > 0) {
        fetchContextualSuggestions(null, [], undefined, list);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadConversations]);

  useEffect(() => {
    if (activeConvId) {
      loadConversationMessages(activeConvId, true).catch(() => {});
    } else {
      setMessages([]);
      fetchContextualSuggestions(null, [], undefined, conversationsRef.current);
    }
  }, [activeConvId, loadConversationMessages, fetchContextualSuggestions]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streaming, liveTrace]);

  const handleNewConversation = () => {
    setActiveConvId(null);
    setMessages([]);
    setLiveTrace([]);
    setError('');
    fetchContextualSuggestions(null, [], undefined, conversationsRef.current);
    setSearchParams({});
  };

  const handleDeleteConversation = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    await api.delete(`/conversations/${id}`);
    if (activeConvId === id) {
      handleNewConversation();
    }
    loadConversations();
  };

  const handleSend = async (promptText?: string) => {
    const text = (promptText ?? input).trim();
    if (!text || streaming) return;

    setError('');
    if (!promptText) setInput('');
    setStreaming(true);
    setLiveTrace([]);

    const tempUserId = `temp-user-${Date.now()}`;
    const tempAssistantId = `temp-ai-${Date.now()}`;

    setMessages((prev) => [
      ...prev,
      {
        id: tempUserId,
        conversationId: activeConvId || 'pending',
        role: 'user',
        content: text,
        citations: [],
        trace: [],
        createdAt: new Date().toISOString(),
      },
      {
        id: tempAssistantId,
        conversationId: activeConvId || 'pending',
        role: 'assistant',
        content: '',
        citations: [],
        trace: [],
        createdAt: new Date().toISOString(),
      },
    ]);

    let resolvedConvId = activeConvId;

    try {
      await streamChatMessage(
        { conversationId: activeConvId || undefined, message: text },
        {
          onMeta: (meta) => {
            resolvedConvId = meta.conversationId;
            setActiveConvId(meta.conversationId);
            setSearchParams({ conversation: meta.conversationId });
          },
          onTrace: (step) => {
            setLiveTrace((prev) => [...prev, step]);
          },
          onDelta: (delta) => {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === tempAssistantId ? { ...m, content: m.content + delta } : m
              )
            );
          },
          onDone: (done) => {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === tempAssistantId
                  ? {
                      ...m,
                      id: done.messageId,
                      conversationId: done.conversationId,
                      citations: done.citations || [],
                      trace: done.trace || [],
                      tokenUsage: done.tokenUsage,
                      latencyMs: done.latencyMs,
                    }
                  : m
              )
            );
            setLiveTrace([]);
            loadConversations();
          },
          onError: (errMsg) => {
            setError(errMsg);
          },
        }
      );

      if (resolvedConvId) {
        await loadConversationMessages(resolvedConvId, true);
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to generate AI response.');
      setMessages((prev) => prev.filter((m) => m.id !== tempAssistantId));
    } finally {
      setStreaming(false);
    }
  };

  const handleRegenerate = async () => {
    if (!activeConvId || streaming) return;
    setError('');
    setStreaming(true);
    try {
      await api.post('/chat/regenerate', { conversationId: activeConvId });
      await loadConversationMessages(activeConvId, true);
      await loadConversations();
    } catch (err: any) {
      setError(err?.response?.data?.error || 'Failed to regenerate response.');
    } finally {
      setStreaming(false);
    }
  };

  const handleFeedback = async (msg: ChatMessage, rating: 1 | -1) => {
    await api.post('/feedback', {
      messageId: msg.id,
      conversationId: msg.conversationId,
      rating,
    });
    setMessages((prev) =>
      prev.map((m) => (m.id === msg.id ? { ...m, feedbackRating: rating } : m))
    );
  };

  const handleManualEscalate = async () => {
    if (!activeConvId || escalating) return;
    setEscalating(true);
    try {
      const lastUser = [...messages].reverse().find((m) => m.role === 'user');
      await api.post('/tickets', {
        conversationId: activeConvId,
        subject: lastUser ? lastUser.content.slice(0, 100) : 'Customer Escalation Request',
        description: `User requested human specialist review during AI chat.\n\nLast message: ${lastUser?.content || 'N/A'}`,
        priority: 'HIGH',
        escalationReason: 'Manual customer escalation from AI chat interface',
      });
      await loadConversations();
      await loadConversationMessages(activeConvId, true);
    } catch (err: any) {
      setError(err?.response?.data?.error || 'Could not escalate conversation.');
    } finally {
      setEscalating(false);
    }
  };

  const handleCopy = async (id: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1600);
  };

  const activeConv = conversations.find((c) => c.id === activeConvId);

  return (
    <div className="h-[calc(100vh-8rem)] flex gap-4 min-h-[540px]">
      {/* Conversation Sidebar */}
      <aside className="hidden md:flex flex-col w-72 shrink-0 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="p-3 border-b border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={handleNewConversation}
            className="w-full py-2 px-3 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium inline-flex items-center justify-center gap-2 transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>New Conversation</span>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
          {conversations.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
              No conversations yet. Ask a question to begin.
            </div>
          ) : (
            conversations.map((conv) => (
              <div
                key={conv.id}
                role="button"
                tabIndex={0}
                onClick={() => {
                  setActiveConvId(conv.id);
                  setSearchParams({ conversation: conv.id });
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    setActiveConvId(conv.id);
                    setSearchParams({ conversation: conv.id });
                  }
                }}
                className={`p-3.5 cursor-pointer transition-colors group ${
                  activeConvId === conv.id
                    ? 'bg-slate-100 dark:bg-slate-800'
                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                    {conv.title}
                  </div>
                  <button
                    type="button"
                    onClick={(e) => handleDeleteConversation(conv.id, e)}
                    aria-label="Delete conversation"
                    className="opacity-0 group-hover:opacity-100 p-1 rounded text-slate-400 hover:text-red-600 transition-opacity"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                  <StatusText status={conv.status} />
                  <span className="font-mono tabular-nums">{conv.messageCount || 0} msgs</span>
                </div>
              </div>
            ))
          )}
        </div>
      </aside>

      {/* Chat Thread */}
      <div className="flex-1 flex flex-col rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden min-w-0">
        {/* Chat Header */}
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
              {activeConv ? activeConv.title : 'New Support Conversation'}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2 mt-0.5">
              <span>Grounded RAG · Multi-Agent Assistant</span>
              {activeConv && (
                <>
                  <span>·</span>
                  <StatusText status={activeConv.status} />
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleNewConversation}
              className="md:hidden px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium"
            >
              New Chat
            </button>
            {activeConvId && activeConv?.status !== 'ESCALATED' && (
              <button
                type="button"
                onClick={handleManualEscalate}
                disabled={escalating}
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <LifeBuoy className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                <span>{escalating ? 'Escalating...' : 'Escalate to Human'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Messages Scroll Area */}
        <div className="flex-1 overflow-y-auto p-5 space-y-6">
          {messages.length === 0 ? (
            <div className="max-w-2xl mx-auto py-8">
              <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                Ask about company policies, API docs, or live orders
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
                Every response is routed across specialized agents, verified against your uploaded documents, and cited inline.
              </p>
              <div className="mt-6 grid gap-2.5">
                {STARTER_PROMPTS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => handleSend(p)}
                    className="text-left p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-blue-500 hover:bg-slate-50 dark:hover:bg-slate-800/50 text-sm text-slate-800 dark:text-slate-200 transition-colors"
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg, idx) => {
              const isUser = msg.role === 'user';
              const isAgent = msg.role === 'agent';
              const isLastAssistant =
                !isUser && idx === messages.length - 1;
              const citOpen = expandedCitations[msg.id] ?? true;
              const traceOpen = expandedTraces[msg.id] ?? false;

              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                >
                  <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1.5 px-1">
                    {isUser ? 'You' : isAgent ? 'Human Support Agent' : 'Kestrel AI'}
                    {msg.latencyMs ? (
                      <span className="font-mono tabular-nums"> · {msg.latencyMs} ms</span>
                    ) : null}
                  </div>

                  <div
                    className={`max-w-3xl rounded-xl px-4 py-3 text-sm leading-relaxed ${
                      isUser
                        ? 'bg-blue-600 text-white'
                        : isAgent
                        ? 'bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 text-slate-900 dark:text-slate-100'
                        : 'bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100'
                    }`}
                  >
                    {isUser ? (
                      <div className="whitespace-pre-wrap">{msg.content}</div>
                    ) : msg.content ? (
                      <div className="prose prose-sm dark:prose-invert max-w-none prose-p:my-2 prose-ul:my-2 prose-code:font-mono prose-pre:bg-slate-900 prose-pre:text-slate-100">
                        <ReactMarkdown remarkPlugins={[remarkGfm]}>
                          {msg.content}
                        </ReactMarkdown>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Synthesizing grounded answer...</span>
                      </div>
                    )}
                  </div>

                  {/* Citations, Trace & Actions for AI messages */}
                  {msg.role === 'assistant' && msg.content && (
                    <div className="mt-2 max-w-3xl w-full space-y-2">
                      {/* Action Row */}
                      <div className="flex flex-wrap items-center gap-3 px-1 text-xs text-slate-500 dark:text-slate-400">
                        <button
                          type="button"
                          onClick={() => handleCopy(msg.id, msg.content)}
                          className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100"
                        >
                          {copiedId === msg.id ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-emerald-600" />
                              <span>Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              <span>Copy</span>
                            </>
                          )}
                        </button>

                        {isLastAssistant && !streaming && (
                          <button
                            type="button"
                            onClick={handleRegenerate}
                            className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                            <span>Regenerate</span>
                          </button>
                        )}

                        {!msg.id.startsWith('temp-') && (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleFeedback(msg, 1)}
                              aria-label="Helpful response"
                              className={`p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 ${
                                msg.feedbackRating === 1 ? 'text-emerald-600 dark:text-emerald-400' : ''
                              }`}
                            >
                              <ThumbsUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleFeedback(msg, -1)}
                              aria-label="Unhelpful response"
                              className={`p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 ${
                                msg.feedbackRating === -1 ? 'text-red-600 dark:text-red-400' : ''
                              }`}
                            >
                              <ThumbsDown className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}

                        {msg.citations?.length > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedCitations((prev) => ({ ...prev, [msg.id]: !citOpen }))
                            }
                            className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline"
                          >
                            <FileText className="w-3.5 h-3.5" />
                            <span>Sources ({msg.citations.length})</span>
                            {citOpen ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                          </button>
                        )}

                        {msg.trace?.length > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedTraces((prev) => ({ ...prev, [msg.id]: !traceOpen }))
                            }
                            className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100"
                          >
                            <GitBranch className="w-3.5 h-3.5" />
                            <span>Agent Trace ({msg.trace.length})</span>
                            {traceOpen ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                          </button>
                        )}
                      </div>

                      {/* Citations List */}
                      {msg.citations?.length > 0 && citOpen && (
                        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
                          {msg.citations.map((c: CitationItem) => (
                            <div key={`${c.docId}-${c.chunkIndex}`} className="p-3 text-xs">
                              <div className="flex items-center justify-between gap-2 font-medium text-slate-900 dark:text-slate-100">
                                <span>
                                  [{c.index}] {c.docName} · Chunk #{c.chunkIndex}
                                </span>
                                <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                                  {Math.round(c.similarity * 100)}% match
                                </span>
                              </div>
                              <p className="mt-1 text-slate-600 dark:text-slate-400 line-clamp-2">
                                {c.excerpt}
                              </p>
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Agent Execution Trace */}
                      {msg.trace?.length > 0 && traceOpen && (
                        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
                          {msg.trace.map((step, i) => (
                            <div key={i} className="px-3 py-2 flex items-center justify-between gap-4 text-xs">
                              <div className="min-w-0">
                                <span className="font-semibold text-slate-900 dark:text-slate-100">
                                  {step.agent}
                                </span>
                                <span className="text-slate-400 mx-1.5">·</span>
                                <span className="text-slate-700 dark:text-slate-300">{step.action}</span>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                                  {step.detail}
                                </div>
                              </div>
                              <span className="font-mono tabular-nums text-[11px] text-slate-500 shrink-0">
                                {step.latencyMs} ms
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}

          {/* Live streaming agent trace */}
          {streaming && liveTrace.length > 0 && (
            <div className="max-w-3xl rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3 space-y-1.5">
              <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                Multi-Agent Pipeline Trace
              </div>
              {liveTrace.map((t, i) => (
                <div key={i} className="text-xs text-slate-600 dark:text-slate-400 flex items-center justify-between gap-2">
                  <span className="truncate">
                    <strong className="text-slate-800 dark:text-slate-200">{t.agent}:</strong> {t.action}
                  </span>
                  <span className="font-mono tabular-nums text-[11px] shrink-0">{t.latencyMs} ms</span>
                </div>
              ))}
            </div>
          )}

          <div ref={bottomRef} />
        </div>

        {/* Error banner */}
        {error && (
          <div className="mx-5 mb-2 p-3 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300 flex items-center justify-between">
            <span>{error}</span>
            <button type="button" onClick={() => setError('')} className="underline ml-3">
              Dismiss
            </button>
          </div>
        )}

        {/* Contextual Quick Reply Suggestions Bar */}
        {quickReplies.length > 0 && (
          <div
            aria-label="Quick reply suggestions"
            className="px-4 py-2.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex items-center gap-2 overflow-x-auto"
          >
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0 pr-1">
              Quick reply{loadingSuggestions ? '…' : ':'}
            </span>
            {quickReplies.map((suggestion) => (
              <button
                key={suggestion}
                type="button"
                disabled={streaming}
                onClick={() => handleSend(suggestion)}
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-blue-500 hover:text-blue-600 dark:hover:border-blue-500 dark:hover:text-blue-400 disabled:opacity-50 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap shrink-0"
              >
                {suggestion}
              </button>
            ))}
          </div>
        )}

        {/* Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSend();
          }}
          className="p-4 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-end gap-3"
        >
          <textarea
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSend();
              }
            }}
            placeholder="Ask a question about policies, APIs, or order ORD-1042..."
            className="flex-1 resize-none px-4 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
          <button
            type="submit"
            disabled={streaming || !input.trim()}
            className="px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-medium inline-flex items-center gap-2 transition-colors shrink-0"
          >
            {streaming ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            <span>Send</span>
          </button>
        </form>
      </div>
    </div>
  );
}
