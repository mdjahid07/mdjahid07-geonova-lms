import { z } from 'zod';

/**
 * Shared Zod schemas — the single source of truth between apps/api DTOs and
 * apps/web forms/types (Phase 7 arch note). Import types from here on both sides.
 */

// ---- auth ----
export const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(10, 'At least 10 characters'),
  fullName: z.string().min(1, 'Required'),
  phone: z.string().optional(),
});
export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});
export type LoginInput = z.infer<typeof loginSchema>;

// ---- catalog ----
export const courseCardSchema = z.object({
  id: z.string(),
  slug: z.string(),
  title: z.string(),
  subtitle: z.string().nullish(),
  level: z.string(),
  thumbnailUrl: z.string().nullish(),
  priceAmount: z.number(),
  mrpAmount: z.number().nullish(),
  priceCurrency: z.string(),
  ratingAvg: z.number(),
  ratingCount: z.number(),
  enrollmentCount: z.number(),
  durationMinutes: z.number(),
  lessonCount: z.number(),
});
export type CourseCard = z.infer<typeof courseCardSchema>;

// ---- certificate verify (public) ----
export const certVerifySchema = z.object({
  certificateNo: z.string(),
  status: z.enum(['PENDING', 'ISSUED', 'REVOKED']),
  learnerName: z.string(),
  courseTitle: z.string(),
  instructorName: z.string().nullish(),
  grade: z.string().nullish(),
  finalScore: z.number().nullish(),
  issuedAt: z.string().nullish(),
  contentHash: z.string().nullish(),
  verifyUrl: z.string().nullish(),
  revokeReason: z.string().nullish(),
});
export type CertVerify = z.infer<typeof certVerifySchema>;

// ---- money helper (shared) ----
export const formatINR = (paise: number): string =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(
    paise / 100,
  );
