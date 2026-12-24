import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { DataService } from '../common/data/data.service.js';
import type { RoomDto, RoomMemberDto, Viewer } from '../common/data/dto.js';
import { buildRoomDto } from '../common/data/mappers.js';
import type { AccountRow, RoomMemberRow } from '../common/data/models.js';
import {
  initialsOf,
  nameFromEmail,
  normalizeEmail,
} from '../common/utils/format.js';
import { RoomAccessService } from './room-access.service.js';
import { RoomMembershipService } from './room-membership.service.js';
import type {
  AddMemberInput,
  CreateRoomInput,
  JoinInviteInput,
  JoinRoomInput,
} from './rooms.schemas.js';

@Injectable()
export class RoomsService {
  constructor(
    private readonly data: DataService,
    private readonly access: RoomAccessService,
    private readonly membership: RoomMembershipService,
  ) {}

  async listMyRooms(viewer: Viewer): Promise<RoomDto[]> {
    // Only rooms where the signed-in member has a room_members row.
    const memberships = await this.data.getRoomMembers({ email: viewer.email });
    const roomIds = memberships.map((member) => member.room_id);
    if (roomIds.length === 0) return [];

    const rooms = await this.data.getRooms({ ids: roomIds });
    const snapshot = await this.data.loadRoomSnapshot(roomIds);
    return rooms.map((room) => buildRoomDto(snapshot, room, viewer));
  }

  async listDiscoverable(viewer: Viewer, query?: string): Promise<RoomDto[]> {
    const [allRooms, myMemberships] = await Promise.all([
      this.data.getRooms(),
      this.data.getRoomMembers({ email: viewer.email }),
    ]);
    const mine = new Set(myMemberships.map((member) => member.room_id));
    const candidates = allRooms.filter((room) => !mine.has(room.id));

    const needle = query?.trim().toLowerCase();
    let matched = candidates;
    if (needle) {
      const channels = candidates.length
        ? await this.data.getChannels({
            roomIds: candidates.map((room) => room.id),
          })
        : [];
      matched = candidates.filter(
        (room) =>
          room.name.toLowerCase().includes(needle) ||
          room.description.toLowerCase().includes(needle) ||
          channels.some(
            (channel) =>
              channel.room_id === room.id &&
              channel.name.toLowerCase().includes(needle),
          ),
      );
    }

    const snapshot = await this.data.loadRoomSnapshot(
      matched.map((room) => room.id),
    );
    return matched.map((room) => buildRoomDto(snapshot, room, viewer));
  }

  async createRoom(viewer: Viewer, input: CreateRoomInput) {
    const inviteCode = `${input.name}+${viewer.email.slice(0, 2)}`;
    const data = await this.data.client
      .from('rooms')
      .insert({
        name: input.name,
        description: input.description,
        invite_code: inviteCode,
        created_by: viewer.email,
        avatar: input.avatar.seed,
      })
      .select()
      .single();

    if (data.error) {
      throw new ServiceUnavailableException(data?.error?.message);
    }

    // The creator becomes both a member and a room admin of the new room.
    const createdRoom = data.data as { id: string };
    await this.membership.addRoomToUser(createdRoom.id, viewer.email, {
      isRoomAdmin: true,
    });

    return {
      message: 'Room created successfully',
      data,
    };
  }

  async getRoom(viewer: Viewer, roomId: string): Promise<{ room: RoomDto }> {
    const room = await this.access.requireView(roomId, viewer);
    const snapshot = await this.data.loadRoomSnapshot(roomId);
    return { room: buildRoomDto(snapshot, room, viewer) };
  }

  async deleteRoom(roomId: string): Promise<void> {
    await this.access.findRoom(roomId);
    const { error } = await this.data.client
      .from('rooms')
      .delete()
      .eq('id', roomId);
    if (error) {
      throw new ServiceUnavailableException(
        'Unable to delete the room right now.',
      );
    }
  }

  async listMembers(
    viewer: Viewer,
    roomId: string,
  ): Promise<{ members: RoomMemberDto[] }> {
    await this.access.requireView(roomId, viewer);
    const members = await this.data.getRoomMembers({ roomId });
    const accounts = await this.data.getAccounts({
      emails: members.map((member) => member.email),
    });
    const accountsByEmail = new Map(
      accounts.map((account) => [account.email, account]),
    );

    return {
      members: [...members]
        .sort((a, b) => a.email.localeCompare(b.email))
        .map((member) => this.toMemberDto(accountsByEmail, member)),
    };
  }

  async addMember(
    viewer: Viewer,
    roomId: string,
    input: AddMemberInput,
  ): Promise<{ member: RoomMemberDto }> {
    await this.access.requireAdmin(roomId, viewer);
    const email = normalizeEmail(input.email);

    if (await this.access.membershipOf(roomId, email)) {
      throw new ConflictException(
        'That email is already a member of this room.',
      );
    }

    const account = await this.data.ensureAccount(email, input.name);
    const { error } = await this.data.client.from('room_members').insert({
      room_id: roomId,
      email,
      is_admin: false,
    });
    if (error) {
      throw new ServiceUnavailableException(
        'Unable to add the member right now.',
      );
    }

    return {
      member: {
        email,
        name: account.name,
        initials: initialsOf(account.name),
        isRoomAdmin: false,
      },
    };
  }

