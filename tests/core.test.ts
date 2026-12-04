import Database from 'better-sqlite3';
import { beforeAll, describe, expect, it } from 'vitest';
import { initializeSchema } from '../server/db/database.ts';
import { DEFAULT_ORG_ID, seedDatabase } from '../server/db/seed.ts';
import {
  AuthUserPayload,
  hashPassword,
  signToken,
  verifyPassword,
  verifyToken,
} from '../server/middleware/auth.ts';
import { chunkText } from '../server/rag/chunker.ts';
import { searchKnowledgeBase } from '../server/rag/vectorStore.ts';
import {
  toolCreateSupportTicket,
  toolGetCustomerDetails,
  toolGetOrderStatus,
  toolSearchFaq,
} from '../server/tools/supportTools.ts';

describe('Kestrel Support Core Suite', () => {
  let db: Database.Database;
  let adminUser: AuthUserPayload;
  let customerUser: AuthUserPayload;

  beforeAll(() => {
    db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    initializeSchema(db);
    seedDatabase(db);

    adminUser = {
      id: 'usr-test-admin',
      orgId: DEFAULT_ORG_ID,
      email: 'admin@test.local',
      name: 'Test Admin',
      role: 'ADMIN',
    };
    customerUser = {
      id: 'usr-test-cust',
      orgId: DEFAULT_ORG_ID,
      email: 'customer@test.local',
      name: 'Test Customer',
      role: 'CUSTOMER',
    };

    const insertUser = db.prepare(
      'INSERT INTO users (id, org_id, email, name, password_hash, role) VALUES (?, ?, ?, ?, ?, ?)'
    );
    insertUser.run(
      adminUser.id,
      adminUser.orgId,
      adminUser.email,
      adminUser.name,
      hashPassword('StrongTestPass!1'),
      adminUser.role
    );
    insertUser.run(
      customerUser.id,
      customerUser.orgId,
      customerUser.email,
      customerUser.name,
      hashPassword('StrongTestPass!2'),
      customerUser.role
    );
  });

  it('hashes and verifies passwords and signs valid JWT tokens', () => {
    const hash = hashPassword('MySecretPass123');
    expect(verifyPassword('MySecretPass123', hash)).toBe(true);
    expect(verifyPassword('WrongPass', hash)).toBe(false);

    const token = signToken(adminUser);
    const decoded = verifyToken(token);
    expect(decoded.email).toBe(adminUser.email);
    expect(decoded.role).toBe('ADMIN');
  });

  it('chunks documents with overlap while preserving content', () => {
    const sample = Array.from({ length: 12 }, (_, i) => `Paragraph ${i + 1}: Acme Cloud guarantees 99.95% uptime SLA.`).join('\n\n');
    const chunks = chunkText(sample, 220, 40);
    expect(chunks.length).toBeGreaterThan(2);
    expect(chunks.every((c) => c.length <= 240)).toBe(true);
  });

  it('retrieves relevant knowledge base chunks for policy queries', async () => {
    const chunks = await searchKnowledgeBase(db, {
      orgId: DEFAULT_ORG_ID,
      query: 'annual subscription refund window 14 calendar days',
      topK: 3,
      similarityThreshold: 0.15,
    });
    expect(chunks.length).toBeGreaterThan(0);
    expect(chunks[0].docId).toBe('doc-sla-refund-policy');
  });

  it('validates order lookup tool and rejects malformed order numbers', () => {
    const valid = toolGetOrderStatus(db, customerUser, { orderNumber: 'ORD-1042' });
    expect(valid.order).not.toBeNull();
    expect(valid.order?.status).toBe('SHIPPED');

    const invalid = toolGetOrderStatus(db, customerUser, { orderNumber: 'DROP TABLE orders;' });
    expect(invalid.order).toBeNull();
    expect(invalid.error).toContain('ORD-XXXX');
  });

  it('enforces customer data access isolation on get_customer_details', () => {
    const denied = toolGetCustomerDetails(db, customerUser, { emailOrId: adminUser.email });
    expect(denied.customer).toBeNull();
    expect(denied.error).toContain('Permission denied');

    const selfAllowed = toolGetCustomerDetails(db, customerUser, { emailOrId: customerUser.email });
    expect(selfAllowed.customer?.email).toBe(customerUser.email);
  });

  it('matches FAQs and creates escalated support tickets cleanly', () => {
    const faqRes = toolSearchFaq(db, customerUser, { query: 'reset two-factor authentication 2FA' });
    expect(faqRes.faqs.length).toBeGreaterThan(0);

    const tktRes = toolCreateSupportTicket(db, customerUser, {
      subject: 'Unable to reset 2FA',
      description: 'Lost device and backup recovery codes.',
      priority: 'HIGH',
      escalationReason: 'Customer lost 2FA codes',
    });
    expect(tktRes.ticket).not.toBeNull();
    expect(tktRes.ticket?.status).toBe('OPEN');
  });
});
