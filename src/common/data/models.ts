export type StructuralRole = 'member' | 'superadmin';

export interface AccountRow {
  email: string;
  name: string;
  role: StructuralRole;
  email_verified: boolean;
  created_at: string;
}

export interface RoomRow {
  id: string;
  name: string;
  description: string;
  icon: string;
  accent: string;
  avatar: string;
  invite_code: string;
  created_by: string | null;
  created_at: string;
}

export interface RoomMemberRow {
  room_id: string;
  email: string;
  is_admin: boolean;
  joined_at: string;
}

export interface ChannelRow {
  id: string;
  room_id: string;
  name: string;
  description: string;
  icon: string;
  accent: string;
  position: number;
  created_at: string;
}

export interface QuestionRow {
  id: string;
  channel_id: string;
  author_id: string;
  text: string;
  created_at: string;
}

export interface AnswerRow {
  id: string;
  question_id: string;
  author_id: string;
  text: string;
  created_at: string;
}

export interface ChannelSnapshot {
  questions: QuestionRow[];
  answers: AnswerRow[];
}

export interface RoomSnapshot extends ChannelSnapshot {
  roomMembers: RoomMemberRow[];
  channels: ChannelRow[];
}
