import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Request, Response } from 'express';
import type { Viewer } from '../data/dto.js';
import type { StructuralRole } from '../data/models.js';

export const SESSION_COOKIE = 'stormme_session';
export const SESSION_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

const DEV_SECRET = 'stormme-dev-session-secret';

interface SessionPayload {
  email: string;
  role: StructuralRole;
  expiresAt: number;
}

@Injectable()
export class SessionService {
  private readonly secret: string;

  constructor(config: ConfigService) {
    this.secret = config.get<string>('AUTH_SECRET') || DEV_SECRET;
  }

  sign(viewer: Viewer): string {
    const payload = Buffer.from(
      JSON.stringify({
        email: viewer.email,
        role: viewer.role,
        expiresAt: Date.now() + SESSION_MAX_AGE_MS,
      } satisfies SessionPayload),
    ).toString('base64url');
    const signature = createHmac('sha256', this.secret)
      .update(payload)
      .digest('base64url');
    return `${payload}.${signature}`;
  }

  verify(token: string | undefined | null): Viewer | null {
    if (!token) return null;
    const separator = token.indexOf('.');
    if (separator <= 0 || separator === token.length - 1) return null;

    const payload = token.slice(0, separator);
    const signature = token.slice(separator + 1);
    const expected = createHmac('sha256', this.secret)
      .update(payload)
      .digest('base64url');
    const providedBuffer = Buffer.from(signature);
    const expectedBuffer = Buffer.from(expected);
    if (
      providedBuffer.length !== expectedBuffer.length ||
      !timingSafeEqual(providedBuffer, expectedBuffer)
    ) {
      return null;
    }

    try {
      const data = JSON.parse(
        Buffer.from(payload, 'base64url').toString('utf8'),
      ) as Partial<SessionPayload>;
      if (
        typeof data.email !== 'string' ||
        (data.role !== 'member' && data.role !== 'superadmin') ||
        typeof data.expiresAt !== 'number' ||
        data.expiresAt <= Date.now()
      ) {
        return null;
      }
      return { email: data.email, role: data.role };
    } catch {
      return null;
    }
  }

  readBearerToken(req: Request): string | null {
    const raw = req.headers?.authorization;
    const value = Array.isArray(raw) ? raw[0] : raw;
    if (typeof value !== 'string') return null;
    const match = /^Bearer\s+(.+)$/i.exec(value.trim());
    return match ? match[1].trim() : null;
  }

  readCookieToken(req: Request): string | null {
    const cookies = (req as Request & { cookies?: Record<string, unknown> })
      .cookies;
    const token = cookies?.[SESSION_COOKIE];
    return typeof token === 'string' ? token : null;
  }

  readViewer(req: Request): Viewer | null {
    return this.verify(this.readCookieToken(req));
  }

  setCookie(res: Response, viewer: Viewer): void {
    res.cookie(SESSION_COOKIE, this.sign(viewer), {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: SESSION_MAX_AGE_MS,
    });
  }

  clearCookie(res: Response): void {
    res.clearCookie(SESSION_COOKIE, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
    });
  }
}
