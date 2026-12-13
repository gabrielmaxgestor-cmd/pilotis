import { createBrandedTextPdf } from './brandedPdf';
import { formatBRL, formatDateBR } from './formatters';
import type { ParcelaGerada } from './orcamentos';

interface ContractPdfInput {
  code: string;
  companyName: string;
  clientName: string;
  projectName: string;
  contractKind: string;
  city?: string;
  description?: string;
  estimatedMonths?: number;
  totalValue: number;
  startDate: string;
  installments: ParcelaGerada[];
}

function wrapLine(value: string): string[] {
  const words = value.trim().split(/\s+/u).flatMap((word) => word.match(/.{1,78}/gu) ?? ['']);
  const lines = [''];
  for (const word of words) {
    const last = lines.length - 1;
    const candidate = lines[last] ? lines[last] + ' ' + word : word;
    if (candidate.length <= 78) lines[last] = candidate;
    else lines.push(word);
  }
  return lines;
}

export function createContractPdf(input: ContractPdfInput): Uint8Array {
  const lines = [
    'Contrato de execução de obra',
    'Orçamento ' + input.code,
    '',
    'Contratada: ' + input.companyName,
    'Contratante: ' + input.clientName,
    '',
    '1. Objeto e valor fechado',
    input.projectName + ' · Obra ' + input.contractKind,
    ...(input.city ? ['Localidade: ' + input.city] : []),
    ...(input.description ? [input.description] : []),
    'Valor fechado: ' + formatBRL(input.totalValue) + '. Alterações exigem aditivo.',
    '',
    '2. Pagamento',
    ...input.installments.map((item) => item.rotulo + ' · ' + item.vencimentoBR + ' · ' + formatBRL(item.valor)),
    '',
    '3. Materiais do cliente',
    'Os materiais são adquiridos pelo contratante e ficam fora do valor fechado.',
    '',
    '4. Início, prazo e garantia',
    'Início: ' + formatDateBR(input.startDate),
    ...(input.estimatedMonths ? ['Prazo estimado: ' + input.estimatedMonths + ' mês(es).'] : []),
    'Garantia contratual de 1 ano, contada da conclusão e entrega formal da obra.',
    '',
    'Assinaturas: ________________________________________________',
  ].flatMap(wrapLine);

  return createBrandedTextPdf(lines[0], lines[1], lines.slice(3), true);
}
