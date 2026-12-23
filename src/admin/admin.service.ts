import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { DataService } from '../common/data/data.service.js';
import type {
  AdminAccountDto,
  AdminOverviewDto,
  AdminQuestionDto,
  AdminRoomSummaryDto,
  Viewer,
} from '../common/data/dto.js';
import { buildRoomDto } from '../common/data/mappers.js';
import type { AccountRow, RoomMemberRow } from '../common/data/models.js';
import {
  formatTime,
  nameFromEmail,
  normalizeEmail,
} from '../common/utils/format.js';
import type { AddSuperAdminInput, AssignRoleInput } from './admin.schemas.js';

interface AccountDirectory {
  accounts: AccountRow[];
  roomMembers: RoomMemberRow[];
}

@Injectable()
export class AdminService {
  constructor(private readonly data: DataService) {}

  async getOverview(): Promise<AdminOverviewDto> {
    const [{ accounts, roomMembers }, rooms, channels, questions, answers] =
      await Promise.all([
        this.reconcileMemberAccounts(),
        this.data.countTable('rooms'),
        this.data.countTable('channels'),
        this.data.countTable('questions'),
        this.data.countTable('answers'),
      ]);
    const roomAdminEmails = new Set(
      roomMembers
        .filter((member) => member.is_admin)
        .map((member) => member.email),
    );
    return {
      rooms,
      channels,
      questions,
      answers,
      accounts: accounts.length,
      superAdmins: accounts.filter((account) => account.role === 'superadmin')
        .length,
      roomAdmins: accounts.filter((account) =>
        roomAdminEmails.has(account.email),
      ).length,
      members: accounts.filter((account) => account.role === 'member').length,
    };
  }

