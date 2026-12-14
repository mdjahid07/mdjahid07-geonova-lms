import { SetMetadata } from '@nestjs/common';

export const ROLES_KEY = 'roles';
export type RoleCode =
  | 'SUPER_ADMIN'
  | 'ADMIN'
  | 'INSTRUCTOR'
  | 'STUDENT'
  | 'CORPORATE_ADMIN'
  | 'EMPLOYER';

/** Require the actor to hold at least one of the given roles. */
export const Roles = (...roles: RoleCode[]) => SetMetadata(ROLES_KEY, roles);
