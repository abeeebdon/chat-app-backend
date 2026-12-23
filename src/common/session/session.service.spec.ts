import type { ConfigService } from '@nestjs/config';
import { SESSION_MAX_AGE_MS, SessionService } from './session.service.js';

function createService(secret = 'test-session-secret'): SessionService {
  const config = { get: () => secret } as unknown as ConfigService;
  return new SessionService(config);
}

describe('SessionService', () => {
  it('signs a viewer using the stormme_session token format and verifies it', () => {
    const service = createService();
    const token = service.sign({ email: 'member@stormme.app', role: 'member' });
    const [payload, signature] = token.split('.');

    expect(
      JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')),
    ).toMatchObject({
      email: 'member@stormme.app',
      role: 'member',
    });
    expect(signature).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(service.verify(token)).toEqual({
      email: 'member@stormme.app',
      role: 'member',
    });
  });

  it('rejects a tampered payload', () => {
    const service = createService();
    const [, signature] = service
      .sign({ email: 'member@stormme.app', role: 'member' })
      .split('.');
    const forgedPayload = Buffer.from(
      JSON.stringify({
        email: 'member@stormme.app',
        role: 'superadmin',
        expiresAt: Date.now() + SESSION_MAX_AGE_MS,
      }),
    ).toString('base64url');

    expect(service.verify(`${forgedPayload}.${signature}`)).toBeNull();
  });

  it('rejects a token signed with another secret', () => {
    const signer = createService('first-secret');
    const verifier = createService('second-secret');
    expect(
      verifier.verify(signer.sign({ email: 'a@b.com', role: 'member' })),
    ).toBeNull();
  });

  it('rejects an expired token', () => {
    const service = createService();
    const token = service.sign({ email: 'a@b.com', role: 'member' });
    const now = Date.now();
    vi.spyOn(Date, 'now').mockReturnValue(now + SESSION_MAX_AGE_MS + 1_000);
    expect(service.verify(token)).toBeNull();
    vi.restoreAllMocks();
  });
});
