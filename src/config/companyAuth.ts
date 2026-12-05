import { ADMIN_EMAIL, companyRole } from './companyIdentity';

export const COMPANY_EMAIL = (import.meta.env.VITE_COMPANY_EMAIL || ADMIN_EMAIL).trim().toLowerCase();

export function isAuthorizedCompanyEmail(email: string | null | undefined): boolean {
  return companyRole(email, COMPANY_EMAIL) !== null;
}
