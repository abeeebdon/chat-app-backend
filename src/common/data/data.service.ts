import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import type { SupabaseClient } from '@supabase/supabase-js';
import { SupabaseService } from '../../supabase/supabase.service.js';
import type {
  AccountRow,
  AnswerRow,
  ChannelRow,
  ChannelSnapshot,
  QuestionRow,
  RoomMemberRow,
  RoomRow,
  RoomSnapshot,
} from './models.js';
import { normalizeEmail } from '../utils/format.js';

const DB_UNAVAILABLE = 'Unable to load data right now. Please try again.';

@Injectable()
export class DataService {
  constructor(private readonly supabase: SupabaseService) {}

  get client(): SupabaseClient {
    return this.supabase.getClient();
  }

  async getAccounts(options: { emails?: string[] } = {}): Promise<AccountRow[]> {
    let query = this.client.from('accounts').select('*');
    if (options.emails) {
      if (options.emails.length === 0) return [];
      query = query.in('email', options.emails.map(normalizeEmail));
    }
    return this.many<AccountRow>(await query);
  }

  async findAccount(email: string): Promise<AccountRow | null> {
    const { data, error } = await this.client
      .from('accounts')
      .select('*')
      .eq('email', normalizeEmail(email))
      .maybeSingle();
    if (error) throw new ServiceUnavailableException(DB_UNAVAILABLE);
    return (data as AccountRow | null) ?? null;
  }

  async ensureAccount(email: string, name?: string): Promise<AccountRow> {
    const normalized = normalizeEmail(email);
    const existing = await this.findAccount(normalized);
    if (existing) return existing;

    const { data, error } = await this.client
      .from('accounts')
      .insert({
        email: normalized,
        name: name,
        role: 'member',
        email_verified: false,
      })
      .select('*')
      .single();
    if (error || !data) {
      throw new ServiceUnavailableException(
        error?.message ?? 'Unable to create the account right now.',
      );
    }
    return data as AccountRow;
  }

  async getRooms(options: { ids?: string[] } = {}): Promise<RoomRow[]> {
    if (options.ids) {
      if (options.ids.length === 0) return [];
      const { data, error } = await this.client
        .from('rooms')
        .select('*')
        .in('id', options.ids);
      return this.many<RoomRow>({ data, error });
    }
    return this.selectAll<RoomRow>('rooms');
  }

  async getRoom(roomId: string): Promise<RoomRow | null> {
    const { data, error } = await this.client
      .from('rooms')
      .select('*')
      .eq('id', roomId)
      .maybeSingle();
    if (error) throw new ServiceUnavailableException(DB_UNAVAILABLE);
    return (data as RoomRow | null) ?? null;
  }

  async getRoomByInviteCode(inviteCode: string): Promise<RoomRow | null> {
    const { data, error } = await this.client
      .from('rooms')
      .select('*')
      .eq('invite_code', inviteCode)
      .maybeSingle();
    if (error) throw new ServiceUnavailableException(DB_UNAVAILABLE);
    return (data as RoomRow | null) ?? null;
  }

  async getRoomMembers(
    options: { roomId?: string; roomIds?: string[]; email?: string } = {},
  ): Promise<RoomMemberRow[]> {
    let query = this.client.from('room_members').select('*');
    if (options.roomId) query = query.eq('room_id', options.roomId);
    if (options.roomIds) {
      if (options.roomIds.length === 0) return [];
      query = query.in('room_id', options.roomIds);
    }
    if (options.email) query = query.eq('email', normalizeEmail(options.email));
    return this.many<RoomMemberRow>(await query);
  }

  async getChannels(
    options: { ids?: string[]; roomId?: string; roomIds?: string[] } = {},
  ): Promise<ChannelRow[]> {
    let query = this.client.from('channels').select('*');
    if (options.ids) {
      if (options.ids.length === 0) return [];
      query = query.in('id', options.ids);
    }
    if (options.roomId) query = query.eq('room_id', options.roomId);
    if (options.roomIds) {
      if (options.roomIds.length === 0) return [];
      query = query.in('room_id', options.roomIds);
    }
    return this.many<ChannelRow>(await query);
  }

  async getChannel(
    roomId: string,
    channelId: string,
  ): Promise<ChannelRow | null> {
    const { data, error } = await this.client
      .from('channels')
      .select('*')
      .eq('id', channelId)
      .eq('room_id', roomId)
      .maybeSingle();
    if (error) throw new ServiceUnavailableException(DB_UNAVAILABLE);
    return (data as ChannelRow | null) ?? null;
  }

