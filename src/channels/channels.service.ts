import {
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { DataService } from '../common/data/data.service.js';
import type { ChannelDto, Viewer } from '../common/data/dto.js';
import {
  buildChannelDto,
  DEFAULT_CHANNEL_ACCENT,
} from '../common/data/mappers.js';
import type { ChannelRow } from '../common/data/models.js';
import { RoomAccessService } from '../rooms/room-access.service.js';
import type {
  CreateChannelInput,
  UpdateChannelInput,
} from './channels.schemas.js';

@Injectable()
export class ChannelsService {
  constructor(
    private readonly data: DataService,
    private readonly access: RoomAccessService,
  ) {}

  async list(viewer: Viewer, roomId: string): Promise<ChannelDto[]> {
    await this.access.requireView(roomId, viewer);
    const [channels, roomMembers] = await Promise.all([
      this.data.getChannels({ roomId }),
      this.data.getRoomMembers({ roomId }),
    ]);
    const snapshot = await this.data.loadChannelsSnapshot(
      channels.map((channel) => channel.id),
    );
    return [...channels]
      .sort((a, b) => a.position - b.position)
      .map((channel) => buildChannelDto(snapshot, channel, roomMembers.length));
  }

  async getOne(
    viewer: Viewer,
    roomId: string,
    channelId: string,
  ): Promise<{ channel: ChannelDto }> {
    await this.access.requireView(roomId, viewer);
    const channel = await this.requireChannel(roomId, channelId);
    const [snapshot, roomMembers] = await Promise.all([
      this.data.loadChannelSnapshot(channelId),
      this.data.getRoomMembers({ roomId }),
    ]);
    return {
      channel: buildChannelDto(snapshot, channel, roomMembers.length),
    };
  }

  async create(
    viewer: Viewer,
    roomId: string,
    input: CreateChannelInput,
  ): Promise<{ channel: ChannelDto }> {
    await this.access.requireAdmin(roomId, viewer);
    const name = input.name;
    const roomChannels = await this.data.getChannels({ roomId });

    if (roomChannels.some((channel) => channel.name === name)) {
      throw new ConflictException(
        'That channel name is already taken in this room.',
      );
    }

    const existingIds = new Set(roomChannels.map((channel) => channel.id));
    const baseId = `${roomId}-${name}`;
    let id = baseId;
    let suffix = 1;
    while (existingIds.has(id)) {
      id = `${baseId}-${suffix}`;
      suffix += 1;
    }

    const position =
      roomChannels.reduce(
        (highest, channel) => Math.max(highest, channel.position),
        -1,
      ) + 1;

    const { data, error } = await this.data.client
      .from('channels')
      .insert({
        id,
        room_id: roomId,
        name,
        description: input.description,
        icon: 'hash',
        accent: DEFAULT_CHANNEL_ACCENT,
        position,
      })
      .select('*')
      .single();
    if (error || !data) {
      throw new ServiceUnavailableException(
        'Unable to create the channel right now.',
      );
    }

    const roomMembers = await this.data.getRoomMembers({ roomId });
    return {
      channel: buildChannelDto(
        { questions: [], answers: [] },
        data as ChannelRow,
        roomMembers.length,
      ),
    };
  }

  async update(
    viewer: Viewer,
    roomId: string,
    channelId: string,
    input: UpdateChannelInput,
  ): Promise<{ channel: ChannelDto }> {
    await this.access.requireAdmin(roomId, viewer);
    let channel = await this.requireChannel(roomId, channelId);

    if (input.description !== undefined) {
      const { data, error } = await this.data.client
        .from('channels')
        .update({ description: input.description })
        .eq('id', channelId)
        .eq('room_id', roomId)
        .select('*')
        .single();
      if (error || !data) {
        throw new ServiceUnavailableException(
          'Unable to update the channel right now.',
        );
      }
      channel = data as ChannelRow;
    }

    const [snapshot, roomMembers] = await Promise.all([
      this.data.loadChannelSnapshot(channelId),
      this.data.getRoomMembers({ roomId }),
    ]);
    return {
      channel: buildChannelDto(snapshot, channel, roomMembers.length),
    };
  }

  async remove(viewer: Viewer, roomId: string, channelId: string): Promise<void> {
    await this.access.requireAdmin(roomId, viewer);
    await this.requireChannel(roomId, channelId);

    const { error } = await this.data.client
      .from('channels')
      .delete()
      .eq('id', channelId)
      .eq('room_id', roomId);
    if (error) {
      throw new ServiceUnavailableException(
        'Unable to delete the channel right now.',
      );
    }
  }

  async markRead(viewer: Viewer, roomId: string, channelId: string): Promise<void> {
    await this.access.requireMember(roomId, viewer);
    await this.requireChannel(roomId, channelId);
    // `unread` is always 0 for the MVP, so there is nothing to persist.
  }

  private async requireChannel(
    roomId: string,
    channelId: string,
  ): Promise<ChannelRow> {
    const channel = await this.data.getChannel(roomId, channelId);
    if (!channel) throw new NotFoundException('Channel not found.');
    return channel;
  }
}
