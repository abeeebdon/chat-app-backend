import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { CurrentViewer } from '../common/session/current-viewer.decorator.js';
import { SessionGuard } from '../common/session/session.guard.js';
import type { Viewer } from '../common/data/dto.js';
import { ZodValidationPipe } from '../common/validation/zod-validation.pipe.js';
import {
  createChannelSchema,
  updateChannelSchema,
  type CreateChannelInput,
  type UpdateChannelInput,
} from './channels.schemas.js';
import { ChannelsService } from './channels.service.js';

/**
 * ChannelsController - channels inside a room (list/create/update/delete/read).
 * Read routes allow room members + super admins; write routes require a room admin.
 */
@Controller('rooms/:roomId/channels')
@UseGuards(SessionGuard)
export class ChannelsController {
  constructor(private readonly channelsService: ChannelsService) {}

  /** GET /api/rooms/:roomId/channels - lists the room's channels with their questions/answers. */
  @Get()
  list(@CurrentViewer() viewer: Viewer, @Param('roomId') roomId: string) {
    return this.channelsService.list(viewer, roomId);
  }

  /** POST /api/rooms/:roomId/channels - creates a channel (room admin only; 409 on duplicate name). */
  @Post()
  create(
    @CurrentViewer() viewer: Viewer,
    @Param('roomId') roomId: string,
    @Body(new ZodValidationPipe(createChannelSchema)) body: CreateChannelInput,
  ) {
    return this.channelsService.create(viewer, roomId, body);
  }

  /** GET /api/rooms/:roomId/channels/:channelId - one channel with its questions and answers. */
  @Get(':channelId')
  getOne(
    @CurrentViewer() viewer: Viewer,
    @Param('roomId') roomId: string,
    @Param('channelId') channelId: string,
  ) {
    return this.channelsService.getOne(viewer, roomId, channelId);
  }

  /** PATCH /api/rooms/:roomId/channels/:channelId - updates the channel description (room admin only). */
  @Patch(':channelId')
  update(
    @CurrentViewer() viewer: Viewer,
    @Param('roomId') roomId: string,
    @Param('channelId') channelId: string,
    @Body(new ZodValidationPipe(updateChannelSchema)) body: UpdateChannelInput,
  ) {
    return this.channelsService.update(viewer, roomId, channelId, body);
  }

  /** DELETE /api/rooms/:roomId/channels/:channelId - deletes a channel and cascades its questions/answers (room admin only). */
  @Delete(':channelId')
  @HttpCode(204)
  remove(
    @CurrentViewer() viewer: Viewer,
    @Param('roomId') roomId: string,
    @Param('channelId') channelId: string,
  ) {
    return this.channelsService.remove(viewer, roomId, channelId);
  }

  /** POST /api/rooms/:roomId/channels/:channelId/read - marks a channel as read for a room member (no-op for the MVP). */
  @Post(':channelId/read')
  @HttpCode(204)
  markRead(
    @CurrentViewer() viewer: Viewer,
    @Param('roomId') roomId: string,
    @Param('channelId') channelId: string,
  ) {
    return this.channelsService.markRead(viewer, roomId, channelId);
  }
}
