import React, { useEffect, useState } from 'react';
import { Plus, Save, Trash2 } from 'lucide-react';
import { StatusText } from '../components/StatusText';
import { useAuth } from '../context/AuthContext';
import { api } from '../services/api';
import { AISettings, AuthUser, FAQItem, OrderItem, UserRole } from '../types';

export function SettingsPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';

  const [settings, setSettings] = useState<AISettings | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState('');

  const [faqs, setFaqs] = useState<FAQItem[]>([]);
  const [faqQ, setFaqQ] = useState('');
  const [faqA, setFaqA] = useState('');
  const [faqCat, setFaqCat] = useState('General');

  const [orders, setOrders] = useState<OrderItem[]>([]);
  const [teamUsers, setTeamUsers] = useState<AuthUser[]>([]);
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('AGENT');
  const [userMsg, setUserMsg] = useState('');

  useEffect(() => {
    api.get('/settings').then((r) => setSettings(r.data.settings));
    api.get('/faqs').then((r) => setFaqs(r.data.faqs || []));
    api.get('/orders').then((r) => setOrders(r.data.orders || []));
    if (isAdmin) {
      api.get('/auth/users').then((r) => setTeamUsers(r.data.users || []));
    }
  }, [isAdmin]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setSaving(true);
    setSavedMsg('');
    try {
      const res = await api.patch('/settings', settings);
      setSettings(res.data.settings);
      setSavedMsg('RAG and agent parameters updated.');
    } finally {
      setSaving(false);
    }
  };

  const handleAddFaq = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await api.post('/faqs', { question: faqQ, answer: faqA, category: faqCat });
    setFaqs((prev) => [res.data.faq, ...prev]);
    setFaqQ('');
    setFaqA('');
  };

  const handleDeleteFaq = async (id: string) => {
    await api.delete(`/faqs/${id}`);
    setFaqs((prev) => prev.filter((f) => f.id !== id));
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setUserMsg('');
    try {
      const res = await api.post('/auth/users', {
        name: newName,
        email: newEmail,
        password: newPassword,
        role: newRole,
      });
      setTeamUsers((prev) => [res.data.user, ...prev]);
      setNewName('');
      setNewEmail('');
      setNewPassword('');
      setUserMsg('Team member added.');
    } catch (err: any) {
      setUserMsg(err?.response?.data?.error || 'Could not create user.');
    }
  };

  const handleRoleUpdate = async (userId: string, role: UserRole) => {
    await api.patch(`/auth/users/${userId}/role`, { role });
    setTeamUsers((prev) => prev.map((u) => (u.id === userId ? { ...u, role } : u)));
  };

  return (
    <div className="space-y-8">
      <div>
        <h2 className="font-display text-2xl font-bold">Settings & Catalog</h2>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
          Configure RAG chunking, similarity thresholds, FAQ entries, team roles, and view the order lookup table.
        </p>
      </div>

      {/* RAG & LLM Config */}
      {settings && (
        <form
          onSubmit={handleSaveSettings}
          className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-5"
        >
          <div className="flex items-center justify-between">
            <h3 className="font-display text-base font-semibold">AI & RAG Pipeline Parameters</h3>
            {savedMsg && <span className="text-xs text-emerald-600 dark:text-emerald-400">{savedMsg}</span>}
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">Gemini Model</label>
              <select
                disabled={!isAdmin}
                value={settings.modelName}
                onChange={(e) => setSettings({ ...settings, modelName: e.target.value as any })}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              >
                <option value="gemini-4-hydrogen">Gemini 4 Hydrogen (Recommended)</option>
                <option value="gemini-3.1-flash-lite">Gemini 3.1 Flash Lite</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Chunk Size (chars)</label>
              <input
                type="number"
                disabled={!isAdmin}
                min={200}
                max={2000}
                value={settings.chunkSize}
                onChange={(e) => setSettings({ ...settings, chunkSize: Number(e.target.value) })}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Chunk Overlap (chars)</label>
              <input
                type="number"
                disabled={!isAdmin}
                min={0}
                max={500}
                value={settings.chunkOverlap}
                onChange={(e) => setSettings({ ...settings, chunkOverlap: Number(e.target.value) })}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Top-K Retrieval</label>
              <input
                type="number"
                disabled={!isAdmin}
                min={1}
                max={12}
                value={settings.topK}
                onChange={(e) => setSettings({ ...settings, topK: Number(e.target.value) })}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Similarity Threshold</label>
              <input
                type="number"
                step="0.02"
                disabled={!isAdmin}
                min={0.05}
                max={0.95}
                value={settings.similarityThreshold}
                onChange={(e) =>
                  setSettings({ ...settings, similarityThreshold: Number(e.target.value) })
                }
                className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Auto-Escalate Threshold</label>
              <input
                type="number"
                step="0.02"
                disabled={!isAdmin}
                min={0.05}
                max={0.95}
                value={settings.autoEscalateThreshold}
                onChange={(e) =>
                  setSettings({ ...settings, autoEscalateThreshold: Number(e.target.value) })
                }
                className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">System Instruction</label>
            <textarea
              rows={4}
              disabled={!isAdmin}
              value={settings.systemPrompt}
              onChange={(e) => setSettings({ ...settings, systemPrompt: e.target.value })}
              className="w-full px-3.5 py-2.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            />
          </div>

          {isAdmin && (
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium inline-flex items-center gap-2"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{saving ? 'Saving...' : 'Save Configuration'}</span>
            </button>
          )}
        </form>
      )}

      {/* Team Management (Admin only) */}
      {isAdmin && (
        <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-5">
          <h3 className="font-display text-base font-semibold">Team & Role Management</h3>
          <form onSubmit={handleCreateUser} className="grid sm:grid-cols-5 gap-3">
            <input
              type="text"
              required
              placeholder="Full name"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            />
            <input
              type="email"
              required
              placeholder="Email address"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            />
            <input
              type="password"
              required
              minLength={8}
              placeholder="Password (min 8)"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            />
            <select
              value={newRole}
              onChange={(e) => setNewRole(e.target.value as UserRole)}
              className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            >
              <option value="AGENT">AGENT</option>
              <option value="CUSTOMER">CUSTOMER</option>
              <option value="ADMIN">ADMIN</option>
            </select>
            <button
              type="submit"
              className="px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium inline-flex items-center justify-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add User</span>
            </button>
          </form>
          {userMsg && <div className="text-xs text-slate-600 dark:text-slate-300">{userMsg}</div>}

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <th className="py-2.5 px-3 font-medium">Name</th>
                  <th className="py-2.5 px-3 font-medium">Email</th>
                  <th className="py-2.5 px-3 font-medium">Role</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {teamUsers.map((u) => (
                  <tr key={u.id}>
                    <td className="py-2.5 px-3 font-medium">{u.name}</td>
                    <td className="py-2.5 px-3 text-slate-500">{u.email}</td>
                    <td className="py-2.5 px-3">
                      <select
                        value={u.role}
                        onChange={(e) => handleRoleUpdate(u.id, e.target.value as UserRole)}
                        className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                      >
                        <option value="ADMIN">ADMIN</option>
                        <option value="AGENT">AGENT</option>
                        <option value="CUSTOMER">CUSTOMER</option>
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* FAQ Management */}
      <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
        <h3 className="font-display text-base font-semibold">FAQ Knowledge Entries</h3>
        {isAdmin && (
          <form onSubmit={handleAddFaq} className="grid sm:grid-cols-4 gap-3">
            <input
              type="text"
              required
              placeholder="Question"
              value={faqQ}
              onChange={(e) => setFaqQ(e.target.value)}
              className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            />
            <input
              type="text"
              required
              placeholder="Grounded answer"
              value={faqA}
              onChange={(e) => setFaqA(e.target.value)}
              className="sm:col-span-2 px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            />
            <div className="flex gap-2">
              <input
                type="text"
                value={faqCat}
                onChange={(e) => setFaqCat(e.target.value)}
                className="w-28 px-2 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
              <button
                type="submit"
                className="flex-1 px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium"
              >
                Add
              </button>
            </div>
          </form>
        )}

        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {faqs.map((f) => (
            <div key={f.id} className="py-3 flex items-start justify-between gap-4 text-xs">
              <div>
                <div className="font-medium text-slate-900 dark:text-slate-100">{f.question}</div>
                <div className="text-slate-600 dark:text-slate-400 mt-1">{f.answer}</div>
              </div>
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => handleDeleteFaq(f.id)}
                  className="p-1.5 rounded text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Mock Order Database Reference */}
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-x-auto">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <h3 className="font-display text-base font-semibold">
            Order Support Database (Demo Reference for Order Agent)
          </h3>
        </div>
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
              <th className="py-2.5 px-4 font-medium">Order ID</th>
              <th className="py-2.5 px-4 font-medium">Product</th>
              <th className="py-2.5 px-4 font-medium">Status</th>
              <th className="py-2.5 px-4 font-medium">Carrier / Tracking</th>
              <th className="py-2.5 px-4 font-medium text-right">ETA</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {orders.map((o) => (
              <tr key={o.id}>
                <td className="py-2.5 px-4 font-mono font-semibold">{o.orderNumber}</td>
                <td className="py-2.5 px-4">{o.productName}</td>
                <td className="py-2.5 px-4">
                  <StatusText status={o.status} />
                </td>
                <td className="py-2.5 px-4 font-mono text-slate-500">
                  {o.carrier} {o.trackingNumber ? `· ${o.trackingNumber}` : ''}
                </td>
                <td className="py-2.5 px-4 text-right font-mono tabular-nums">{o.etaDate}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
