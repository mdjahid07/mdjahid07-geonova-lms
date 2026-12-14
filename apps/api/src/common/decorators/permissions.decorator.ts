import { SetMetadata } from '@nestjs/common';

export const PERMISSIONS_KEY = 'permissions';
/** Require the actor's roles to grant every listed permission (e.g. 'course:publish'). */
export const RequirePermission = (...perms: string[]) =>
  SetMetadata(PERMISSIONS_KEY, perms);
