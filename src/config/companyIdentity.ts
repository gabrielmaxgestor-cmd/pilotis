import type { ActorRole } from '../types/pilotis';

export const ADMIN_EMAIL = 'gabrielmaxgestor@gmail.com';
export const PARTNER_EMAIL = 'pilotissolucoesconstrutivas@gmail.com';
export const COMPANY_OWNER_UID = 'cXRaj2P6PGZZ3LrySShiidsZCtw1';

export function companyRole(email: string | null | undefined, adminEmail = ADMIN_EMAIL): ActorRole | null {
  const normalized = email?.trim().toLowerCase();
  if (normalized === PARTNER_EMAIL) return 'Sócio';
  if (normalized === adminEmail) return 'Responsável administrativo';
  return null;
}

export function companyOwner(identity: { uid: string; email?: string | null }) {
  return identity.email?.trim().toLowerCase() === PARTNER_EMAIL ? COMPANY_OWNER_UID : identity.uid;
}
