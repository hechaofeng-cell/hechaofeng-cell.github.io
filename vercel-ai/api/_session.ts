import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';
import type { VercelRequest, VercelResponse } from './_shared.js';

const cookie = '__Host-myweb';
const lifetime = 8 * 3600;
const origin = 'https://02123456.xyz';

function key() {
  const secret = process.env.STUDIO_SESSION_SECRET || process.env.AI_API_KEY;
  if (!secret || secret.length < 24) throw new Error('Missing session key material');
  return Buffer.from(hkdfSync('sha256', secret, origin, 'myweb:studio:cookie:v1', 32));
}

export function studioOrigin(req: VercelRequest) {
  return req.headers.origin === origin;
}

export function writeSession(res: VercelResponse, token: string) {
  let value = '';
  if (token) {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key(), iv);
    const data = JSON.stringify({ token, expires: Date.now() + lifetime * 1000 });
    value = Buffer.concat([iv, cipher.update(data), cipher.final(), cipher.getAuthTag()]).toString(
      'base64url',
    );
  }
  res.setHeader(
    'Set-Cookie',
    cookie + '=' + value + '; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=' + (token ? lifetime : 0),
  );
}

export function readSession(req: VercelRequest): string {
  if (!studioOrigin(req) || typeof req.headers.cookie !== 'string') return '';
  const raw = req.headers.cookie.split(/;\s*/).find((part) => part.startsWith(cookie + '='));
  if (!raw) return '';
  try {
    const data = Buffer.from(raw.slice(cookie.length + 1), 'base64url');
    const decipher = createDecipheriv('aes-256-gcm', key(), data.subarray(0, 12));
    decipher.setAuthTag(data.subarray(-16));
    const session = JSON.parse(
      Buffer.concat([decipher.update(data.subarray(12, -16)), decipher.final()]).toString(),
    );
    return session.expires > Date.now() ? session.token : '';
  } catch {
    return '';
  }
}
