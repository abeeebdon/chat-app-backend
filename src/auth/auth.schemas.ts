import { z } from 'zod';

export const emailField = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, 'Enter your email address.')
  .pipe(z.email('Enter a valid email address.'));

export const otpCodeField = z
  .string()
  .trim()
  .regex(/^\d{6}$/, 'Enter all 6 digits of the verification code.');

export const loginSchema = z.object({
  email: emailField,
  password: z.string().min(1, 'Enter your password.'),
});

export type LoginInput = z.infer<typeof loginSchema>;

export const registerSchema = z
  .object({
    name: z.string().trim().min(1, 'Enter your full name.'),
    email: emailField,
    password: z.string().min(8, 'Use at least 8 characters.'),
    confirmPassword: z.string().optional(),
    acceptedTerms: z.boolean().optional(),
    emailRedirectTo: z.string().optional(),
  })
  .superRefine((value, context) => {
    if (
      value.confirmPassword !== undefined &&
      value.confirmPassword !== value.password
    ) {
      context.addIssue({
        code: 'custom',
        path: ['confirmPassword'],
        message: 'Passwords do not match.',
      });
    }
    if (value.acceptedTerms !== undefined && value.acceptedTerms !== true) {
      context.addIssue({
        code: 'custom',
        path: ['acceptedTerms'],
        message: 'Please accept the terms to continue.',
      });
    }
  });

export type RegisterInput = z.infer<typeof registerSchema>;

export const verifyOtpSchema = z.object({
  email: emailField,
  code: otpCodeField,
});

export type VerifyOtpInput = z.infer<typeof verifyOtpSchema>;

export const emailOnlySchema = z.object({
  email: emailField,
});

export type EmailOnlyInput = z.infer<typeof emailOnlySchema>;

export const resetPasswordSchema = z
  .object({
    email: emailField,
    code: otpCodeField,
    password: z.string().min(8, 'Use at least 8 characters.'),
    confirmPassword: z.string().optional(),
  })
  .superRefine((value, context) => {
    if (
      value.confirmPassword !== undefined &&
      value.confirmPassword !== value.password
    ) {
      context.addIssue({
        code: 'custom',
        path: ['confirmPassword'],
        message: 'Passwords do not match.',
      });
    }
  });

export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
