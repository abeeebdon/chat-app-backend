import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import type { Viewer } from '../data/dto.js';
import { SessionService } from './session.service.js';
import { ViewerService } from './viewer.service.js';

export type ViewerRequest = Request & { viewer?: Viewer };

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    private readonly session: SessionService,
    private readonly viewers: ViewerService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<ViewerRequest>();
    const hasCredentials =
      this.session.readBearerToken(request) !== null ||
      this.session.readCookieToken(request) !== null;
    if (!hasCredentials) {
      throw new UnauthorizedException('Please sign in to continue.');
    }

    // Verifies either the Authorization Bearer token (Supabase access token or
    // signed session token) or the cookie, then reloads the current account
    // (role, verification state) from the database.
    const viewer = await this.viewers.resolveFromRequest(request);
    if (!viewer) {
      throw new UnauthorizedException('Your session is no longer valid.');
    }

    request.viewer = viewer;
    return true;
  }
}
