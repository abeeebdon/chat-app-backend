import { z } from 'zod';
import { emailField } from '../auth/auth.schemas.js';

export const roomAvatarSchema = z.object({
  seed: z.string(),
});
export const createRoomSchema = z.object({
  name: z
    .string()
    .trim()
    .min(3, 'Room name must be at least 3 characters.')
    .max(40, 'Keep the room name under 40 characters.'),
  description: z
    .string()
    .trim()
    .min(10, 'Describe the room in at least 10 characters.')
    .max(160, 'Keep the description under 160 characters.'),
  avatar: roomAvatarSchema,
});

export type CreateRoomInput = z.infer<typeof createRoomSchema>;

export const addMemberSchema = z.object({
  email: emailField,
  name: z.string(),
});

export type AddMemberInput = z.infer<typeof addMemberSchema>;

export const joinRoomSchema = z.object({
  roomId: z.string().trim().min(1, 'Choose a room to join.'),
});

export type JoinRoomInput = z.infer<typeof joinRoomSchema>;

export const joinInviteSchema = z.object({
  roomId: z.string().trim().min(1, 'Choose a room to join.'),
  inviteCode: z.string().trim().min(1, 'Enter an invite code.'),
});

export type JoinInviteInput = z.infer<typeof joinInviteSchema>;
