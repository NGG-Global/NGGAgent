import { z } from 'zod';

/**
 * `demo`: no sign-in; fixtures and the mock provider only.
 * `supabase`: creators sign in with the shared Supabase project's authentication and
 * need an NGG Simulation Studio profile and organisation membership (application access
 * is granted separately from authentication).
 */
export const AuthModeSchema = z.enum(['demo', 'supabase']);
export type AuthMode = z.infer<typeof AuthModeSchema>;

export const OrganizationRoleSchema = z.enum(['org_admin', 'creator', 'viewer']);
export type OrganizationRole = z.infer<typeof OrganizationRoleSchema>;

export const SignInRequestSchema = z.strictObject({
  email: z.email().max(254),
  password: z.string().min(1).max(256),
});
export type SignInRequest = z.infer<typeof SignInRequestSchema>;

export const MembershipSchema = z.strictObject({
  organizationId: z.uuid(),
  slug: z.string(),
  name: z.string(),
  role: OrganizationRoleSchema,
});
export type Membership = z.infer<typeof MembershipSchema>;

/** The signed-in creator. Contains no token: tokens live in HttpOnly cookies only. */
export const SessionResponseSchema = z.strictObject({
  user: z.strictObject({
    id: z.uuid(),
    email: z.string().nullable(),
    displayName: z.string(),
    isPlatformAdmin: z.boolean(),
  }),
  memberships: z.array(MembershipSchema),
  expiresAt: z.iso.datetime(),
});
export type SessionResponse = z.infer<typeof SessionResponseSchema>;
