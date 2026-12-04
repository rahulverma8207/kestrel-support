import crypto from 'crypto';
import Database from 'better-sqlite3';
import { chunkText } from '../rag/chunker.ts';

export const DEFAULT_ORG_ID = 'org-acme-cloud';

export const DEFAULT_SYSTEM_PROMPT = `You are Kestrel, an accurate enterprise customer support assistant for Acme Cloud & Hardware.
Follow these strict grounding rules:
1. Only state policies, SLA figures, API limits, pricing, and order facts supported by the retrieved knowledge base excerpts, FAQ entries, or verified tool outputs.
2. Always cite your sources inline using bracketed references like [1] or [2] matching the provided sources.
3. Never invent order statuses, tracking numbers, refund exceptions, or undocumented product features.
4. If the retrieved context does not contain enough information to answer reliably, clearly explain what is missing and offer human support escalation.`;

const SAMPLE_DOCUMENTS = [
  {
    id: 'doc-sla-refund-policy',
    filename: 'acme-sla-and-refund-policy.txt',
    original_name: 'Acme Cloud SLA & Refund Policy.txt',
    category: 'Billing & Policy',
    content: `ACME CLOUD SERVICE LEVEL AGREEMENT (SLA) & REFUND POLICY (2026 Edition)

1. Uptime Commitment & Service Credits
Acme Cloud guarantees 99.95% monthly uptime for Pro Workspaces and 99.99% monthly uptime for Enterprise Dedicated clusters. Scheduled maintenance windows are announced at least 72 hours in advance via the status portal and do not count toward downtime.
If monthly uptime drops below 99.95% on Pro plans, customers are eligible for a 10% service credit on the next billing cycle. If uptime falls below 99.0%, customers receive a 25% service credit. Credit requests must be submitted within 15 business days of the incident.

2. Subscription Refunds & Cancellations
Annual subscription plans are eligible for a full 100% refund if canceled within 14 calendar days of initial purchase or renewal. Monthly plans can be canceled at any time and remain active until the end of the current billing period; partial-month refunds are not issued for monthly subscriptions unless caused by a verified platform outage exceeding 4 consecutive hours.
Enterprise custom contracts follow the termination clause specified in their signed Master Services Agreement (MSA).

3. Hardware Return & Replacement Policy
Acme Gateway Edge Appliances carry a 30-day no-questions-asked return window from the delivery date. Returned hardware must include original power adapters and rack-mount brackets. A 0% restocking fee applies to unopened units or defective-on-arrival (DOA) hardware; opened non-defective units returned between day 15 and day 30 incur a $35 inspection fee. Refunds are processed to the original payment method within 5 to 7 business days after warehouse receipt.

4. Two-Year Hardware Warranty
All Acme Gateway devices include a standard 24-month limited hardware warranty covering manufacturing defects, power supply failure, and flash storage wear. Accidental liquid damage or unauthorized enclosure modification voids the warranty. Advanced RMA overnight replacement is included for Enterprise Hardware Care subscribers.`,
  },
  {
    id: 'doc-api-auth-limits',
    filename: 'api-authentication-and-rate-limits.txt',
    original_name: 'API Authentication & Rate Limits Guide.txt',
    category: 'Developer Docs',
    content: `ACME DEVELOPER API: AUTHENTICATION, RATE LIMITS & WEBHOOKS

1. Authentication & API Keys
All requests to api.acmecloud.example/v2 require an HTTPS connection and an Authorization header using a Bearer token:
Authorization: Bearer acme_live_xxxxxxxxxxxx
Workspace admins can generate up to 25 scoped API keys in Settings -> Developer Tokens. Keys support granular scopes: read:orders, write:tickets, read:analytics, and admin:documents. Never embed secret keys in browser client bundles. Rotate compromised keys immediately; old keys enter a 15-minute grace window only if "Zero-Downtime Rotation" is toggled on.

2. API Rate Limits by Tier
- Starter Tier: 60 requests per minute (burst up to 100 req/min), 50,000 requests/day.
- Pro Tier: 600 requests per minute (burst up to 1,000 req/min), 1,000,000 requests/day.
- Enterprise Tier: 3,000 requests per minute (custom burst quotas available), unlimited daily volume.
When rate-limited, the API returns HTTP 429 Too Many Requests with headers X-RateLimit-Limit, X-RateLimit-Remaining, and Retry-After (in seconds). We recommend exponential backoff with jitter starting at 500ms.

3. Webhook Verification
Every webhook payload delivered by Acme Cloud includes an X-Acme-Signature header containing an HMAC-SHA256 hex digest computed over "<timestamp>.<raw_body>" using your webhook signing secret. Reject events whose timestamp is older than 300 seconds to prevent replay attacks. Webhook endpoints must return HTTP 2xx within 5 seconds; failed deliveries are retried 6 times over 24 hours.`,
  },
  {
    id: 'doc-shipping-onboarding',
    filename: 'shipping-and-workspace-onboarding.txt',
    original_name: 'Shipping, Delivery & Workspace Onboarding.txt',
    category: 'Orders & Shipping',
    content: `SHIPPING TIMES, ORDER TRACKING & WORKSPACE ONBOARDING

1. Hardware Order Processing & Shipping Tiers
Orders placed before 2:00 PM PST on business days ship the same day from our Reno, NV or Frankfurt, DE fulfillment centers.
- Standard Ground Shipping: 3 to 5 business days (Free on orders over $150; otherwise $12 flat rate).
- Express Two-Day Air: 2 business days ($28 flat rate).
- Priority Overnight: Next business day by 10:30 AM ($55 flat rate; included free on Enterprise Hardware Care).
Once an order transitions to SHIPPED, tracking details from FedEx, UPS, or DHL are emailed automatically and available through the Order Support Assistant using your order number (format: ORD-XXXX).

2. Delayed Shipments & Carrier Holds
If a shipment shows status DELAYED for more than 48 hours past its original ETA, customers may request a free shipping fee refund or an immediate replacement dispatch by escalating to a human support specialist. Customs clearance delays on international shipments typically resolve within 2 to 3 business days once commercial invoice tax IDs are confirmed.

3. Enterprise SSO & RBAC Onboarding
Acme Cloud supports SAML 2.0 (Okta, Microsoft Entra ID, Google Workspace) and OIDC SSO on Pro and Enterprise plans. Role-Based Access Control provides three built-in roles: ADMIN (full billing, knowledge base, user management, and analytics), AGENT (human support queue, ticket replies, and conversation takeover), and CUSTOMER (self-service AI chat, ticket history, and order tracking).`,
  },
];