  async getQuestions(
    options: { channelId?: string; channelIds?: string[]; ids?: string[] } = {},
  ): Promise<QuestionRow[]> {
    let query = this.client.from('questions').select('*');
    if (options.channelId) query = query.eq('channel_id', options.channelId);
    if (options.channelIds) {
      if (options.channelIds.length === 0) return [];
      query = query.in('channel_id', options.channelIds);
    }
    if (options.ids) {
      if (options.ids.length === 0) return [];
      query = query.in('id', options.ids);
    }
    return this.many<QuestionRow>(await query);
  }

  async getLatestQuestions(limit: number): Promise<QuestionRow[]> {
    const { data, error } = await this.client
      .from('questions')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(limit);
    return this.many<QuestionRow>({ data, error });
  }

  async getQuestion(questionId: string): Promise<QuestionRow | null> {
    const { data, error } = await this.client
      .from('questions')
      .select('*')
      .eq('id', questionId)
      .maybeSingle();
    if (error) throw new ServiceUnavailableException(DB_UNAVAILABLE);
    return (data as QuestionRow | null) ?? null;
  }

  async getAnswers(
    options: { questionId?: string; questionIds?: string[] } = {},
  ): Promise<AnswerRow[]> {
    let query = this.client.from('answers').select('*');
    if (options.questionId) {
      query = query.eq('question_id', options.questionId);
    }
    if (options.questionIds) {
      if (options.questionIds.length === 0) return [];
      query = query.in('question_id', options.questionIds);
    }
    return this.many<AnswerRow>(await query);
  }

  async getAnswer(answerId: string): Promise<AnswerRow | null> {
    const { data, error } = await this.client
      .from('answers')
      .select('*')
      .eq('id', answerId)
      .maybeSingle();
    if (error) throw new ServiceUnavailableException(DB_UNAVAILABLE);
    return (data as AnswerRow | null) ?? null;
  }

  async countTable(
    table: 'rooms' | 'channels' | 'questions' | 'answers',
  ): Promise<number> {
    const { count, error } = await this.client
      .from(table)
      .select('*', { count: 'exact', head: true });
    if (error) throw new ServiceUnavailableException(DB_UNAVAILABLE);
    return count ?? 0;
  }

  /** Loads exactly the rows needed to build RoomDto(s) for the given rooms. */
  async loadRoomSnapshot(roomIdsInput: string | string[]): Promise<RoomSnapshot> {
    const roomIds = Array.isArray(roomIdsInput)
      ? roomIdsInput
      : [roomIdsInput];
    const empty: RoomSnapshot = {
      roomMembers: [],
      channels: [],
      questions: [],
      answers: [],
    };
    if (roomIds.length === 0) return empty;

    const [roomMembers, channels] = await Promise.all([
      this.getRoomMembers({ roomIds }),
      this.getChannels({ roomIds }),
    ]);
    const channelIds = channels.map((channel) => channel.id);
    const questions = channelIds.length
      ? await this.getQuestions({ channelIds })
      : [];
    const questionIds = questions.map((question) => question.id);
    const answers = questionIds.length
      ? await this.getAnswers({ questionIds })
      : [];

    return { roomMembers, channels, questions, answers };
  }

  /** Loads questions + answers for one channel. */
  async loadChannelSnapshot(channelId: string): Promise<ChannelSnapshot> {
    const questions = await this.getQuestions({ channelId });
    const questionIds = questions.map((question) => question.id);
    const answers = questionIds.length
      ? await this.getAnswers({ questionIds })
      : [];
    return { questions, answers };
  }

  /** Loads questions + answers for several channels. */
  async loadChannelsSnapshot(channelIds: string[]): Promise<ChannelSnapshot> {
    if (channelIds.length === 0) return { questions: [], answers: [] };
    const questions = await this.getQuestions({ channelIds });
    const questionIds = questions.map((question) => question.id);
    const answers = questionIds.length
      ? await this.getAnswers({ questionIds })
      : [];
    return { questions, answers };
  }

  private async selectAll<T>(table: string): Promise<T[]> {
    const { data, error } = await this.client.from(table).select('*');
    return this.many<T>({ data, error });
  }

  private many<T>(result: {
    data: unknown;
    error: unknown;
  }): T[] {
    if (result.error) {
      throw new ServiceUnavailableException(DB_UNAVAILABLE);
    }
    return (result.data ?? []) as T[];
  }
}
