import type { AccountRow, StructuralRole } from './models.js';

export interface Viewer {
  email: string;
  role: StructuralRole;
}

export interface LoginResp {
  data: AccountRow;
  accessToken: string;
  refreshToken: string;
}
export type RoomIcon = 'rocket' | 'users' | 'sparkles';

export type ChannelIcon = 'hash' | 'palette' | 'code' | 'send' | 'sparkles';

export interface ThreadReplyDto {
  id: string;
  authorId: string;
  time: string;
  text: string;
}

export interface MessageDto {
  id: string;
  authorId: string;
  time: string;
  text: string;
  replies?: ThreadReplyDto[];
}

export interface ChannelDto {
  id: string;
  name: string;
  description: string;
  memberCount: number;
  favoriteCount: number;
  unread: number;
  icon: ChannelIcon;
  accent: string;
  messages: MessageDto[];
}

export interface RoomDto {
  id: string;
  name: string;
  description: string;
  memberCount: number;
  lastActive: string;
  joined: boolean;
  adminEmails: string[];
  members: string[];
  avatars: string;
  inviteCode?: string;
  channels: ChannelDto[];
}

export interface RoomMemberDto {
  email: string;
  name: string;
  initials: string;
  isRoomAdmin: boolean;
}

export interface AdminOverviewDto {
  rooms: number;
  channels: number;
  questions: number;
  answers: number;
  accounts: number;
  superAdmins: number;
  roomAdmins: number;
  members: number;
}

export interface AdminAccountDto {
  email: string;
  role: StructuralRole;
  roomCount: number;
  roomAdminCount: number;
}

export interface AdminRoomSummaryDto {
  room: RoomDto;
  channelCount: number;
  questionCount: number;
  answerCount: number;
}

export interface AdminQuestionDto {
  id: string;
  text: string;
  authorEmail: string;
  time: string;
  roomId: string;
  roomName: string;
  channelId: string;
  channelName: string;
  answerCount: number;
}
