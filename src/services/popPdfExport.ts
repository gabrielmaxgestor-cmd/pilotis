import { createPopPdf } from '../domain/popPdf';
import { planningTodayISO } from '../domain';
import type { CompanySettings, Pop } from '../types/pilotis';

export async function downloadPopPdf(pop: Pop, settings: CompanySettings | null) {
  const pdf = createPopPdf(pop, settings, planningTodayISO());
  const url = URL.createObjectURL(new Blob([pdf.slice().buffer as ArrayBuffer], { type: 'application/pdf' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'POP-' + pop.title.replace(/[^\p{L}\p{N} -]/gu, '').trim().slice(0, 55).replace(/\s+/g, '-') + '-' + pop.version + '.pdf';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
