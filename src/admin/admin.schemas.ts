import { z } from 'zod';
import { emailField } from '../auth/auth.schemas.js';

export const addSuperAdminSchema = z.object({
  email: emailField,
});

export type AddSuperAdminInput = z.infer<typeof addSuperAdminSchema>;

export const assignRoleSchema = z.object({
  role: z.enum(['member', 'superadmin'], 'Choose a valid role.'),
});

export type AssignRoleInput = z.infer<typeof assignRoleSchema>;
