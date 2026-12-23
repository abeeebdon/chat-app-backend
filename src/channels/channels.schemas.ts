import { z } from 'zod';

export const createChannelSchema = z.object({
  name: z
    .string()
    .trim()
    .toLowerCase()
    .min(2, 'Channel name must be at least 2 characters.')
    .max(24, 'Keep the channel name under 24 characters.')
    .regex(
      /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
      'Use lowercase letters, numbers and single dashes only.',
    ),
  description: z
    .string()
    .trim()
    .max(120, 'Keep the description under 120 characters.')
    .optional()
    .default(''),
});

export type CreateChannelInput = z.infer<typeof createChannelSchema>;

export const updateChannelSchema = z.object({
  description: z
    .string()
    .trim()
    .max(120, 'Keep the description under 120 characters.')
    .optional(),
});

export type UpdateChannelInput = z.infer<typeof updateChannelSchema>;
