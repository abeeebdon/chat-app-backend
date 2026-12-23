import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { CurrentViewer } from '../common/session/current-viewer.decorator.js';
import { SessionGuard } from '../common/session/session.guard.js';
import { SuperAdminGuard } from '../common/roles/super-admin.guard.js';
import type { Viewer } from '../common/data/dto.js';
import { ZodValidationPipe } from '../common/validation/zod-validation.pipe.js';
import {
  addSuperAdminSchema,
  assignRoleSchema,
  type AddSuperAdminInput,
  type AssignRoleInput,
} from './admin.schemas.js';
import { AdminService } from './admin.service.js';

/**
 * AdminController - super admin console (`/admin`): app-wide stats, room/account
 * management, super-admin creation and structural role changes.
 * Every route requires an authenticated account with role `superadmin`.
 */
@Controller('admin')
@UseGuards(SessionGuard, SuperAdminGuard)
export class AdminController {
  constructor(private readonly adminService: AdminService) {}

  /** GET /api/admin/overview - total rooms/channels/questions/answers/accounts and role counts. */
  @Get('overview')
  overview() {
    return this.adminService.getOverview();
  }

  /** GET /api/admin/rooms - all rooms with channel/question/answer counts; ?q= searches name/description/channels. */
  @Get('rooms')
  rooms(@CurrentViewer() viewer: Viewer, @Query('q') query?: string) {
    return this.adminService.getRooms(viewer, query);
  }

  /** DELETE /api/admin/rooms/:roomId - deletes any room and cascades its channels/questions/answers. */
  @Delete('rooms/:roomId')
  @HttpCode(204)
  deleteRoom(@Param('roomId') roomId: string) {
    return this.adminService.deleteRoom(roomId);
  }

  /** GET /api/admin/questions - latest questions across all rooms (?limit=6 by default, max 100). */
  @Get('questions')
  questions(@Query('limit') limit?: string) {
    return this.adminService.getQuestions(limit);
  }

  /** GET /api/admin/accounts - all known accounts with role and room/admin counts; ?q= filters by email. */
  @Get('accounts')
  accounts(@Query('q') query?: string) {
    return this.adminService.getAccounts(query);
  }

  /** POST /api/admin/super-admins - promotes (or creates) an account to superadmin (409 if already one). */
  @Post('super-admins')
  addSuperAdmin(
    @Body(new ZodValidationPipe(addSuperAdminSchema)) body: AddSuperAdminInput,
  ) {
    return this.adminService.addSuperAdmin(body);
  }

  /** PATCH /api/admin/accounts/:email/role - sets role to member/superadmin; blocks self-demotion (403). */
  @Patch('accounts/:email/role')
  assignRole(
    @CurrentViewer() viewer: Viewer,
    @Param('email') email: string,
    @Body(new ZodValidationPipe(assignRoleSchema)) body: AssignRoleInput,
  ) {
    return this.adminService.assignRole(viewer, email, body);
  }
}
