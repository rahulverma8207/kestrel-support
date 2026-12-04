import Database from 'better-sqlite3';
import { generateId } from '../db/seed.ts';
import { embedQuery, embedTexts } from '../services/gemini.ts';
import { chunkText } from './chunker.ts';

export interface RetrievedChunk {
  chunkId: string;
  docId: string;
  docName: string;
  category: string;
  chunkIndex: number;
  content: string;
  similarity: number;
  lexicalScore: number;
  combinedScore: number;
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || b.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

const STOP_WORDS = new Set([
  'the', 'is', 'at', 'which', 'on', 'a', 'an', 'and', 'or', 'for', 'to', 'of',
  'in', 'with', 'how', 'what', 'when', 'where', 'can', 'i', 'do', 'you', 'my',
  'our', 'we', 'are', 'be', 'it', 'this', 'that', 'from', 'by', 'as', 'if',
]);

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 1 && !STOP_WORDS.has(t));
}

export function lexicalOverlapScore(query: string, content: string): number {
  const qTokens = tokenize(query);
  if (qTokens.length === 0) return 0;
  const contentLower = content.toLowerCase();
  const cTokens = new Set(tokenize(content));
  let hits = 0;
  for (const qt of qTokens) {
    if (cTokens.has(qt)) {
      hits += 1;
    } else if (contentLower.includes(qt)) {
      hits += 0.6;
    }
  }
  return Math.min(1, hits / Math.max(1, qTokens.length));
}

export async function indexDocumentChunks(
  db: Database.Database,
  params: {
    docId: string;
    orgId: string;
    docName: string;
    category: string;
    rawText: string;
    chunkSize: number;
    chunkOverlap: number;
  }
): Promise<{ chunkCount: number; embeddingsGenerated: boolean }> {
  const chunks = chunkText(params.rawText, params.chunkSize, params.chunkOverlap);

  let vectors: number[][] = [];
  let embeddingsGenerated = false;
  if (chunks.length > 0 && process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY') {
    try {
      vectors = await embedTexts(chunks);
      embeddingsGenerated = vectors.length === chunks.length;
    } catch (err) {
      console.warn('Embedding generation skipped or failed during indexing, falling back to deferred embedding:', err);
    }
  }

  const tx = db.transaction(() => {
    db.prepare('DELETE FROM document_chunks WHERE doc_id = ?').run(params.docId);

    const insertChunk = db.prepare(
      `INSERT INTO document_chunks (
        id, doc_id, org_id, chunk_index, content, token_estimate, embedding_json, metadata_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );

    chunks.forEach((content, idx) => {
      const vec = embeddingsGenerated ? vectors[idx] : null;
      insertChunk.run(
        generateId('chk'),
        params.docId,
        params.orgId,
        idx,
        content,
        Math.ceil(content.length / 4),
        vec ? JSON.stringify(vec) : null,
        JSON.stringify({
          docId: params.docId,
          docName: params.docName,
          category: params.category,
          chunkIndex: idx,
        })
      );
    });

    db.prepare(
      `UPDATE documents
       SET status = 'INDEXED', chunk_count = ?, error_message = NULL, updated_at = datetime('now')
       WHERE id = ?`
    ).run(chunks.length, params.docId);
  });

  tx();
  return { chunkCount: chunks.length, embeddingsGenerated };
}

/**
 * Ensures seeded or unembedded chunks receive real Gemini embeddings lazily
 * before vector similarity search runs.
 */
async function backfillMissingEmbeddings(
  db: Database.Database,
  orgId: string
): Promise<void> {
  if (!process.env.GEMINI_API_KEY || process.env.GEMINI_API_KEY === 'MY_GEMINI_API_KEY') {
    return;
  }

  const missing = db
    .prepare(
      'SELECT id, content FROM document_chunks WHERE org_id = ? AND embedding_json IS NULL LIMIT 40'
    )
    .all(orgId) as { id: string; content: string }[];

  if (missing.length === 0) return;

  try {
    const vectors = await embedTexts(missing.map((m) => m.content));
    if (vectors.length === missing.length) {
      const updateStmt = db.prepare(
        'UPDATE document_chunks SET embedding_json = ? WHERE id = ?'
      );
      const tx = db.transaction(() => {
        missing.forEach((row, i) => {
          updateStmt.run(JSON.stringify(vectors[i]), row.id);
        });
      });
      tx();
    }
  } catch (err) {
    console.warn('Backfill embeddings warning:', err);
  }
}

export async function searchKnowledgeBase(
  db: Database.Database,
  params: {
    orgId: string;
    query: string;
    topK?: number;
    similarityThreshold?: number;
    category?: string;
    docId?: string;
  }
): Promise<RetrievedChunk[]> {
  await backfillMissingEmbeddings(db, params.orgId);

  const topK = params.topK ?? 5;
  const threshold = params.similarityThreshold ?? 0.30;

  let sql = `
    SELECT
      c.id as chunkId,
      c.doc_id as docId,
      c.chunk_index as chunkIndex,
      c.content as content,
      c.embedding_json as embeddingJson,
      d.original_name as docName,
      d.category as category
    FROM document_chunks c
    JOIN documents d ON d.id = c.doc_id
    WHERE c.org_id = ? AND d.status = 'INDEXED'
  `;
  const args: any[] = [params.orgId];

  if (params.category && params.category !== 'All') {
    sql += ' AND d.category = ?';
    args.push(params.category);
  }
  if (params.docId) {
    sql += ' AND c.doc_id = ?';
    args.push(params.docId);
  }

  const rows = db.prepare(sql).all(...args) as {
    chunkId: string;
    docId: string;
    chunkIndex: number;
    content: string;
    embeddingJson: string | null;
    docName: string;
    category: string;
  }[];

  if (rows.length === 0) return [];

  let queryVector: number[] = [];
  let hasVectorSearch = false;
  if (process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY') {
    try {
      queryVector = await embedQuery(params.query);
      hasVectorSearch = queryVector.length > 0;
    } catch {
      hasVectorSearch = false;
    }
  }

  const scored: RetrievedChunk[] = rows.map((row) => {
    const lexical = lexicalOverlapScore(params.query, row.content);
    let vecSim = 0;

    if (hasVectorSearch && row.embeddingJson) {
      try {
        const parsed = JSON.parse(row.embeddingJson) as number[];
        vecSim = Math.max(0, cosineSimilarity(queryVector, parsed));
      } catch {
        vecSim = 0;
      }
    }

    // Hybrid scoring: 75% semantic cosine similarity + 25% lexical overlap when vectors exist
    const combined =
      hasVectorSearch && row.embeddingJson
        ? vecSim * 0.78 + lexical * 0.22
        : lexical;

    return {
      chunkId: row.chunkId,
      docId: row.docId,
      docName: row.docName,
      category: row.category,
      chunkIndex: row.chunkIndex,
      content: row.content,
      similarity: Number((hasVectorSearch && row.embeddingJson ? vecSim : lexical).toFixed(4)),
      lexicalScore: Number(lexical.toFixed(4)),
      combinedScore: Number(combined.toFixed(4)),
    };
  });

  return scored
    .filter((item) => item.combinedScore >= threshold)
    .sort((a, b) => b.combinedScore - a.combinedScore)
    .slice(0, topK);
}
