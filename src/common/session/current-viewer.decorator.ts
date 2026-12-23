import {
  createParamDecorator,
  ExecutionContext,
  UnauthorizedException,
} from '@nestjs/common';
import type { Viewer } from '../data/dto.js';
import type { ViewerRequest } from './session.guard.js';

export const CurrentViewer = createParamDecorator(
  (_data: unknown, context: ExecutionContext): Viewer => {
    const request = context.switchToHttp().getRequest<ViewerRequest>();
    if (!request.viewer) {
      throw new UnauthorizedException('Please sign in to continue.');
    }
    return request.viewer;
  },
);
