import crypto from 'crypto';
import path from 'path';

const ephemeralJwtSecret = crypto.randomBytes(32).toString('hex');

export const config = {
  port: Number(process.env.PORT || 3000),
  dataDir: path.resolve(process.cwd(), process.env.DATA_DIR || './data'),
  jwtSecret: process.env.JWT_SECRET && process.env.JWT_SECRET.trim().length >= 16
    ? process.env.JWT_SECRET.trim()
    : ephemeralJwtSecret,
  jwtExpiresIn: '12h' as const,
  maxUploadBytes: 10 * 1024 * 1024, // 10 MB
  allowedMimeTypes: new Set([
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'text/plain',
    'text/csv',
    'application/csv',
    'text/markdown',
  ]),
  allowedExtensions: new Set(['.pdf', '.docx', '.txt', '.csv', '.md']),
  defaultModel: 'gemini-4-hydrogen',
  embeddingModel: 'gemini-embedding-2',
};
