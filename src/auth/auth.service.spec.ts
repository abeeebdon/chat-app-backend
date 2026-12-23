import {
  BadRequestException,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { DataService } from '../common/data/data.service.js';
import type { AccountRow } from '../common/data/models.js';
import { ViewerService } from '../common/session/viewer.service.js';
import { SupabaseService } from '../supabase/supabase.service.js';
import { AuthService } from './auth.service.js';

const signUp = vi.fn();
const verifyOtp = vi.fn();
const signInWithPassword = vi.fn();
const resend = vi.fn();
const resetPasswordForEmail = vi.fn();
const updateUserById = vi.fn();
const findAccount = vi.fn();
const insertSingle = vi.fn();
const updateSingle = vi.fn();
const resolveFromRequest = vi.fn();

function baseAccount(overrides: Partial<AccountRow> = {}): AccountRow {
  return {
    email: 'jane@example.com',
    name: 'Jane',
    role: 'member',
    email_verified: false,
    created_at: new Date().toISOString(),
    ...overrides,
  };
}

describe('AuthService (Supabase Auth)', () => {
  let service: AuthService;

  beforeEach(async () => {
    vi.resetAllMocks();

    const supabase = {
      getAuthClient: () => ({
        auth: {
          signUp,
          verifyOtp,
          signInWithPassword,
          resend,
          resetPasswordForEmail,
        },
      }),
      getClient: () => ({ auth: { admin: { updateUserById } } }),
    };

    const data = {
      findAccount,
      client: {
        from: () => ({
          insert: () => ({ select: () => ({ single: insertSingle }) }),
          update: () => ({
            eq: () => ({ select: () => ({ single: updateSingle }) }),
          }),
        }),
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: SupabaseService, useValue: supabase },
        { provide: DataService, useValue: data },
        { provide: ViewerService, useValue: { resolveFromRequest } },
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);
  });

  describe('register', () => {
    const input = {
      name: 'Jane',
      email: 'jane@example.com',
      password: 'password123',
    };

    it('signs the user up in Supabase Auth', async () => {
      signUp.mockResolvedValue({
        data: { user: { email: 'jane@example.com' }, session: null },
        error: null,
      });

      await expect(service.register(input)).resolves.toEqual({
        message: 'Registered successfully',
        data: { email: 'jane@example.com' },
      });
      expect(signUp).toHaveBeenCalledWith({
        email: 'jane@example.com',
        password: 'password123',
        options: { data: { name: 'Jane' } },
      });
    });

    it('throws when Supabase rejects the sign-up', async () => {
      signUp.mockResolvedValue({
        data: { user: null, session: null },
        error: { status: 422, message: 'User already registered' },
      });

      await expect(service.register(input)).rejects.toThrow(
        'User already registered',
      );
    });
  });

  describe('verifyOtp', () => {
    it('verifies the signup code and marks the local account verified', async () => {
      verifyOtp.mockResolvedValue({
        data: {
          user: {
            identities: [{ id: 'identity' }],
            user_metadata: { name: 'Jane' },
            email_confirmed_at: new Date().toISOString(),
          },
        },
        error: null,
      });
      findAccount.mockResolvedValue(baseAccount());
      updateSingle.mockResolvedValue({
        data: baseAccount({ email_verified: true }),
        error: null,
      });

      await expect(
        service.verifyOtp({ email: 'jane@example.com', code: '123456' }),
      ).resolves.toEqual({ email: 'jane@example.com', role: 'member' });
      expect(verifyOtp).toHaveBeenCalledWith({
        email: 'jane@example.com',
        token: '123456',
        type: 'signup',
      });
      expect(updateSingle).toHaveBeenCalled();
    });

    it('answers 400 for an invalid or expired code', async () => {
      verifyOtp.mockResolvedValue({
        data: { user: null },
        error: { status: 403, message: 'Token has expired or is invalid' },
      });

      await expect(
        service.verifyOtp({ email: 'jane@example.com', code: '000000' }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('login', () => {
    const input = { email: 'jane@example.com', password: 'password123' };

    it('returns the local account with the Supabase tokens', async () => {
      const account = baseAccount({ email_verified: true });
      signInWithPassword.mockResolvedValue({
        data: {
          user: {
            user_metadata: { name: 'Jane' },
            email_confirmed_at: new Date().toISOString(),
          },
          session: {
            access_token: 'access-token',
            refresh_token: 'refresh-token',
            expires_in: 3600,
          },
        },
        error: null,
      });
      findAccount.mockResolvedValue(account);

      await expect(service.login(input)).resolves.toEqual({
        data: account,
        accessToken: 'access-token',
        refreshToken: 'refresh-token',
      });
      expect(signInWithPassword).toHaveBeenCalledWith(input);
    });

    it('answers 401 for invalid credentials', async () => {
      signInWithPassword.mockResolvedValue({
        data: { user: null, session: null },
        error: { code: 'invalid_credentials', status: 400 },
      });

      await expect(service.login(input)).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
    });

    it('answers 403 when Supabase reports an unconfirmed email', async () => {
      signInWithPassword.mockResolvedValue({
        data: { user: null, session: null },
        error: { code: 'email_not_confirmed', status: 400 },
      });

      await expect(service.login(input)).rejects.toBeInstanceOf(
        ForbiddenException,
      );
    });
  });

  describe('resolveViewer', () => {
    it('delegates to ViewerService (header or cookie)', async () => {
      resolveFromRequest.mockResolvedValue({
        email: 'jane@example.com',
        role: 'member',
      });
      const request = {} as never;

      await expect(service.resolveViewer(request)).resolves.toEqual({
        email: 'jane@example.com',
        role: 'member',
      });
    });
  });

  describe('resetPassword', () => {
    it('verifies the recovery code and updates the password via Supabase admin', async () => {
      verifyOtp.mockResolvedValue({
        data: { user: { id: 'supabase-user-id' } },
        error: null,
      });
      updateUserById.mockResolvedValue({
        data: { user: { id: 'supabase-user-id' } },
        error: null,
      });

      await expect(
        service.resetPassword({
          email: 'jane@example.com',
          code: '123456',
          password: 'newpassword123',
        }),
      ).resolves.toEqual({ ok: true });
      expect(verifyOtp).toHaveBeenCalledWith({
        email: 'jane@example.com',
        token: '123456',
        type: 'recovery',
      });
      expect(updateUserById).toHaveBeenCalledWith('supabase-user-id', {
        password: 'newpassword123',
      });
    });

    it('answers 400 for an invalid recovery code', async () => {
      verifyOtp.mockResolvedValue({
        data: { user: null },
        error: { status: 403, message: 'invalid token' },
      });

      await expect(
        service.resetPassword({
          email: 'jane@example.com',
          code: '000000',
          password: 'newpassword123',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });
});
