import type { ZodType } from 'zod';
import {
  loginSchema,
  registerSchema,
  resetPasswordSchema,
  verifyOtpSchema,
} from '../../auth/auth.schemas.js';
import {
  addMemberSchema,
  createRoomSchema,
} from '../../rooms/rooms.schemas.js';
import { createChannelSchema } from '../../channels/channels.schemas.js';
import {
  answerSchema,
  questionSchema,
} from '../../questions/questions.schemas.js';
import { assignRoleSchema } from '../../admin/admin.schemas.js';

function firstMessage(schema: ZodType, value: unknown): string | undefined {
  const result = schema.safeParse(value);
  return result.success ? undefined : result.error.issues[0]?.message;
}

describe('validation messages match the client contract', () => {
  it('auth', () => {
    expect(firstMessage(loginSchema, { email: '', password: 'x' })).toBe(
      'Enter your email address.',
    );
    expect(firstMessage(loginSchema, { email: 'nope', password: 'x' })).toBe(
      'Enter a valid email address.',
    );
    expect(firstMessage(loginSchema, { email: 'a@b.com', password: '' })).toBe(
      'Enter your password.',
    );
    expect(
      loginSchema.parse({ email: '  Jane@Example.COM ', password: 'x' }).email,
    ).toBe('jane@example.com');

    expect(
      firstMessage(registerSchema, {
        name: '',
        email: 'a@b.com',
        password: 'password',
      }),
    ).toBe('Enter your full name.');
    expect(
      firstMessage(registerSchema, {
        name: 'Jane',
        email: 'a@b.com',
        password: 'short',
      }),
    ).toBe('Use at least 8 characters.');
    expect(
      firstMessage(registerSchema, {
        name: 'Jane',
        email: 'a@b.com',
        password: 'password1',
        confirmPassword: 'password2',
      }),
    ).toBe('Passwords do not match.');
    expect(
      firstMessage(registerSchema, {
        name: 'Jane',
        email: 'a@b.com',
        password: 'password1',
        acceptedTerms: false,
      }),
    ).toBe('Please accept the terms to continue.');

    expect(
      firstMessage(verifyOtpSchema, { email: 'a@b.com', code: '123' }),
    ).toBe('Enter all 6 digits of the verification code.');
    expect(
      firstMessage(resetPasswordSchema, {
        email: 'a@b.com',
        code: '123456',
        password: 'short',
      }),
    ).toBe('Use at least 8 characters.');
    expect(
      firstMessage(resetPasswordSchema, {
        email: 'a@b.com',
        code: '123456',
        password: 'password1',
        confirmPassword: 'password2',
      }),
    ).toBe('Passwords do not match.');
  });

  it('rooms and members', () => {
    expect(
      firstMessage(createRoomSchema, {
        name: 'ab',
        description: 'long enough text',
      }),
    ).toBe('Room name must be at least 3 characters.');
    expect(
      firstMessage(createRoomSchema, {
        name: 'a'.repeat(41),
        description: 'long enough text',
      }),
    ).toBe('Keep the room name under 40 characters.');
    expect(
      firstMessage(createRoomSchema, { name: 'Room', description: 'short' }),
    ).toBe('Describe the room in at least 10 characters.');
    expect(
      firstMessage(createRoomSchema, {
        name: 'Room',
        description: 'a'.repeat(161),
      }),
    ).toBe('Keep the description under 160 characters.');
    expect(firstMessage(addMemberSchema, { email: '' })).toBe(
      'Enter your email address.',
    );
    expect(firstMessage(addMemberSchema, { email: 'nope' })).toBe(
      'Enter a valid email address.',
    );
  });

  it('channels', () => {
    expect(firstMessage(createChannelSchema, { name: 'a' })).toBe(
      'Channel name must be at least 2 characters.',
    );
    expect(firstMessage(createChannelSchema, { name: 'a'.repeat(25) })).toBe(
      'Keep the channel name under 24 characters.',
    );
    expect(firstMessage(createChannelSchema, { name: 'Bad Name' })).toBe(
      'Use lowercase letters, numbers and single dashes only.',
    );
    expect(
      firstMessage(createChannelSchema, {
        name: 'design',
        description: 'a'.repeat(121),
      }),
    ).toBe('Keep the description under 120 characters.');
    expect(createChannelSchema.parse({ name: '  Exam-Prep  ' }).name).toBe(
      'exam-prep',
    );
  });

  it('questions and answers', () => {
    expect(firstMessage(questionSchema, { text: 'hi' })).toBe(
      'Write at least a few words.',
    );
    expect(firstMessage(questionSchema, { text: 'a'.repeat(501) })).toBe(
      'Keep it under 500 characters.',
    );
    expect(firstMessage(answerSchema, { text: '' })).toBe(
      'Write an answer first.',
    );
    expect(firstMessage(answerSchema, { text: 'a'.repeat(501) })).toBe(
      'Keep it under 500 characters.',
    );
  });

  it('admin', () => {
    expect(firstMessage(assignRoleSchema, { role: 'admin' })).toBe(
      'Choose a valid role.',
    );
    expect(assignRoleSchema.parse({ role: 'superadmin' }).role).toBe(
      'superadmin',
    );
  });
});
