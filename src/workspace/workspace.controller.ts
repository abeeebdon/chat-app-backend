import { Controller, Get, UseGuards } from '@nestjs/common';
import { CurrentViewer } from '../common/session/current-viewer.decorator.js';
import { SessionGuard } from '../common/session/session.guard.js';
import type { Viewer } from '../common/data/dto.js';
import { WorkspaceService } from './workspace.service.js';

/**
 * WorkspaceController - first data call after login: returns the viewer's rooms,
 * discoverable rooms and workspace stats. Requires an authenticated session.
 */
@Controller('workspace')
@UseGuards(SessionGuard)
export class WorkspaceController {
  constructor(private readonly workspaceService: WorkspaceService) {}

  /** GET /api/workspace - { viewer, rooms, discoverableRooms, stats }. */
  @Get()
  getWorkspace(@CurrentViewer() viewer: Viewer) {
    return this.workspaceService.getWorkspace(viewer);
  }
}
