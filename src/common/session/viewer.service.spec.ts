import { Test, TestingModule } from '@nestjs/testing';
import type { Request } from 'express';
import { SupabaseService } from '../../supabase/supabase.service.js';
import { DataService } from '../data/data.service.js';
import type { AccountRow } from '../data/models.js';
import { SessionService } from './session.service.js';
import { ViewerService } from './viewer.service.js';

const getUser = vi.fn();
const findAccount = vi.fn();
const insertSingle = vi.fn();
const updateSingle = vi.fn();
const readBearerToken = vi.fn();
const readViewer = vi.fn();
const verify = vi.fn();

function account(overrides: Partial<AccountRow> = {}): AccountRow {
  return {
    email: 'jane@example.com',
    name: 'Jane',
    role: 'member',
    email_verified: true,
    created_at: new Date().toISOString(),
    ...overrides,
  };
}

describe('ViewerService', () => {
  let service: ViewerService;

  beforeEach(async () => {
    vi.resetAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ViewerService,
        {
          provide: SupabaseService,
          useValue: { getAuthClient: () => ({ auth: { getUser } }) },
        },
        {
          provide: DataService,
          useValue: {
            findAccount,
            client: {
              from: () => ({
                insert: () => ({ select: () => ({ single: insertSingle }) }),
                update: () => ({
                  eq: () => ({ select: () => ({ single: updateSingle }) }),
                }),
              }),
            },
          },
        },
        {
          provide: SessionService,
          useValue: { readBearerToken, readViewer, verify },
        },
      ],
    }).compile();

    service = module.get<ViewerService>(ViewerService);
  });

  const request = { headers: {} } as Request;

  it('verifies a Supabase access token from the Authorization header', async () => {
    readBearerToken.mockReturnValue('supabase-access-token');
    verify.mockReturnValue(null);
    getUser.mockResolvedValue({
      data: {
        user: {
          email: 'jane@example.com',
          email_confirmed_at: new Date().toISOString(),
          user_metadata: { name: 'Jane' },
        },
      },
      error: null,
    });
    findAccount.mockResolvedValue(account());
    readViewer.mockReturnValue(null);

    await expect(service.resolveFromRequest(request)).resolves.toEqual({
      email: 'jane@example.com',
      role: 'member',
    });
    expect(getUser).toHaveBeenCalledWith('supabase-access-token');
  });

  it('marks an existing local account verified when Supabase confirms it', async () => {
    readBearerToken.mockReturnValue('supabase-access-token');
    verify.mockReturnValue(null);
    getUser.mockResolvedValue({
      data: {
        user: {
          email: 'jane@example.com',
          email_confirmed_at: new Date().toISOString(),
          user_metadata: {},
        },
      },
      error: null,
    });
    findAccount.mockResolvedValue(account({ email_verified: false }));
    updateSingle.mockResolvedValue({
      data: account({ email_verified: true }),
      error: null,
    });

    await expect(service.resolveFromRequest(request)).resolves.toEqual({
      email: 'jane@example.com',
      role: 'member',
    });
    expect(updateSingle).toHaveBeenCalled();
  });

  it('accepts the signed stormme_session token in the Authorization header', async () => {
    readBearerToken.mockReturnValue('signed-session-token');
    verify.mockReturnValue({ email: 'jane@example.com', role: 'superadmin' });
    findAccount.mockResolvedValue(account({ role: 'superadmin' }));

    await expect(service.resolveFromRequest(request)).resolves.toEqual({
      email: 'jane@example.com',
      role: 'superadmin',
    });
    expect(getUser).not.toHaveBeenCalled();
  });

  it('returns null for an invalid Supabase token', async () => {
    readBearerToken.mockReturnValue('bad-token');
    verify.mockReturnValue(null);
    getUser.mockResolvedValue({
      data: { user: null },
      error: { status: 403, message: 'invalid JWT' },
    });

    await expect(service.resolveFromRequest(request)).resolves.toBeNull();
  });

  it('falls back to the stormme_session cookie', async () => {
    readBearerToken.mockReturnValue(null);
    readViewer.mockReturnValue({ email: 'jane@example.com', role: 'member' });
    findAccount.mockResolvedValue(account());

    await expect(service.resolveFromRequest(request)).resolves.toEqual({
      email: 'jane@example.com',
      role: 'member',
    });
  });
});
