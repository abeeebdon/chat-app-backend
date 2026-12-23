import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { ViewerRequest } from '../session/session.guard.js';

@Injectable()
export class SuperAdminGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<ViewerRequest>();
    if (!request.viewer) {
      throw new UnauthorizedException('Please sign in to continue.');
    }
    if (request.viewer.role !== 'superadmin') {
      throw new ForbiddenException('You need super admin access to do that.');
    }
    return true;
  }
}
