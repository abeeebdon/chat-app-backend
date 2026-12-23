import { Module } from '@nestjs/common';
import { RoomsController } from './rooms.controller.js';
import { RoomsService } from './rooms.service.js';
import { RoomAccessService } from './room-access.service.js';
import { RoomMembershipService } from './room-membership.service.js';

@Module({
  controllers: [RoomsController],
  providers: [RoomsService, RoomAccessService, RoomMembershipService],
  exports: [RoomsService, RoomAccessService, RoomMembershipService],
})
export class RoomsModule {}
