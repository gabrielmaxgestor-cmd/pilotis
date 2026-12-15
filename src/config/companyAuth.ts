import type { User } from 'firebase/auth';
import { ADMIN_EMAIL, companyRole } from './companyIdentity';

export const COMPANY_EMAIL = (import.meta.env.VITE_COMPANY_EMAIL || ADMIN_EMAIL).trim().toLowerCase();

export function isAuthorizedCompanyEmail(email: string | null | undefined): boolean {
  return companyRole(email, COMPANY_EMAIL) !== null;
}

export async function hasRegisteredLogin(user: User): Promise<boolean> {
  if (isAuthorizedCompanyEmail(user.email)) return true;
  if (!user.email) return false;
  const { claims } = await user.getIdTokenResult();
  return claims.pilotisAdminEmail === user.email.toLowerCase();
}
