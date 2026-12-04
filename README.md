# Kestrel Support — Grounded AI Customer Support Platform

Kestrel Support is a full-stack Generative AI customer support platform featuring document-grounded Retrieval-Augmented Generation (RAG), a 6-agent routing and execution pipeline, safe schema-validated tool calling, automated human ticket handoff, role-based access control, operational analytics, and automated LLM evaluation.

## Architecture Overview

1. **Frontend (React 19 + TypeScript + Tailwind CSS v4 + Vite + Recharts)**
   - Landing page, Authentication (first-run Admin workspace claim, Login, Customer Signup), Role-guarded Dashboard, Streaming SSE AI Chat with Markdown & inline citations, Document Knowledge Base, Conversations, Human Ticket Handoff Desk, Analytics, LLM Evaluation Suite, Settings, and Profile.
2. **Backend (Express + TypeScript + SQLite + `@google/genai`)**
   - Server-side Gemini API integration (`gemini-4-hydrogen` for routing, synthesis, and rubric evaluation; `gemini-embedding-2` for vector embeddings).
   - Persistent relational SQLite storage (`data/kestrel.db`) with WAL mode, organization-level isolation, scrypt password hashing, JWT authentication, and rate limiting.
3. **Multi-Agent Pipeline (`server/agents/graph.ts`)**
   - **Router Agent** -> classifies intent (`KNOWLEDGE`, `ORDER_SUPPORT`, `FAQ`, `ESCALATION`, `GENERAL`) and resolves follow-up context.
   - **Knowledge Agent** -> executes hybrid vector + lexical search over PDF, DOCX, CSV, and TXT document chunks.
   - **Order Support Agent** -> queries verified order status records (`ORD-1042`–`ORD-1045`) via Zod-validated tools.
   - **FAQ Agent** -> searches structured FAQ entries.
   - **Escalation Agent** -> creates and assigns human support tickets when confidence falls below threshold or human review is requested.
   - **Response Agent** -> streams grounded Markdown answers over Server-Sent Events (SSE) with numbered source citations and execution trace telemetry.

## Quick Start

```bash
npm install
npm run dev
```

Open `http://localhost:3000` and initialize your first Administrator workspace account on first launch.

## Running Tests & Verification

```bash
npm test
npm run lint
npm run build
```

## Docker Deployment

```bash
GEMINI_API_KEY=your_key_here docker compose up --build -d
```