const SAMPLE_FAQS = [
  {
    id: 'faq-reset-mfa',
    question: 'How do I reset two-factor authentication (2FA) if I lost my phone?',
    answer: 'Use one of the 8 single-use backup recovery codes generated when you enabled 2FA. If you do not have your recovery codes, escalate to a Support Agent with your account email and recent invoice ID so an administrator can verify identity and issue a temporary 2FA reset link.',
    category: 'Account & Security',
    hit_count: 42,
  },
  {
    id: 'faq-saml-sso',
    question: 'Which Identity Providers are supported for Single Sign-On (SSO)?',
    answer: 'Acme Cloud supports SAML 2.0 and OIDC SSO with Okta, Microsoft Entra ID (Azure AD), Google Workspace, and OneLogin on Pro and Enterprise plans.',
    category: 'Account & Security',
    hit_count: 31,
  },
  {
    id: 'faq-invoice-billing',
    question: 'Where can I download past PDF invoices or update our VAT/tax ID?',
    answer: 'Workspace Admins can download PDF invoices and update company billing details or VAT IDs under Settings -> Billing History. Changes apply immediately to future invoices.',
    category: 'Billing & Policy',
    hit_count: 27,
  },
  {
    id: 'faq-webhook-retries',
    question: 'How many times does Acme Cloud retry failed webhook deliveries?',
    answer: 'Failed webhook deliveries (non-2xx response or >5s timeout) are retried 6 times with exponential backoff over a 24-hour window.',
    category: 'Developer Docs',
    hit_count: 19,
  },
];

const SAMPLE_ORDERS = [
  {
    id: 'ord-1042',
    order_number: 'ORD-1042',
    customer_email: 'maya.lin@northstar.io',
    customer_name: 'Maya Lin',
    product_name: 'Acme Gateway Edge Pro (2-Pack)',
    status: 'SHIPPED',
    tracking_number: '1Z999AA10123456784',
    carrier: 'UPS Express',
    eta_date: '2026-12-05',
    total_amount: 890.0,
  },
  {
    id: 'ord-1043',
    order_number: 'ORD-1043',
    customer_email: 'daniel.ortiz@ridgeway.co',
    customer_name: 'Daniel Ortiz',
    product_name: 'Acme Rack Mount Kit + Redundant PSU',
    status: 'DELAYED',
    tracking_number: 'FX-8841209341',
    carrier: 'FedEx Priority',
    eta_date: '2026-12-07',
    total_amount: 345.0,
  },
  {
    id: 'ord-1044',
    order_number: 'ORD-1044',
    customer_email: 'priya.nair@vervehealth.org',
    customer_name: 'Priya Nair',
    product_name: 'Acme Gateway Mini Sensor Node',
    status: 'DELIVERED',
    tracking_number: 'DHL-552910442',
    carrier: 'DHL Express',
    eta_date: '2026-11-29',
    total_amount: 215.0,
  },
  {
    id: 'ord-1045',
    order_number: 'ORD-1045',
    customer_email: 'alex.chen@meridianlabs.dev',
    customer_name: 'Alex Chen',
    product_name: 'Enterprise Hardware Care Add-on',
    status: 'PROCESSING',
    tracking_number: null,
    carrier: 'Pending Dispatch',
    eta_date: '2026-12-08',
    total_amount: 499.0,
  },
];

