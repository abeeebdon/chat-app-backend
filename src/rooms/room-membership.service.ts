import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { DataService } from '../common/data/data.service.js';
import type { RoomMemberRow } from '../common/data/models.js';
import { normalizeEmail } from '../common/utils/format.js';

export interface AddRoomToUserOptions {
  isRoomAdmin?: boolean;
}

@Injectable()
export class RoomMembershipService {
  constructor(private readonly data: DataService) {}

  /**
   * Adds a room to a user's rooms by creating a `room_members` row.
   * - Called when a user creates a room (`isRoomAdmin: true`) or joins one.
   * - Idempotent: returns the existing membership if the user is already in the room.
   * - Creates a placeholder `accounts` row if the email has no account yet.
   */
  async addRoomToUser(
    roomId: string,
    email: string,
    options: AddRoomToUserOptions = {},
  ): Promise<RoomMemberRow> {
    const normalized = normalizeEmail(email);
    const existing = await this.findMembership(roomId, normalized);
    if (existing) {
      if (options.isRoomAdmin && !existing.is_admin) {
        const { data, error } = await this.data.client
          .from('room_members')
          .update({ is_admin: true })
          .eq('room_id', roomId)
          .eq('email', normalized)
          .select('*')
          .single();
        if (error || !data) {
          throw new ServiceUnavailableException(
            'Unable to update the room membership right now.',
          );
        }
        return data as RoomMemberRow;
      }
      return existing;
    }

    await this.data.ensureAccount(normalized);
    const { data, error } = await this.data.client
      .from('room_members')
      .insert({
        room_id: roomId,
        email: normalized,
        is_admin: options.isRoomAdmin === true,
      })
      .select('*')
      .single();
    if (error || !data) {
      throw new ServiceUnavailableException(
        'Unable to add the room to this user right now.',
      );
    }
    return data as RoomMemberRow;
  }

  async findMembership(
    roomId: string,
    email: string,
  ): Promise<RoomMemberRow | null> {
    const members = await this.data.getRoomMembers({
      roomId,
      email: normalizeEmail(email),
    });
    return members[0] ?? null;
  }
}
