import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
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
  addMemberSchema,
  createRoomSchema,
  joinInviteSchema,
  joinRoomSchema,
  type AddMemberInput,
  type CreateRoomInput,
  type JoinInviteInput,
  type JoinRoomInput,
} from './rooms.schemas.js';
import { RoomsService } from './rooms.service.js';

/**
 * RoomsController - room discovery, creation, joining, membership and room-admin management.
 * Every route requires an authenticated session (cookie or Authorization: Bearer token).
 */
@Controller()
@UseGuards(SessionGuard)
export class RoomsController {
  constructor(private readonly roomsService: RoomsService) {}

  /** GET /api/rooms/discoverable - rooms the viewer is not a member of; ?q= searches name/description/channels. */
  @Get('rooms/discoverable')
  discoverable(@CurrentViewer() viewer: Viewer, @Query('q') query?: string) {
    return this.roomsService.listDiscoverable(viewer, query);
  }

  /** GET /api/rooms - all rooms the signed-in member belongs to. */
  @Get('rooms')
  list(@CurrentViewer() viewer: Viewer) {
    return this.roomsService.listMyRooms(viewer);
  }

  /** POST /api/rooms - creates a room and adds the creator to it as member + room admin. */
  @Post('rooms')
  create(
    @CurrentViewer() viewer: Viewer,
    @Body(new ZodValidationPipe(createRoomSchema)) body: CreateRoomInput,
  ) {
    return this.roomsService.createRoom(viewer, body);
  }

  /** POST /api/rooms/join - joins a room by id (adds the room to the user's rooms; idempotent). */
  @Post('rooms/join')
  @HttpCode(200)
  join(
    @CurrentViewer() viewer: Viewer,
    @Body(new ZodValidationPipe(joinRoomSchema)) body: JoinRoomInput,
  ) {
    return this.roomsService.join(viewer, body);
  }

  /** POST /api/rooms/join-invite - joins a room using its invite code. */
  @Post('rooms/join-invite')
  @HttpCode(200)
  joinByInvite(
    @CurrentViewer() viewer: Viewer,
    @Body(new ZodValidationPipe(joinInviteSchema)) body: JoinInviteInput,
  ) {
    return this.roomsService.joinByInvite(viewer, body);
  }

  /** GET /api/rooms/:roomId - one room with its channels/members (room member or super admin). */
  @Get('rooms/:roomId')
  getOne(@CurrentViewer() viewer: Viewer, @Param('roomId') roomId: string) {
    return this.roomsService.getRoom(viewer, roomId);
  }

  /** DELETE /api/rooms/:roomId - deletes a room and cascades its channels/questions/answers (super admin only). */
  @Delete('rooms/:roomId')
  @HttpCode(204)
  @UseGuards(SuperAdminGuard)
  remove(@Param('roomId') roomId: string) {
    return this.roomsService.deleteRoom(roomId);
  }

  /** GET /api/rooms/:roomId/members - lists room members with name, initials and room-admin flag. */
  @Get('rooms/:roomId/members')
  members(@CurrentViewer() viewer: Viewer, @Param('roomId') roomId: string) {
    return this.roomsService.listMembers(viewer, roomId);
  }

  /** POST /api/rooms/:roomId/members - adds a member by email (room admin only; 409 if already a member). */
  @Post('rooms/:roomId/members')
  addMember(
    @CurrentViewer() viewer: Viewer,
    @Param('roomId') roomId: string,
    @Body(new ZodValidationPipe(addMemberSchema)) body: AddMemberInput,
  ) {
    return this.roomsService.addMember(viewer, roomId, body);
  }

  /** DELETE /api/rooms/:roomId/members/:email - removes a member (room admin only; last admin protected). */
  @Delete('rooms/:roomId/members/:email')
  @HttpCode(204)
  removeMember(
    @CurrentViewer() viewer: Viewer,
    @Param('roomId') roomId: string,
    @Param('email') email: string,
  ) {
    return this.roomsService.removeMember(viewer, roomId, email);
  }

  /** POST /api/rooms/:roomId/admins - promotes an existing room member to room admin. */
  @Post('rooms/:roomId/admins')
  @HttpCode(200)
  promoteAdmin(
    @CurrentViewer() viewer: Viewer,
    @Param('roomId') roomId: string,
    @Body(new ZodValidationPipe(addMemberSchema)) body: AddMemberInput,
  ) {
    return this.roomsService.promoteAdmin(viewer, roomId, body);
  }

  /** DELETE /api/rooms/:roomId/admins/:email - demotes a room admin to member (never the last admin). */
  @Delete('rooms/:roomId/admins/:email')
  @HttpCode(204)
  demoteAdmin(
    @CurrentViewer() viewer: Viewer,
    @Param('roomId') roomId: string,
    @Param('email') email: string,
  ) {
    return this.roomsService.demoteAdmin(viewer, roomId, email);
  }

  /** GET /api/invites/:inviteCode - resolves an invite code to its room. */
  @Get('invites/:inviteCode')
  invite(
    @CurrentViewer() viewer: Viewer,
    @Param('inviteCode') inviteCode: string,
  ) {
    return this.roomsService.getInvite(viewer, inviteCode);
  }
}
