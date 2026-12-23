import type {
  AnswerRow,
  ChannelRow,
  ChannelSnapshot,
  QuestionRow,
  RoomRow,
  RoomSnapshot,
} from './models.js';
import type {
  ChannelDto,
  ChannelIcon,
  MessageDto,
  RoomDto,
  ThreadReplyDto,
  Viewer,
} from './dto.js';
import { formatLastActive, formatTime } from '../utils/format.js';

export const DEFAULT_ROOM_ACCENT = 'from-indigo-500 to-purple-500';
export const DEFAULT_CHANNEL_ACCENT = 'from-sky-500 to-indigo-500';

function byCreatedAtAsc(
  a: { created_at: string },
  b: { created_at: string },
): number {
  return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
}

export function buildReplyDto(answer: AnswerRow): ThreadReplyDto {
  return {
    id: answer.id,
    authorId: answer.author_id,
    time: formatTime(answer.created_at),
    text: answer.text,
  };
}

export function buildMessageDto(
  question: QuestionRow,
  answers: AnswerRow[],
): MessageDto {
  return {
    id: question.id,
    authorId: question.author_id,
    time: formatTime(question.created_at),
    text: question.text,
    replies: [...answers].sort(byCreatedAtAsc).map(buildReplyDto),
  };
}

export function buildChannelDto(
  snapshot: ChannelSnapshot,
  channel: ChannelRow,
  roomMemberCount: number,
): ChannelDto {
  const questions = snapshot.questions
    .filter((question) => question.channel_id === channel.id)
    .sort(byCreatedAtAsc);

  return {
    id: channel.id,
    name: channel.name,
    description: channel.description,
    memberCount: roomMemberCount,
    favoriteCount: 0,
    unread: 0,
    icon: channel.icon as ChannelIcon,
    accent: channel.accent,
    messages: questions.map((question) =>
      buildMessageDto(
        question,
        snapshot.answers.filter((answer) => answer.question_id === question.id),
      ),
    ),
  };
}

function lastActivityAt(snapshot: RoomSnapshot, room: RoomRow): string {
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

  const timestamps = [
    room.created_at,
    ...snapshot.questions
      .filter((question) => channelIds.has(question.channel_id))
      .map((question) => question.created_at),
    ...snapshot.answers
      .filter((answer) => questionIds.has(answer.question_id))
      .map((answer) => answer.created_at),
  ];

  return timestamps.reduce((latest, current) =>
    new Date(current).getTime() > new Date(latest).getTime() ? current : latest,
  );
}

export function buildRoomDto(
  snapshot: RoomSnapshot,
  room: RoomRow,
  viewer: Viewer,
): RoomDto {
  const memberships = snapshot.roomMembers.filter(
    (member) => member.room_id === room.id,
  );
  const members = memberships.map((member) => member.email).sort();
  const adminEmails = memberships
    .filter((member) => member.is_admin)
    .map((member) => member.email)
    .sort();

  const channels = snapshot.channels
    .filter((channel) => channel.room_id === room.id)
    .sort(
      (a, b) =>
        a.position - b.position ||
        new Date(a.created_at).getTime() - new Date(b.created_at).getTime(),
    )
    .map((channel) => buildChannelDto(snapshot, channel, memberships.length));

  const isMember = members.includes(viewer.email);
  const isRoomAdmin = adminEmails.includes(viewer.email);
  const canSeeInvite = isRoomAdmin || viewer.role === 'superadmin';

  return {
    id: room.id,
    name: room.name,
    description: room.description,
    memberCount: memberships.length,
    lastActive: formatLastActive(lastActivityAt(snapshot, room)),
    joined: isMember,
    adminEmails,
    avatars: room.avatar,
    members,
    ...(canSeeInvite ? { inviteCode: room.invite_code } : {}),
    channels,
  };
}
