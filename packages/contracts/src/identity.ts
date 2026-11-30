import { z } from "zod";

export const authRoleSchema = z.enum(["user", "editor", "admin"]);

const securePassword = z.string().min(12).max(128);

export const createAdminUserSchema = z.object({
  name: z.string().trim().min(1).max(100),
  email: z.email().trim().toLowerCase().max(254),
  password: securePassword,
  role: authRoleSchema.default("user"),
}).strict();

export const changeUserRoleSchema = z.object({ role: authRoleSchema }).strict();
export const changeUserDisabledSchema = z.object({ disabled: z.boolean() }).strict();
export const resetUserPasswordSchema = z.object({ password: securePassword }).strict();

export const initialAdminSchema = z.object({
  name: z.string().trim().min(1).max(100),
  email: z.email().trim().toLowerCase().max(254),
  password: z.string().min(16).max(128),
}).strict();

export type AuthRole = z.infer<typeof authRoleSchema>;
