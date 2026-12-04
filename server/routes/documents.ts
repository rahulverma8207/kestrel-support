import { Router } from 'express';
import multer from 'multer';
import path from 'path';
import { getOrgAISettings } from '../agents/graph.ts';
import { config } from '../config.ts';
import { getDb } from '../db/database.ts';
import { generateId } from '../db/seed.ts';
import { AuthenticatedRequest, requireAuth, requireRole } from '../middleware/auth.ts';
import { extractTextFromFile } from '../rag/extractor.ts';
import { indexDocumentChunks, searchKnowledgeBase } from '../rag/vectorStore.ts';

const router = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.maxUploadBytes },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!config.allowedExtensions.has(ext)) {
      cb(new Error('Unsupported file type. Allowed: PDF, DOCX, TXT, CSV, MD.'));
      return;
    }
    cb(null, true);
  },
});

router.get('/', requireAuth, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';

  let sql = `
    SELECT d.id, d.org_id as orgId, d.filename, d.original_name as originalName,
           d.mime_type as mimeType, d.size_bytes as sizeBytes, d.status,
           d.chunk_count as chunkCount, d.error_message as errorMessage,
           d.category, d.created_at as createdAt, d.updated_at as updatedAt,
           u.name as uploadedByName
    FROM documents d
    LEFT JOIN users u ON u.id = d.uploaded_by
    WHERE d.org_id = ?
  `;
  const args: any[] = [req.user!.orgId];

  if (q) {
    sql += ' AND (LOWER(d.original_name) LIKE LOWER(?) OR LOWER(d.raw_text) LIKE LOWER(?))';
    args.push(`%${q}%`, `%${q}%`);
  }
  if (category && category !== 'All') {
    sql += ' AND d.category = ?';
    args.push(category);
  }
  sql += ' ORDER BY d.created_at DESC';

  const documents = db.prepare(sql).all(...args);
  res.json({ documents });
});

router.get('/search', requireAuth, async (req: AuthenticatedRequest, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  const category = typeof req.query.category === 'string' ? req.query.category.trim() : undefined;
  if (!q) {
    res.status(400).json({ error: 'Search query "q" is required.' });
    return;
  }

  const db = getDb();
  const settings = getOrgAISettings(db, req.user!.orgId);
  const chunks = await searchKnowledgeBase(db, {
    orgId: req.user!.orgId,
    query: q,
    topK: settings.top_k,
    similarityThreshold: Math.min(0.2, settings.similarity_threshold),
    category,
  });

  res.json({ results: chunks });
});

router.get('/:id', requireAuth, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const doc = db
    .prepare(
      `SELECT id, org_id as orgId, filename, original_name as originalName,
              mime_type as mimeType, size_bytes as sizeBytes, status,
              chunk_count as chunkCount, error_message as errorMessage,
              category, created_at as createdAt, updated_at as updatedAt
       FROM documents WHERE id = ? AND org_id = ?`
    )
    .get(req.params.id, req.user!.orgId);

  if (!doc) {
    res.status(404).json({ error: 'Document not found.' });
    return;
  }

  const chunks = db
    .prepare(
      `SELECT id, chunk_index as chunkIndex, content, token_estimate as tokenEstimate,
              CASE WHEN embedding_json IS NOT NULL THEN 1 ELSE 0 END as hasEmbedding
       FROM document_chunks
       WHERE doc_id = ? AND org_id = ?
       ORDER BY chunk_index ASC`
    )
    .all(req.params.id, req.user!.orgId);

  res.json({ document: doc, chunks });
});

router.post(
  '/upload',
  requireAuth,
  requireRole(['ADMIN']),
  upload.single('file'),
  async (req: AuthenticatedRequest, res) => {
    if (!req.file) {
      res.status(400).json({ error: 'Please select a PDF, DOCX, TXT, or CSV file to upload.' });
      return;
    }

    const db = getDb();
    const docId = generateId('doc');
    const safeName = path.basename(req.file.originalname).replace(/[^a-zA-Z0-9._-]/g, '_');
    const category =
      typeof req.body?.category === 'string' && req.body.category.trim()
        ? req.body.category.trim().slice(0, 60)
        : 'General';

    db.prepare(
      `INSERT INTO documents (
        id, org_id, uploaded_by, filename, original_name, mime_type,
        size_bytes, raw_text, status, chunk_count, category
      ) VALUES (?, ?, ?, ?, ?, ?, ?, '', 'PROCESSING', 0, ?)`
    ).run(
      docId,
      req.user!.orgId,
      req.user!.id,
      safeName,
      req.file.originalname,
      req.file.mimetype || 'text/plain',
      req.file.size,
      category
    );

    try {
      const extractedText = await extractTextFromFile(
        req.file.buffer,
        req.file.originalname,
        req.file.mimetype
      );

      if (!extractedText || extractedText.length < 10) {
        throw new Error('Document contained no extractable text.');
      }

      db.prepare('UPDATE documents SET raw_text = ? WHERE id = ?').run(extractedText, docId);

      const settings = getOrgAISettings(db, req.user!.orgId);
      const { chunkCount, embeddingsGenerated } = await indexDocumentChunks(db, {
        docId,
        orgId: req.user!.orgId,
        docName: req.file.originalname,
        category,
        rawText: extractedText,
        chunkSize: settings.chunk_size,
        chunkOverlap: settings.chunk_overlap,
      });

      const saved = db
        .prepare(
          `SELECT id, org_id as orgId, filename, original_name as originalName,
                  mime_type as mimeType, size_bytes as sizeBytes, status,
                  chunk_count as chunkCount, category, created_at as createdAt
           FROM documents WHERE id = ?`
        )
        .get(docId);

      res.status(201).json({
        document: saved,
        chunkCount,
        embeddingsGenerated,
      });
    } catch (err: any) {
      db.prepare(
        `UPDATE documents SET status = 'FAILED', error_message = ?, updated_at = datetime('now') WHERE id = ?`
      ).run(err?.message || 'Document processing failed', docId);
      res.status(422).json({ error: err?.message || 'Failed to parse and index document.' });
    }
  }
);

router.post(
  '/:id/reindex',
  requireAuth,
  requireRole(['ADMIN']),
  async (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const doc = db
      .prepare('SELECT id, original_name, category, raw_text FROM documents WHERE id = ? AND org_id = ?')
      .get(req.params.id, req.user!.orgId) as
      | { id: string; original_name: string; category: string; raw_text: string }
      | undefined;

    if (!doc) {
      res.status(404).json({ error: 'Document not found.' });
      return;
    }

    const settings = getOrgAISettings(db, req.user!.orgId);
    const { chunkCount, embeddingsGenerated } = await indexDocumentChunks(db, {
      docId: doc.id,
      orgId: req.user!.orgId,
      docName: doc.original_name,
      category: doc.category,
      rawText: doc.raw_text,
      chunkSize: settings.chunk_size,
      chunkOverlap: settings.chunk_overlap,
    });

    res.json({ success: true, chunkCount, embeddingsGenerated });
  }
);

router.delete(
  '/:id',
  requireAuth,
  requireRole(['ADMIN']),
  (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const result = db
      .prepare('DELETE FROM documents WHERE id = ? AND org_id = ?')
      .run(req.params.id, req.user!.orgId);

    if (result.changes === 0) {
      res.status(404).json({ error: 'Document not found.' });
      return;
    }
    res.json({ success: true });
  }
);

export default router;
