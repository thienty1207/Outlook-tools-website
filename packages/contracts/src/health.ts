import { z } from "zod";

export const healthResponseSchema = z.object({
  status: z.enum(["ok", "ready", "unavailable"])
});

export const apiErrorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string()
  }),
  requestId: z.string().uuid()
});

export type HealthResponse = z.infer<typeof healthResponseSchema>;
export type ApiError = z.infer<typeof apiErrorSchema>;
