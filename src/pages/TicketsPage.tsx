import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Send, X } from 'lucide-react';
import { StatusText } from '../components/StatusText';
import { useAuth } from '../context/AuthContext';
import { api } from '../services/api';
import { SupportTicket, TicketReply } from '../types';

const STATUS_TABS = ['ALL', 'OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'];

export function TicketsPage() {
  const { user } = useAuth();
  const isStaff = user?.role === 'ADMIN' || user?.role === 'AGENT';

  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [filter, setFilter] = useState('ALL');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<{
    ticket: SupportTicket;
    replies: TicketReply[];
    conversationMessages: Array<{ id: string; role: string; content: string; createdAt: string }>;
  } | null>(null);
  const [replyBody, setReplyBody] = useState('');
  const [sendingReply, setSendingReply] = useState(false);

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT'>('MEDIUM');

  const fetchTickets = useCallback(async () => {
    const res = await api.get('/tickets', {
      params: { status: filter !== 'ALL' ? filter : undefined },
    });
    const list = (res.data.tickets || []) as SupportTicket[];
    setTickets(list);
    if (!selectedId && list.length > 0) {
      setSelectedId(list[0].id);
    }
  }, [filter, selectedId]);

  const fetchDetail = useCallback(async (id: string) => {
    const res = await api.get(`/tickets/${id}`);
    setDetail(res.data);
  }, []);

  useEffect(() => {
    fetchTickets();
  }, [fetchTickets]);

  useEffect(() => {
    if (selectedId) {
      fetchDetail(selectedId).catch(() => setDetail(null));
    } else {
      setDetail(null);
    }
  }, [selectedId, fetchDetail]);

  const handleStatusChange = async (newStatus: SupportTicket['status']) => {
    if (!detail) return;
    await api.patch(`/tickets/${detail.ticket.id}`, { status: newStatus });
    await fetchDetail(detail.ticket.id);
    await fetchTickets();
  };

  const handleTakeOver = async () => {
    if (!detail || !user) return;
    await api.patch(`/tickets/${detail.ticket.id}`, {
      assignedAgentId: user.id,
      status: 'IN_PROGRESS',
    });
    await fetchDetail(detail.ticket.id);
    await fetchTickets();
  };

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || !replyBody.trim()) return;
    setSendingReply(true);
    try {
      await api.post(`/tickets/${detail.ticket.id}/replies`, { body: replyBody.trim() });
      setReplyBody('');
      await fetchDetail(detail.ticket.id);
      await fetchTickets();
    } finally {
      setSendingReply(false);
    }
  };

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await api.post('/tickets', {
      subject,
      description,
      priority,
      escalationReason: 'Submitted directly from Support Tickets portal',
    });
    setShowCreateModal(false);
    setSubject('');
    setDescription('');
    setSelectedId(res.data.ticket.id);
    await fetchTickets();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold">Support Tickets</h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Human handoff queue for escalated AI inquiries and direct customer support requests.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowCreateModal(true)}
          className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium inline-flex items-center gap-2 whitespace-nowrap self-start"
        >
          <Plus className="w-4 h-4" />
          <span>New Support Ticket</span>
        </button>
      </div>

      {/* Status Filter Bar */}
      <div className="flex flex-wrap gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-slate-800/70 w-fit">
        {STATUS_TABS.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => setFilter(s)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              filter === s
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            {s === 'ALL' ? 'All' : s.replace('_', ' ')}
          </button>
        ))}
      </div>

      {/* Master-Detail Workspace */}
      <div className="grid lg:grid-cols-12 gap-6 min-h-[500px]">
        <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden divide-y divide-slate-100 dark:divide-slate-800">
          {tickets.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              No support tickets found in this queue.
            </div>
          ) : (
            tickets.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSelectedId(t.id)}
                className={`w-full text-left p-4 transition-colors ${
                  selectedId === t.id
                    ? 'bg-slate-100 dark:bg-slate-800'
                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="text-sm font-medium text-slate-900 dark:text-slate-100 line-clamp-1">
                    {t.subject}
                  </div>
                  <StatusText status={t.status} />
                </div>
                <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2">
                  <span>{t.priority}</span>
                  <span>·</span>
                  <span>{t.customerName}</span>
                  <span>·</span>
                  <span>{t.assignedAgentName || 'Unassigned'}</span>
                </div>
              </button>
            ))
          )}
        </div>

        <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col overflow-hidden">
          {!detail ? (
            <div className="flex-1 flex items-center justify-center p-8 text-sm text-slate-500">
              Select a ticket to inspect conversation context and replies.
            </div>
          ) : (
            <>
              <div className="p-5 border-b border-slate-200 dark:border-slate-800 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <h3 className="font-display text-base font-semibold">
                      {detail.ticket.subject}
                    </h3>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      Customer: {detail.ticket.customerName} ({detail.ticket.customerEmail}) · Assigned:{' '}
                      {detail.ticket.assignedAgentName || 'Unassigned'}
                    </div>
                  </div>
                  <StatusText status={detail.ticket.status} />
                </div>

                <div className="text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-950 p-3 rounded-lg border border-slate-200 dark:border-slate-800">
                  <div>
                    <strong>Escalation Reason:</strong> {detail.ticket.escalation_reason}
                  </div>
                  <div className="mt-1 whitespace-pre-wrap">{detail.ticket.description}</div>
                </div>

                {isStaff && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={handleTakeOver}
                      className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium"
                    >
                      Take Over Ticket
                    </button>
                    <select
                      value={detail.ticket.status}
                      onChange={(e) =>
                        handleStatusChange(e.target.value as SupportTicket['status'])
                      }
                      aria-label="Update ticket status"
                      className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                    >
                      <option value="OPEN">Open</option>
                      <option value="IN_PROGRESS">In Progress</option>
                      <option value="RESOLVED">Resolved</option>
                      <option value="CLOSED">Closed</option>
                    </select>
                  </div>
                )}
              </div>

              <div className="flex-1 overflow-y-auto p-5 space-y-4 max-h-[380px]">
                {detail.conversationMessages.length > 0 && (
                  <div className="space-y-2 pb-3 border-b border-slate-200 dark:border-slate-800">
                    <div className="text-[11px] font-semibold text-slate-500">
                      Linked AI Conversation Context
                    </div>
                    {detail.conversationMessages.slice(-4).map((m) => (
                      <div key={m.id} className="text-xs text-slate-600 dark:text-slate-300">
                        <strong className="uppercase">{m.role}:</strong>{' '}
                        <span className="line-clamp-2">{m.content}</span>
                      </div>
                    ))}
                  </div>
                )}

                {detail.replies.length === 0 ? (
                  <p className="text-xs text-slate-500">No human agent replies yet.</p>
                ) : (
                  detail.replies.map((r) => (
                    <div
                      key={r.id}
                      className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs"
                    >
                      <div className="flex items-center justify-between text-slate-500 mb-1">
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          {r.authorName} · {r.authorRole}
                        </span>
                        <span className="font-mono tabular-nums">
                          {r.createdAt.slice(0, 16).replace('T', ' ')}
                        </span>
                      </div>
                      <p className="text-slate-800 dark:text-slate-200 whitespace-pre-wrap">
                        {r.body}
                      </p>
                    </div>
                  ))
                )}
              </div>

              <form
                onSubmit={handleSendReply}
                className="p-4 border-t border-slate-200 dark:border-slate-800 flex items-center gap-3"
              >
                <input
                  type="text"
                  value={replyBody}
                  onChange={(e) => setReplyBody(e.target.value)}
                  placeholder="Write a reply (syncs with customer conversation)..."
                  className="flex-1 px-3.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
                <button
                  type="submit"
                  disabled={sendingReply || !replyBody.trim()}
                  className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-medium inline-flex items-center gap-1.5"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Reply</span>
                </button>
              </form>
            </>
          )}
        </div>
      </div>

      {/* Create Ticket Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-md rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-display text-base font-semibold">Create Support Ticket</h3>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateTicket} className="space-y-4">
              <div>
                <label className="block text-xs font-medium mb-1">Subject</label>
                <input
                  type="text"
                  required
                  minLength={3}
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Priority</label>
                <select
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as any)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="LOW">Low</option>
                  <option value="MEDIUM">Medium</option>
                  <option value="HIGH">High</option>
                  <option value="URGENT">Urgent</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Description</label>
                <textarea
                  rows={4}
                  required
                  minLength={5}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-medium"
                >
                  Submit Ticket
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
