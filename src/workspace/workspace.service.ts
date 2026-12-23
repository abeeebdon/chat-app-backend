import { Injectable } from '@nestjs/common';
import { DataService } from '../common/data/data.service.js';
import type { Viewer } from '../common/data/dto.js';
import { buildRoomDto } from '../common/data/mappers.js';

@Injectable()
export class WorkspaceService {
  constructor(private readonly data: DataService) {}

  async getWorkspace(viewer: Viewer) {
    // Workspace returns both my rooms and all discoverable rooms, so it needs
    // all room rows + only the viewer's memberships + nested data for rooms.
    const [rooms, myMemberships] = await Promise.all([
      this.data.getRooms(),
      this.data.getRoomMembers({ email: viewer.email }),
    ]);
    const myRoomIds = new Set(myMemberships.map((member) => member.room_id));
    const snapshot = await this.data.loadRoomSnapshot(
      rooms.map((room) => room.id),
    );

    const joinedRooms = rooms
      .filter((room) => myRoomIds.has(room.id))
      .map((room) => buildRoomDto(snapshot, room, viewer));
    const discoverableRooms = rooms
      .filter((room) => !myRoomIds.has(room.id))
      .map((room) => buildRoomDto(snapshot, room, viewer));
    const channels = snapshot.channels.filter((channel) =>
      myRoomIds.has(channel.room_id),
    ).length;

    return {
      viewer,
      rooms: joinedRooms,
      discoverableRooms,
      stats: { rooms: joinedRooms.length, channels, unread: 0 },
    };
  }
}
