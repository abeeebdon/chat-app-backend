import { createHash, randomBytes, randomInt } from 'node:crypto';

const ALPHANUMERIC = 'abcdefghijklmnopqrstuvwxyz0123456789';

export function slugify(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-');
}

export function randomCode(length = 8): string {
  let code = '';
  for (let index = 0; index < length; index += 1) {
    code += ALPHANUMERIC[randomInt(ALPHANUMERIC.length)];
  }
  return code;
}

export function shortId(prefix: string): string {
  return `${prefix}-${randomBytes(6).toString('hex')}`;
}

export function generateOtpCode(): string {
  return randomInt(0, 1_000_000).toString().padStart(6, '0');
}

export function hashOtpCode(code: string): string {
  return createHash('sha256').update(code).digest('hex');
}
