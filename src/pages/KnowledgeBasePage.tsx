import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Eye, FileText, RefreshCw, Search, Trash2, Upload, X } from 'lucide-react';
import { StatusText } from '../components/StatusText';
import { useAuth } from '../context/AuthContext';
import { api } from '../services/api';
import { DocumentChunk, DocumentItem } from '../types';

const CATEGORIES = ['All', 'Billing & Policy', 'Developer Docs', 'Orders & Shipping', 'General'];

export function KnowledgeBasePage() {
  const { user } = useAuth();
  const [searchParams] = useSearchParams();
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [query, setQuery] = useState(searchParams.get('q') || '');
  const [category, setCategory] = useState('All');
  const [uploadCategory, setUploadCategory] = useState('General');
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [reindexingId, setReindexingId] = useState<string | null>(null);

  const [selectedDoc, setSelectedDoc] = useState<DocumentItem | null>(null);
  const [docChunks, setDocChunks] = useState<DocumentChunk[]>([]);
  const [semanticHits, setSemanticHits] = useState<any[] | null>(null);

  const isAdmin = user?.role === 'ADMIN';

  const fetchDocuments = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/documents', {
        params: {
          q: query || undefined,
          category: category !== 'All' ? category : undefined,
        },
      });
      setDocuments(res.data.documents || []);
    } finally {
      setLoading(false);
    }
  }, [query, category]);

  useEffect(() => {
    fetchDocuments();
  }, [fetchDocuments]);

  const handleUpload = async (file: File | undefined) => {
    if (!file || !isAdmin) return;
    setError('');
    setUploading(true);
    setUploadProgress(0);

    const formData = new FormData();
    formData.append('file', file);
    formData.append('category', uploadCategory);

    try {
      await api.post('/documents/upload', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
        onUploadProgress: (evt) => {
          if (evt.total) {
            setUploadProgress(Math.round((evt.loaded / evt.total) * 100));
          }
        },
      });
      await fetchDocuments();
    } catch (err: any) {
      setError(err?.response?.data?.error || 'Document upload failed.');
    } finally {
      setUploading(false);
      setUploadProgress(0);
    }
  };

  const handleSemanticSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) {
      setSemanticHits(null);
      return;
    }
    const res = await api.get('/documents/search', {
      params: { q: query.trim(), category: category !== 'All' ? category : undefined },
    });
    setSemanticHits(res.data.results || []);
  };

  const handleInspect = async (doc: DocumentItem) => {
    const res = await api.get(`/documents/${doc.id}`);
    setSelectedDoc(res.data.document);
    setDocChunks(res.data.chunks || []);
  };

  const handleReindex = async (docId: string) => {
    setReindexingId(docId);
    try {
      await api.post(`/documents/${docId}/reindex`);
      await fetchDocuments();
    } finally {
      setReindexingId(null);
    }
  };

  const handleDelete = async (docId: string) => {
    await api.delete(`/documents/${docId}`);
    if (selectedDoc?.id === docId) setSelectedDoc(null);
    await fetchDocuments();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold">Knowledge Base</h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Upload PDF, DOCX, TXT, or CSV documents to build your vector-indexed RAG store.
          </p>
        </div>
      </div>

      {/* Upload Dropzone (Admin) */}
      {isAdmin && (
        <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <Upload className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0" />
              <div>
                <div className="text-sm font-semibold">Ingest New Company Document</div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  Max 10 MB · Supported formats: PDF, DOCX, TXT, CSV, MD
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <select
                value={uploadCategory}
                onChange={(e) => setUploadCategory(e.target.value)}
                aria-label="Document category"
                className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              >
                {CATEGORIES.filter((c) => c !== 'All').map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>

              <label className="cursor-pointer px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap">
                <Upload className="w-3.5 h-3.5" />
                <span>{uploading ? 'Indexing...' : 'Select File'}</span>
                <input
                  type="file"
                  accept=".pdf,.docx,.txt,.csv,.md"
                  disabled={uploading}
                  onChange={(e) => {
                    handleUpload(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                  className="hidden"
                />
              </label>
            </div>
          </div>

          {uploading && (
            <div className="mt-4">
              <div className="flex justify-between text-xs text-slate-500 mb-1">
                <span>Extracting text, chunking, and generating embeddings...</span>
                <span className="font-mono tabular-nums">{uploadProgress}%</span>
              </div>
              <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-blue-600 transition-all"
                  style={{ width: `${uploadProgress}%` }}
                />
              </div>
            </div>
          )}

          {error && (
            <div className="mt-3 text-xs text-red-600 dark:text-red-400">{error}</div>
          )}
        </div>
      )}

      {/* Search & Category Filter */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-slate-800/70">
          {CATEGORIES.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setCategory(c)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                category === c
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {c}
            </button>
          ))}
        </div>

        <form onSubmit={handleSemanticSearch} className="flex items-center gap-2">
          <div className="relative flex-1 sm:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="search"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                if (!e.target.value.trim()) setSemanticHits(null);
              }}
              placeholder="Search documents or test vector query..."
              className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            />
          </div>
          <button
            type="submit"
            className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium whitespace-nowrap"
          >
            Vector Search
          </button>
        </form>
      </div>

      {/* Semantic Search Results */}
      {semanticHits !== null && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-semibold">
              Vector Retrieval Preview ({semanticHits.length} chunks matched)
            </h3>
            <button
              type="button"
              onClick={() => setSemanticHits(null)}
              className="text-xs text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
            >
              Close preview
            </button>
          </div>
          {semanticHits.length === 0 ? (
            <p className="text-xs text-slate-500">No document chunks exceeded the retrieval threshold.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {semanticHits.map((hit) => (
                <div key={hit.chunkId} className="py-3 text-xs">
                  <div className="flex items-center justify-between font-medium">
                    <span>
                      {hit.docName} · Chunk #{hit.chunkIndex} · {hit.category}
                    </span>
                    <span className="font-mono tabular-nums text-blue-600 dark:text-blue-400">
                      Score {hit.combinedScore}
                    </span>
                  </div>
                  <p className="mt-1 text-slate-600 dark:text-slate-400">{hit.content}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Documents Table */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
              <th className="py-3 px-4 font-medium">Document</th>
              <th className="py-3 px-4 font-medium">Category</th>
              <th className="py-3 px-4 font-medium">Status</th>
              <th className="py-3 px-4 font-medium text-right">Chunks</th>
              <th className="py-3 px-4 font-medium text-right">Size</th>
              <th className="py-3 px-4 font-medium text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
            {loading ? (
              <tr>
                <td colSpan={6} className="py-8 text-center text-xs text-slate-500">
                  Loading documents...
                </td>
              </tr>
            ) : documents.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-8 text-center text-xs text-slate-500">
                  No documents found matching your filter.
                </td>
              </tr>
            ) : (
              documents.map((doc) => (
                <tr key={doc.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="py-3 px-4">
                    <div className="flex items-center gap-2.5">
                      <FileText className="w-4 h-4 text-slate-400 shrink-0" />
                      <span className="font-medium text-slate-900 dark:text-slate-100">
                        {doc.originalName}
                      </span>
                    </div>
                  </td>
                  <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300">
                    {doc.category}
                  </td>
                  <td className="py-3 px-4">
                    <StatusText status={doc.status} />
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-xs">
                    {doc.chunkCount}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-slate-500">
                    {(doc.sizeBytes / 1024).toFixed(1)} KB
                  </td>
                  <td className="py-3 px-4 text-right">
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleInspect(doc)}
                        title="Inspect chunks"
                        className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
                      >
                        <Eye className="w-4 h-4" />
                      </button>
                      {isAdmin && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleReindex(doc.id)}
                            disabled={reindexingId === doc.id}
                            title="Re-index document"
                            className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
                          >
                            <RefreshCw
                              className={`w-4 h-4 ${reindexingId === doc.id ? 'animate-spin' : ''}`}
                            />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(doc.id)}
                            title="Delete document"
                            className="p-1.5 rounded hover:bg-red-50 dark:hover:bg-red-950/40 text-red-600 dark:text-red-400"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Chunk Inspector Modal */}
      {selectedDoc && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-3xl max-h-[85vh] rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h3 className="font-display text-sm font-semibold">{selectedDoc.originalName}</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {docChunks.length} chunks · {selectedDoc.category}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedDoc(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-5 space-y-3">
              {docChunks.map((ch) => (
                <div
                  key={ch.id}
                  className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs"
                >
                  <div className="flex items-center justify-between text-slate-500 mb-1.5 font-mono tabular-nums">
                    <span>Chunk #{ch.chunkIndex}</span>
                    <span>
                      ~{ch.tokenEstimate} tokens · {ch.hasEmbedding ? 'Vector Embedded' : 'Pending Vector'}
                    </span>
                  </div>
                  <p className="text-slate-800 dark:text-slate-200 whitespace-pre-wrap leading-relaxed">
                    {ch.content}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