  async removeMember(
    viewer: Viewer,
    roomId: string,
    emailParam: string,
  ): Promise<void> {
    await this.access.requireAdmin(roomId, viewer);
    const email = normalizeEmail(emailParam);
    const membership = await this.access.membershipOf(roomId, email);
    if (!membership) {
      throw new NotFoundException('Member not found in this room.');
    }
    if (membership.is_admin && (await this.adminCount(roomId)) <= 1) {
      throw new ConflictException('A room must have at least one admin.');
    }

    const { error } = await this.data.client
      .from('room_members')
      .delete()
      .eq('room_id', roomId)
      .eq('email', email);
    if (error) {
      throw new ServiceUnavailableException(
        'Unable to remove the member right now.',
      );
    }
  }

  async promoteAdmin(
    viewer: Viewer,
    roomId: string,
    input: AddMemberInput,
  ): Promise<{ adminEmails: string[] }> {
    await this.access.requireAdmin(roomId, viewer);
    const email = normalizeEmail(input.email);
    const membership = await this.access.membershipOf(roomId, email);
    if (!membership) {
      throw new ConflictException('That email is not a member of this room.');
    }
    if (membership.is_admin) {
      throw new ConflictException('That member is already a room admin.');
    }

    const { error } = await this.data.client
      .from('room_members')
      .update({ is_admin: true })
      .eq('room_id', roomId)
      .eq('email', email);
    if (error) {
      throw new ServiceUnavailableException(
        'Unable to promote the member right now.',
      );
    }

    const members = await this.data.getRoomMembers({ roomId });
    const adminEmails = members
      .filter((member) => member.is_admin || member.email === email)
      .map((member) => member.email)
      .sort();
    return { adminEmails };
  }

  async demoteAdmin(
    viewer: Viewer,
    roomId: string,
    emailParam: string,
  ): Promise<void> {
    await this.access.requireAdmin(roomId, viewer);
    const email = normalizeEmail(emailParam);
    const membership = await this.access.membershipOf(roomId, email);
    if (!membership || !membership.is_admin) {
      throw new NotFoundException('That email is not a room admin.');
    }
    if ((await this.adminCount(roomId)) <= 1) {
      throw new ConflictException('A room must have at least one admin.');
    }

    const { error } = await this.data.client
      .from('room_members')
      .update({ is_admin: false })
      .eq('room_id', roomId)
      .eq('email', email);
    if (error) {
      throw new ServiceUnavailableException(
        'Unable to remove the room admin right now.',
      );
    }
  }

  async join(viewer: Viewer, input: JoinRoomInput): Promise<{ room: RoomDto }> {
    const room = await this.access.findRoom(input.roomId);
    // Idempotent: adds the room to the user's rooms (no-op if already a member).
    await this.membership.addRoomToUser(input.roomId, viewer.email);
    const snapshot = await this.data.loadRoomSnapshot(input.roomId);
    return { room: buildRoomDto(snapshot, room, viewer) };
  }

  async joinByInvite(
    viewer: Viewer,
    input: JoinInviteInput,
  ): Promise<{ room: RoomDto }> {
    const room = await this.access.findRoom(input.roomId);
    if (room.invite_code !== input.inviteCode) {
      throw new ForbiddenException(
        'That invite code is not valid for this room.',
      );
    }
    if (await this.access.membershipOf(input.roomId, viewer.email)) {
      throw new ConflictException('You are already a member of this room.');
    }

    await this.membership.addRoomToUser(input.roomId, viewer.email);
    const snapshot = await this.data.loadRoomSnapshot(input.roomId);
    return { room: buildRoomDto(snapshot, room, viewer) };
  }

  async getInvite(
    viewer: Viewer,
    inviteCode: string,
  ): Promise<{ room: RoomDto; inviteCode: string }> {
    const room = await this.data.getRoomByInviteCode(inviteCode);
    if (!room) throw new NotFoundException('Invite not found.');
    const snapshot = await this.data.loadRoomSnapshot(room.id);
    return {
      room: buildRoomDto(snapshot, room, viewer),
      inviteCode: room.invite_code,
    };
  }

  private async adminCount(roomId: string): Promise<number> {
    const members = await this.data.getRoomMembers({ roomId });
    return members.filter((member) => member.is_admin).length;
  }

  private toMemberDto(
    accounts: Map<string, AccountRow>,
    member: RoomMemberRow,
  ): RoomMemberDto {
    const name =
      accounts.get(member.email)?.name ?? nameFromEmail(member.email);
    return {
      email: member.email,
      name,
      initials: initialsOf(name),
      isRoomAdmin: member.is_admin,
    };
  }
}
