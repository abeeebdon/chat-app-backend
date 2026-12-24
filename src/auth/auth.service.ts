import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import type { User } from '@supabase/supabase-js';
import type { Request } from 'express';
import { DataService } from '../common/data/data.service.js';
import type { LoginResp, Viewer } from '../common/data/dto.js';
import type { AccountRow } from '../common/data/models.js';
import { ViewerService } from '../common/session/viewer.service.js';
import { nameFromEmail, normalizeEmail } from '../common/utils/format.js';
import { SupabaseService } from '../supabase/supabase.service.js';
import type {
  EmailOnlyInput,
  LoginInput,
  RegisterInput,
  ResetPasswordInput,
  VerifyOtpInput,
} from './auth.schemas.js';

const INVALID_CODE = 'That code is invalid or has expired.';
const UNAVAILABLE =
  'Authentication service unavailable right now. Please try again.';

export type RegisterResult =
  { otpRequired: true } | { otpRequired: false; viewer: Viewer };

interface AuthLikeError {
  code?: string;
  status?: number;
  message?: string;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly data: DataService,
    private readonly viewers: ViewerService,
    private readonly supabase: SupabaseService,
  ) {}

  async register(input: RegisterInput) {
    const { data, error } = await this.supabase.getAuthClient().auth.signUp({
      email: input.email,
      password: input.password,
      options: {
        data: { name: input.name },
        emailRedirectTo: input.emailRedirectTo ?? '',
      },
    });
    if (error) throw new Error(error.message);
    return {
      message: 'Registered successfully',
      data: { email: data.user?.email },
    };
  }

  async verifyOtp(input: VerifyOtpInput): Promise<Viewer> {
    const { data, error } = await this.supabase.getAuthClient().auth.verifyOtp({
      email: input.email,
      token: input.code,
      type: 'signup',
    });
    if (error || !data.user) {
      if (error && (!error.status || error.status >= 500)) {
        throw new ServiceUnavailableException(UNAVAILABLE);
      }
      throw new BadRequestException(INVALID_CODE);
    }

    const account = await this.syncLocalAccount(
      input.email,
      this.displayName(data.user, input.email),
      true,
    );
    return this.toViewer(account);
  }

  async login(input: LoginInput): Promise<LoginResp> {
    const { data, error } = await this.supabase
      .getAuthClient()
      .auth.signInWithPassword({
        email: input.email,
        password: input.password,
      });
    if (error || !data.user) {
      if (error?.code === 'email_not_confirmed') {
        throw new ForbiddenException(
          'Please verify your email before signing in.',
        );
      }
      if (error && (!error.status || error.status >= 500)) {
        throw new ServiceUnavailableException(UNAVAILABLE);
      }
      throw new UnauthorizedException('Invalid email or password.');
    }
    const account = await this.syncLocalAccount(
      input.email,
      this.displayName(data.user, input.email),
      Boolean(data.user.email_confirmed_at),
    );

    return {
      data: account,
      accessToken: data.session.access_token,
      refreshToken: data.session.refresh_token,
    };
  }

  async resendOtp(input: EmailOnlyInput): Promise<{ ok: true }> {
    await this.resendSignupEmail(input.email);
    return { ok: true };
  }

  async forgotPassword(input: EmailOnlyInput): Promise<{ ok: true }> {
    const { error } = await this.supabase
      .getAuthClient()
      .auth.resetPasswordForEmail(input.email);
    if (error && (!error.status || error.status >= 500)) {
      throw new ServiceUnavailableException(UNAVAILABLE);
    }
    return { ok: true };
  }

  async resetPassword(input: ResetPasswordInput): Promise<{ ok: true }> {
    const { data, error } = await this.supabase.getAuthClient().auth.verifyOtp({
      email: input.email,
      token: input.code,
      type: 'recovery',
    });
    if (error || !data.user) {
      if (error && (!error.status || error.status >= 500)) {
        throw new ServiceUnavailableException(UNAVAILABLE);
      }
      throw new BadRequestException(INVALID_CODE);
    }

    const { error: updateError } = await this.supabase
      .getClient()
      .auth.admin.updateUserById(data.user.id, { password: input.password });
    if (updateError) {
      throw mapAuthError(
        updateError,
        'Unable to reset the password right now.',
      );
    }
    return { ok: true };
  }

  async resolveViewer(req: Request): Promise<Viewer | null> {
    return this.viewers.resolveFromRequest(req);
  }

  private toViewer(account: AccountRow): Viewer {
    return { email: account.email, role: account.role };
  }

  private displayName(user: User, fallbackEmail: string): string {
    const metadata = user.user_metadata as { name?: unknown } | undefined;
    const name = metadata?.name;
    return typeof name === 'string' && name.trim().length > 0
      ? name.trim()
      : nameFromEmail(fallbackEmail);
  }

  private async resendSignupEmail(email: string): Promise<void> {
    const { error } = await this.supabase
      .getAuthClient()
      .auth.resend({ type: 'signup', email });
    if (error && (!error.status || error.status >= 500)) {
      throw new ServiceUnavailableException(UNAVAILABLE);
    }
  }

  /**
   * Keeps the app's `accounts` row (profile + structural role, used by room
   * FKs) in sync with the Supabase Auth user. Credentials live in Supabase Auth.
   */
  private async syncLocalAccount(
    email: string,
    name: string,
    verified: boolean,
  ): Promise<AccountRow> {
    const normalized = normalizeEmail(email);
    const existing = await this.data.findAccount(normalized);
    if (!existing) {
      const { data, error } = await this.data.client
        .from('accounts')
        .insert({
          email: normalized,
          name: name,
          role: 'member',
          email_verified: verified,
        })
        .select('*')
        .single();
      if (error || !data) {
        throw new ServiceUnavailableException(
          'Unable to create the account right now.',
        );
      }
      return data as AccountRow;
    }

    const changes: { name?: string; email_verified?: boolean } = {};
    if (!existing.email_verified && name) changes.name = name;
    if (verified && !existing.email_verified) changes.email_verified = true;
    if (Object.keys(changes).length === 0) return existing;

    const { data, error } = await this.data.client
      .from('accounts')
      .update(changes)
      .eq('email', normalized)
      .select('*')
      .single();
    if (error || !data) {
      throw new ServiceUnavailableException(
        'Unable to update the account right now.',
      );
    }
    return data as AccountRow;
  }
}

function mapAuthError(error: AuthLikeError, fallback: string): Error {
  if (!error.status || error.status >= 500) {
    return new ServiceUnavailableException(fallback);
  }
  return new BadRequestException(error.message ?? fallback);
}
