import { formatDateBR, isValidISODate } from './formatters';
import { normalizeSearch } from './listQuery';

export const PNCP_STATES = ['AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA',
  'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO'] as const;
export const PNCP_SCOPES_LIMIT = 5;
export const PNCP_PAGE_LIMIT = 100;
export const PNCP_VALUE_LIMIT = Number.MAX_SAFE_INTEGER;

export interface PncpFilters {
  keywords: string;
  locations: string;
  minValue: number | null;
  maxValue: number | null;
}

export interface PncpNotice {
  number: string;
  agency: string;
  objectTitle: string;
  state: string;
  city: string;
  openingDate: string;
  openingTime: string;
  closingDate: string;
  closingTime: string;
  estimatedValue: number | null;
}

export interface PncpSearchPage {
  items: PncpNotice[];
  more: boolean;
  limited: boolean;
  incomplete: boolean;
}

export interface PncpMunicipality {
  id: string;
  name: string;
}

export const TENDER_CHECKLIST_LABELS = {
  fiscal: 'Regularidade fiscal',
  labor: 'Regularidade trabalhista',
  technical: 'Qualificação técnica',
  financial: 'Econômico-financeira',
} as const;
export type TenderChecklist = Record<keyof typeof TENDER_CHECKLIST_LABELS, boolean>;
export const EMPTY_TENDER_CHECKLIST: TenderChecklist = { fiscal: false, labor: false, technical: false, financial: false };

export function tenderChecklistReadiness(checklist: TenderChecklist) {
  const entries = Object.values(checklist);
  return Math.round(100 * entries.filter(Boolean).length / Object.keys(TENDER_CHECKLIST_LABELS).length);
}

export function isPncpState(value: unknown): value is typeof PNCP_STATES[number] {
  return typeof value === 'string' && (PNCP_STATES as readonly string[]).includes(value);
}

export function validPncpValue(value: unknown): value is number | null {
  return value === null || typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= PNCP_VALUE_LIMIT;
}

export function pncpLocations(value: string) {
  const codes = [...new Set(value.split(',').map((part) => part.trim().toUpperCase()))];
  if (codes.length > PNCP_SCOPES_LIMIT || codes.some((part) => {
    const match = /^([A-Z]{2})(?::([1-5]\d{6}))?$/.exec(part);
    return !match || !isPncpState(match[1]);
  })) return null;
  return codes.sort();
}

export function parsePncpFilters(value: unknown): PncpFilters | null {
  if (!value || typeof value !== 'object') return null;
  const { keywords, locations, minValue, maxValue } = value as Partial<PncpFilters>;
  if (typeof keywords !== 'string' || keywords.length > 200 || typeof locations !== 'string' || locations.length > 54 ||
    !validPncpValue(minValue) || !validPncpValue(maxValue) || (minValue !== null && maxValue !== null && minValue > maxValue)) return null;
  const codes = pncpLocations(locations);
  if (!codes) return null;
  return { keywords: keywords.trim(), locations: codes.join(','), minValue, maxValue };
}

export function pncpNoticeParts(number: string) {
  return /^(\d{14})-1-(\d{6,9})\/(\d{4})$/.exec(number);
}

export function pncpNoticeLink(number: string) {
  const parts = pncpNoticeParts(number);
  return parts ? 'https://pncp.gov.br/app/editais/' + parts[1] + '/' + parts[3] + '/' + Number(parts[2]) : '';
}

export function pncpTenderId(number: string) {
  return 'pncp_' + number.replace('/', '_');
}

export function tenderDeadlineText(date: string, time = '') {
  return !isValidISODate(date) ? 'Sem dados' : formatDateBR(date) + (time ? ' às ' + (time.length > 5 && time.endsWith(':00') ? time.slice(0, 5) : time) : '');
}

export function matchesPncpFilters(item: PncpNotice, filter: PncpFilters) {
  if ((filter.minValue !== null && (item.estimatedValue === null || item.estimatedValue < filter.minValue)) ||
      (filter.maxValue !== null && (item.estimatedValue === null || item.estimatedValue > filter.maxValue))) return false;
  const terms = filter.keywords.split(/[,;\n]+/).map(normalizeSearch).filter(Boolean);
  const object = normalizeSearch(item.objectTitle);
  return !terms.length || terms.some((term) => object.includes(term));
}
