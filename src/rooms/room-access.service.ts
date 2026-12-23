import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataService } from '../common/data/data.service.js';
import type { Viewer } from '../common/data/dto.js';
import type { RoomMemberRow, RoomRow } from '../common/data/models.js';
import { normalizeEmail } from '../common/utils/format.js';

@Injectable()
export class RoomAccessService {
  constructor(private readonly data: DataService) {}

  async findRoom(roomId: string): Promise<RoomRow> {
    const room = await this.data.getRoom(roomId);
    if (!room) throw new NotFoundException('Room not found.');
    return room;
  }

  async membershipOf(
    roomId: string,
    email: string,
  ): Promise<RoomMemberRow | null> {
    const normalized = normalizeEmail(email);
    const members = await this.data.getRoomMembers({
      roomId,
      email: normalized,
    });

    return members[0] ?? null;
  }

  async isAdmin(roomId: string, email: string): Promise<boolean> {
    return (await this.membershipOf(roomId, email))?.is_admin === true;
  }

  /** Members and super admins may read room data. */
  async requireView(roomId: string, viewer: Viewer): Promise<RoomRow> {
    const room = await this.findRoom(roomId);
    if (viewer.role !== 'superadmin') {
      const membership = await this.membershipOf(roomId, viewer.email);
      if (!membership) {
        throw new ForbiddenException('You do not have access to this room.');
      }
    }
    return room;
  }

  /** Only members of the room (any structural role) pass. */
  async requireMember(roomId: string, viewer: Viewer): Promise<RoomRow> {
    const room = await this.findRoom(roomId);
    if (!(await this.membershipOf(roomId, viewer.email))) {
      throw new ForbiddenException('Only members of this room can do that.');
    }
    return room;
  }

  /** Only room admins of that room pass (a super admin must also be a room admin). */
  async requireAdmin(roomId: string, viewer: Viewer): Promise<RoomRow> {
    const room = await this.findRoom(roomId);
    if (!(await this.isAdmin(roomId, viewer.email))) {
      throw new ForbiddenException('Only room admins can do that.');
    }
    return room;
  }
}
