import { z } from 'zod';

export const questionSchema = z.object({
  text: z
    .string()
    .trim()
    .min(3, 'Write at least a few words.')
    .max(500, 'Keep it under 500 characters.'),
});

export type QuestionInput = z.infer<typeof questionSchema>;

export const answerSchema = z.object({
  text: z
    .string()
    .trim()
    .min(1, 'Write an answer first.')
    .max(500, 'Keep it under 500 characters.'),
});

export type AnswerInput = z.infer<typeof answerSchema>;