export function seedDatabase(db: Database.Database): void {
  const existingOrg = db
    .prepare('SELECT id FROM organizations WHERE id = ?')
    .get(DEFAULT_ORG_ID);

  if (!existingOrg) {
    db.prepare(
      'INSERT INTO organizations (id, name, slug) VALUES (?, ?, ?)'
    ).run(DEFAULT_ORG_ID, 'Acme Cloud Corp', 'acme-cloud');
  }

  const existingSettings = db
    .prepare('SELECT org_id FROM ai_settings WHERE org_id = ?')
    .get(DEFAULT_ORG_ID);

  if (!existingSettings) {
    db.prepare(
      `INSERT INTO ai_settings (
        org_id, model_name, chunk_size, chunk_overlap, top_k,
        similarity_threshold, system_prompt, auto_escalate_threshold
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      DEFAULT_ORG_ID,
      'gemini-4-hydrogen',
      600,
      100,
      5,
      0.32,
      DEFAULT_SYSTEM_PROMPT,
      0.28
    );
  }

  // Seed sample knowledge base documents if none exist yet
  const docCount = (
    db.prepare('SELECT COUNT(*) as c FROM documents WHERE org_id = ?').get(DEFAULT_ORG_ID) as {
      c: number;
    }
  ).c;

  if (docCount === 0) {
    const insertDoc = db.prepare(
      `INSERT INTO documents (
        id, org_id, uploaded_by, filename, original_name, mime_type,
        size_bytes, raw_text, status, chunk_count, category
      ) VALUES (?, ?, NULL, ?, ?, 'text/plain', ?, ?, 'INDEXED', ?, ?)`
    );
    const insertChunk = db.prepare(
      `INSERT INTO document_chunks (
        id, doc_id, org_id, chunk_index, content, token_estimate, embedding_json, metadata_json
      ) VALUES (?, ?, ?, ?, ?, ?, NULL, ?)`
    );

    const tx = db.transaction(() => {
      for (const doc of SAMPLE_DOCUMENTS) {
        const chunks = chunkText(doc.content, 600, 100);
        insertDoc.run(
          doc.id,
          DEFAULT_ORG_ID,
          doc.filename,
          doc.original_name,
          Buffer.byteLength(doc.content, 'utf8'),
          doc.content,
          chunks.length,
          doc.category
        );
        chunks.forEach((chunkContent, idx) => {
          insertChunk.run(
            `${doc.id}-chunk-${idx}`,
            doc.id,
            DEFAULT_ORG_ID,
            idx,
            chunkContent,
            Math.ceil(chunkContent.length / 4),
            JSON.stringify({
              docId: doc.id,
              docName: doc.original_name,
              category: doc.category,
              chunkIndex: idx,
            })
          );
        });
      }
    });
    tx();
  }

  // Seed FAQs
  const faqCount = (
    db.prepare('SELECT COUNT(*) as c FROM faqs WHERE org_id = ?').get(DEFAULT_ORG_ID) as {
      c: number;
    }
  ).c;
  if (faqCount === 0) {
    const insertFaq = db.prepare(
      'INSERT INTO faqs (id, org_id, question, answer, category, hit_count) VALUES (?, ?, ?, ?, ?, ?)'
    );
    for (const faq of SAMPLE_FAQS) {
      insertFaq.run(
        faq.id,
        DEFAULT_ORG_ID,
        faq.question,
        faq.answer,
        faq.category,
        faq.hit_count
      );
    }
  }

  // Seed mock order database for Order Support Agent demonstration
  const orderCount = (
    db.prepare('SELECT COUNT(*) as c FROM orders WHERE org_id = ?').get(DEFAULT_ORG_ID) as {
      c: number;
    }
  ).c;
  if (orderCount === 0) {
    const insertOrder = db.prepare(
      `INSERT INTO orders (
        id, order_number, org_id, customer_email, customer_name,
        product_name, status, tracking_number, carrier, eta_date, total_amount
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const o of SAMPLE_ORDERS) {
      insertOrder.run(
        o.id,
        o.order_number,
        DEFAULT_ORG_ID,
        o.customer_email,
        o.customer_name,
        o.product_name,
        o.status,
        o.tracking_number,
        o.carrier,
        o.eta_date,
        o.total_amount
      );
    }
  }
}

export function generateId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`;
}
