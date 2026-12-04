import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db/database.ts';
import { DEFAULT_ORG_ID, generateId } from '../db/seed.ts';
import {
  AuthenticatedRequest,
  hashPassword,
  requireAuth,
  requireRole,
  signToken,
  UserRole,
  verifyPassword,
} from '../middleware/auth.ts';

const router = Router();

const BootstrapAdminSchema = z.object({
  name: z.string().min(2).max(100),
  email: z.string().email(),
  password: z.string().min(8).max(128),
  organizationName: z.string().min(2).max(120).optional(),
});

const RegisterSchema = z.object({
  name: z.string().min(2).max(100),
  email: z.string().email(),
  password: z.string().min(8).max(128),
});

const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1).max(128),
});

const CreateUserSchema = z.object({
  name: z.string().min(2).max(100),
  email: z.string().email(),
  password: z.string().min(8).max(128),
  role: z.enum(['ADMIN', 'AGENT', 'CUSTOMER']),
});

router.get('/status', (_req, res) => {
  const db = getDb();
  const adminRow = db
    .prepare("SELECT COUNT(*) as c FROM users WHERE role = 'ADMIN'")
    .get() as { c: number };
  res.json({
    adminBootstrapped: adminRow.c > 0,
  });
});

// One-time atomic first-run admin setup (locks permanently once an admin exists)
router.post('/bootstrap-admin', (req, res) => {
  const parsed = BootstrapAdminSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid setup input' });
    return;
  }

  const db = getDb();
  const existingAdmin = db
    .prepare("SELECT id FROM users WHERE role = 'ADMIN' LIMIT 1")
    .get();

  if (existingAdmin) {
    res.status(409).json({
      error: 'Workspace admin already exists. Please sign in or register a customer account.',
    });
    return;
  }

  const emailLower = parsed.data.email.trim().toLowerCase();
  const existingEmail = db
    .prepare('SELECT id FROM users WHERE LOWER(email) = ?')
    .get(emailLower);
  if (existingEmail) {
    res.status(409).json({ error: 'An account with this email already exists.' });
    return;
  }

  if (parsed.data.organizationName) {
    db.prepare('UPDATE organizations SET name = ? WHERE id = ?').run(
      parsed.data.organizationName.trim(),
      DEFAULT_ORG_ID
    );
  }

  const userId = generateId('usr');
  const passwordHash = hashPassword(parsed.data.password);
  db.prepare(
    `INSERT INTO users (id, org_id, email, name, password_hash, role, avatar_url)
     VALUES (?, ?, ?, ?, ?, 'ADMIN', NULL)`
  ).run(userId, DEFAULT_ORG_ID, emailLower, parsed.data.name.trim(), passwordHash);

  const payload = {
    id: userId,
    orgId: DEFAULT_ORG_ID,
    email: emailLower,
    name: parsed.data.name.trim(),
    role: 'ADMIN' as UserRole,
  };
  const token = signToken(payload);
  res.status(201).json({ token, user: payload });
});

router.post('/register', (req, res) => {
  const parsed = RegisterSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid registration data' });
    return;
  }

  const db = getDb();
  const emailLower = parsed.data.email.trim().toLowerCase();
  const existing = db
    .prepare('SELECT id FROM users WHERE LOWER(email) = ?')
    .get(emailLower);

  if (existing) {
    res.status(409).json({ error: 'An account with this email already exists.' });
    return;
  }

  // Public registration creates CUSTOMER accounts (admins manage elevated roles)
  const userId = generateId('usr');
  const passwordHash = hashPassword(parsed.data.password);
  db.prepare(
    `INSERT INTO users (id, org_id, email, name, password_hash, role, avatar_url)
     VALUES (?, ?, ?, ?, ?, 'CUSTOMER', NULL)`
  ).run(userId, DEFAULT_ORG_ID, emailLower, parsed.data.name.trim(), passwordHash);

  const payload = {
    id: userId,
    orgId: DEFAULT_ORG_ID,
    email: emailLower,
    name: parsed.data.name.trim(),
    role: 'CUSTOMER' as UserRole,
  };
  const token = signToken(payload);
  res.status(201).json({ token, user: payload });
});

router.post('/login', (req, res) => {
  const parsed = LoginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid email and password are required.' });
    return;
  }

  const db = getDb();
  const emailLower = parsed.data.email.trim().toLowerCase();
  const userRow = db
    .prepare(
      'SELECT id, org_id, email, name, password_hash, role FROM users WHERE LOWER(email) = ?'
    )
    .get(emailLower) as
    | {
        id: string;
        org_id: string;
        email: string;
        name: string;
        password_hash: string;
        role: UserRole;
      }
    | undefined;

  if (!userRow || !verifyPassword(parsed.data.password, userRow.password_hash)) {
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }

  const payload = {
    id: userRow.id,
    orgId: userRow.org_id,
    email: userRow.email,
    name: userRow.name,
    role: userRow.role,
  };
  const token = signToken(payload);
  res.json({ token, user: payload });
});

router.get('/me', requireAuth, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT u.id, u.org_id as orgId, u.email, u.name, u.role, u.created_at as createdAt,
              o.name as orgName
       FROM users u
       JOIN organizations o ON o.id = u.org_id
       WHERE u.id = ?`
    )
    .get(req.user!.id);

  if (!row) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  res.json({ user: row });
});

// Admin user management
router.get('/users', requireAuth, requireRole(['ADMIN']), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const users = db
    .prepare(
      `SELECT id, org_id as orgId, email, name, role, created_at as createdAt
       FROM users
       WHERE org_id = ?
       ORDER BY created_at DESC`
    )
    .all(req.user!.orgId);
  res.json({ users });
});

router.post('/users', requireAuth, requireRole(['ADMIN']), (req: AuthenticatedRequest, res) => {
  const parsed = CreateUserSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid user payload' });
    return;
  }
  const db = getDb();
  const emailLower = parsed.data.email.trim().toLowerCase();
  const exists = db
    .prepare('SELECT id FROM users WHERE LOWER(email) = ?')
    .get(emailLower);
  if (exists) {
    res.status(409).json({ error: 'User with this email already exists.' });
    return;
  }

  const id = generateId('usr');
  db.prepare(
    `INSERT INTO users (id, org_id, email, name, password_hash, role)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    req.user!.orgId,
    emailLower,
    parsed.data.name.trim(),
    hashPassword(parsed.data.password),
    parsed.data.role
  );

  const created = db
    .prepare(
      'SELECT id, org_id as orgId, email, name, role, created_at as createdAt FROM users WHERE id = ?'
    )
    .get(id);
  res.status(201).json({ user: created });
});

router.patch('/users/:id/role', requireAuth, requireRole(['ADMIN']), (req: AuthenticatedRequest, res) => {
  const roleSchema = z.object({ role: z.enum(['ADMIN', 'AGENT', 'CUSTOMER']) });
  const parsed = roleSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid role' });
    return;
  }

  const db = getDb();
  const target = db
    .prepare('SELECT id FROM users WHERE id = ? AND org_id = ?')
    .get(req.params.id, req.user!.orgId);
  if (!target) {
    res.status(404).json({ error: 'User not found' });
    return;
  }

  db.prepare('UPDATE users SET role = ? WHERE id = ? AND org_id = ?').run(
    parsed.data.role,
    req.params.id,
    req.user!.orgId
  );
  res.json({ success: true });
});

export default router;
