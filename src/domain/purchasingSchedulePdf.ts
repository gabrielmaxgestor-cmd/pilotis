import { formatDateBR } from './formatters';
import { createBrandedTextPdf } from './brandedPdf';
import type { CustomerMaterialRow } from './customerMaterials';

export function formatMaterialQuantity(quantity: number | null, unit: string) {
  return quantity === null ? 'A confirmar' : quantity.toLocaleString('pt-BR', { maximumFractionDigits: 8 }) + (unit ? ' ' + unit : '');
}

export function createPurchasingSchedulePdf(input: {
  companyName: string; projectName: string; contractCode?: string; date: string; rows: CustomerMaterialRow[];
}) {
  const lines = [
    'Anexo contratual · Cronograma de compras do cliente',
    input.companyName + ' · ' + input.projectName,
    ...(input.contractCode ? ['Orçamento vinculado: ' + input.contractCode] : []),
    'Posição em ' + formatDateBR(input.date),
    '',
    ...input.rows.flatMap(({ item, stage, status, necessaryDate }, index) => [
      (index + 1) + '. ' + item.description,
      'Etapa: ' + (stage ? stage.wbsCode + ' · ' + stage.name : 'Sem dados') +
        ' | Quantidade: ' + formatMaterialQuantity(item.quantity, item.unit),
      'Necessária: ' + formatDateBR(necessaryDate) + ' | Prometida: ' + formatDateBR(item.promisedDate) +
        ' | Situação: ' + status,
      ...(item.deliveredDate ? ['Entregue em: ' + formatDateBR(item.deliveredDate)] : []),
      'Responsável do cliente: ' + (item.clientContact || 'A confirmar'),
      ...(item.notes ? ['Observações: ' + item.notes] : []),
      '',
    ]),
  ].flatMap((line) => {
    const wrapped = [''];
    for (const word of line.split(/\s+/).flatMap((word) => word.match(/.{1,78}/gu) ?? [])) {
      const index = wrapped.length - 1;
      const candidate = [wrapped[index], word].filter(Boolean).join(' ');
      if (candidate.length <= 78) wrapped[index] = candidate;
      else wrapped.push(word);
    }
    return wrapped;
  });

  return createBrandedTextPdf('Cronograma de compras do cliente', 'Anexo contratual', lines.slice(1));
}
