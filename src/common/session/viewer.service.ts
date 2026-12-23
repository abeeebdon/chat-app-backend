import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import type { Request } from 'express';
import { SupabaseService } from '../../supabase/supabase.service.js';
import { DataService } from '../data/data.service.js';
import type { Viewer } from '../data/dto.js';
import type { AccountRow } from '../data/models.js';
import { nameFromEmail, normalizeEmail } from '../utils/format.js';
import { SessionService } from './session.service.js';

const VERIFY_UNAVAILABLE =
  'Unable to verify your session right now. Please try again.';

@Injectable()
export class ViewerService {
  constructor(
    private readonly session: SessionService,
    private readonly data: DataService,
    private readonly supabase: SupabaseService,
  ) {}

  /**
   * Resolves the current viewer from either:
   * - `Authorization: Bearer <token>` where token is a Supabase Auth access
   *   token (JWT) or the signed `stormme_session` token, or
   * - the `stormme_session` cookie.
   */
  async resolveFromRequest(req: Request): Promise<Viewer | null> {
    const bearer = this.session.readBearerToken(req);
    if (bearer) {
      const signedViewer = this.session.verify(bearer);
      if (signedViewer) {
        return this.viewerFromAccount(signedViewer.email);
      }
      return this.viewerFromSupabaseToken(bearer);
    }

    const cookieViewer = this.session.readViewer(req);
    if (cookieViewer) {
      return this.viewerFromAccount(cookieViewer.email);
    }
    return null;
  }

  private async viewerFromAccount(email: string): Promise<Viewer | null> {
    const account = await this.data.findAccount(email);
    if (!account || !account.email_verified) return null;
    return { email: account.email, role: account.role };
  }

  private async viewerFromSupabaseToken(token: string): Promise<Viewer | null> {
    const { data, error } = await this.supabase
      .getAuthClient()
      .auth.getUser(token);
    if (error) {
      if (!error.status || error.status >= 500) {
        throw new ServiceUnavailableException(VERIFY_UNAVAILABLE);
      }
      return null;
    }

    const user = data.user;
    if (!user?.email) return null;

    const email = normalizeEmail(user.email);
    const account = await this.syncAccount(
      user.user_metadata,
      email,
      Boolean(user.email_confirmed_at),
    );
    if (!account.email_verified) return null;
    return { email: account.email, role: account.role };
  }

  private async syncAccount(
    userMetadata: unknown,
    email: string,
    confirmed: boolean,
  ): Promise<AccountRow> {
    const existing = await this.data.findAccount(email);
    if (!existing) {
      const metadata = userMetadata as { name?: unknown } | undefined;
      const name =
        typeof metadata?.name === 'string' && metadata.name.trim().length > 0
          ? metadata.name.trim()
          : nameFromEmail(email);
      const { data, error } = await this.data.client
        .from('accounts')
        .insert({
          email,
          name,
          role: 'member',
          email_verified: confirmed,
        })
        .select('*')
        .single();
      if (error || !data) {
        throw new ServiceUnavailableException(VERIFY_UNAVAILABLE);
      }
      return data as AccountRow;
    }

    if (confirmed && !existing.email_verified) {
      const { data, error } = await this.data.client
        .from('accounts')
        .update({ email_verified: true })
        .eq('email', email)
        .select('*')
        .single();
      if (error || !data) {
        throw new ServiceUnavailableException(VERIFY_UNAVAILABLE);
      }
      return data as AccountRow;
    }

    return existing;
  }
}