  async getRooms(
    viewer: Viewer,
    query?: string,
  ): Promise<{ rooms: AdminRoomSummaryDto[] }> {
    const allRooms = await this.data.getRooms();
    const needle = query?.trim().toLowerCase();
    let matched = allRooms;

    if (needle) {
      const channels = allRooms.length
        ? await this.data.getChannels({
            roomIds: allRooms.map((room) => room.id),
          })
        : [];
      matched = allRooms.filter(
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
    const rooms = matched.map((room) => {
      const channelIds = new Set(
        snapshot.channels
          .filter((channel) => channel.room_id === room.id)
          .map((channel) => channel.id),
      );
      const questionIds = new Set(
        snapshot.questions
          .filter((question) => channelIds.has(question.channel_id))
          .map((question) => question.id),
      );
      return {
        room: buildRoomDto(snapshot, room, viewer),
        channelCount: channelIds.size,
        questionCount: questionIds.size,
        answerCount: snapshot.answers.filter((answer) =>
          questionIds.has(answer.question_id),
        ).length,
      };
    });
    return { rooms };
  }

  async deleteRoom(roomId: string): Promise<void> {
    const room = await this.data.getRoom(roomId);
    if (!room) {
      throw new NotFoundException('Room not found.');
    }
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

  async getQuestions(
    limitParam?: string,
  ): Promise<{ questions: AdminQuestionDto[] }> {
    const parsed = limitParam === undefined ? 6 : Number(limitParam);
    const limit =
      Number.isFinite(parsed) && parsed > 0
        ? Math.min(Math.floor(parsed), 100)
        : 6;

    const questions = await this.data.getLatestQuestions(limit);
    if (questions.length === 0) return { questions: [] };

    const questionIds = questions.map((question) => question.id);
    const channelIds = [
      ...new Set(questions.map((question) => question.channel_id)),
    ];
    const [answers, channels] = await Promise.all([
      this.data.getAnswers({ questionIds }),
      this.data.getChannels({ ids: channelIds }),
    ]);
    const roomIds = [...new Set(channels.map((channel) => channel.room_id))];
    const rooms = roomIds.length
      ? await this.data.getRooms({ ids: roomIds })
      : [];
    const channelById = new Map(
      channels.map((channel) => [channel.id, channel]),
    );
    const roomById = new Map(rooms.map((room) => [room.id, room]));

    return {
      questions: questions.map((question) => {
        const channel = channelById.get(question.channel_id);
        const room = channel ? roomById.get(channel.room_id) : undefined;
        return {
          id: question.id,
          text: question.text,
          authorEmail: question.author_id,
          time: formatTime(question.created_at),
          roomId: room?.id ?? '',
          roomName: room?.name ?? '',
          channelId: channel?.id ?? '',
          channelName: channel?.name ?? '',
          answerCount: answers.filter(
            (answer) => answer.question_id === question.id,
          ).length,
        };
      }),
    };
  }

  async getAccounts(query?: string): Promise<{ accounts: AdminAccountDto[] }> {
    const { accounts, roomMembers } = await this.reconcileMemberAccounts();
    const needle = query?.trim().toLowerCase();
    const membershipsByEmail = this.groupMemberships(roomMembers);
    const result = accounts
      .filter(
        (account) => !needle || account.email.toLowerCase().includes(needle),
      )
      .map((account) =>
        this.toAccountDto(
          membershipsByEmail.get(account.email) ?? [],
          account.email,
          account.role,
        ),
      )
      .sort((a, b) => a.email.localeCompare(b.email));
    return { accounts: result };
  }

  async addSuperAdmin(
    input: AddSuperAdminInput,
  ): Promise<{ account: AdminAccountDto }> {
    const email = normalizeEmail(input.email);
    const existing = await this.data.findAccount(email);
    if (existing?.role === 'superadmin') {
      throw new ConflictException('That account is already a super admin.');
    }

    if (existing) {
      const { error } = await this.data.client
        .from('accounts')
        .update({ role: 'superadmin' })
        .eq('email', email);
      if (error) {
        throw new ServiceUnavailableException(
          'Unable to add the super admin right now.',
        );
      }
    } else {
      const { error } = await this.data.client.from('accounts').insert({
        email,
        name: nameFromEmail(email),
        role: 'superadmin',
        email_verified: false,
      });
      if (error) {
        throw new ServiceUnavailableException(
          'Unable to add the super admin right now.',
        );
      }
    }

    const memberships = await this.data.getRoomMembers({ email });
    return {
      account: this.toAccountDto(memberships, email, 'superadmin'),
    };
  }

  async assignRole(
    viewer: Viewer,
    emailParam: string,
    input: AssignRoleInput,
  ): Promise<{ account: AdminAccountDto }> {
    const email = normalizeEmail(emailParam);
    if (email === viewer.email && input.role !== 'superadmin') {
      throw new ForbiddenException(
        'You cannot remove your own super admin access.',
      );
    }

    const existing = await this.data.findAccount(email);
    if (existing) {
      const { error } = await this.data.client
        .from('accounts')
        .update({ role: input.role })
        .eq('email', email);
      if (error) {
        throw new ServiceUnavailableException(
          'Unable to change the role right now.',
        );
      }
    } else {
      const { error } = await this.data.client.from('accounts').insert({
        email,
        name: nameFromEmail(email),
        role: input.role,
        email_verified: false,
      });
      if (error) {
        throw new ServiceUnavailableException(
          'Unable to change the role right now.',
        );
      }
    }

    const memberships = await this.data.getRoomMembers({ email });
    return { account: this.toAccountDto(memberships, email, input.role) };
  }

  private toAccountDto(
    memberships: RoomMemberRow[],
    email: string,
    role: AdminAccountDto['role'],
  ): AdminAccountDto {
    return {
      email,
      role,
      roomCount: memberships.length,
      roomAdminCount: memberships.filter((member) => member.is_admin).length,
    };
  }

  private groupMemberships(
    roomMembers: RoomMemberRow[],
  ): Map<string, RoomMemberRow[]> {
    const grouped = new Map<string, RoomMemberRow[]>();
    for (const member of roomMembers) {
      const list = grouped.get(member.email);
      if (list) list.push(member);
      else grouped.set(member.email, [member]);
    }
    return grouped;
  }

  /**
   * Known accounts include any email that appears in room membership (even if it
   * never signed up); create placeholder rows for those before listing/counting.
   * Only queries `accounts` + `room_members`.
   */
  private async reconcileMemberAccounts(): Promise<AccountDirectory> {
    const [accounts, roomMembers] = await Promise.all([
      this.data.getAccounts(),
      this.data.getRoomMembers(),
    ]);
    const known = new Set(accounts.map((account) => account.email));
    const missing = [
      ...new Set(roomMembers.map((member) => member.email)),
    ].filter((email) => !known.has(email));

    if (missing.length === 0) return { accounts, roomMembers };

    const { error } = await this.data.client.from('accounts').upsert(
      missing.map((email) => ({
        email,
        name: nameFromEmail(email),
        role: 'member',
        email_verified: false,
      })),
      { onConflict: 'email', ignoreDuplicates: true },
    );
    if (error) {
      throw new ServiceUnavailableException(
        'Unable to load accounts right now.',
      );
    }
    return { accounts: await this.data.getAccounts(), roomMembers };
  }
}
