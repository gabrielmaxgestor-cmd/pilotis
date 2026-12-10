import { hasTemporaryPartnerAccess, companyRole } from '../config/companyIdentity.ts';
import express, { type NextFunction, type Request, type Response } from 'express';
import {
  isPncpState, matchesPncpFilters, parsePncpFilters, pncpNoticeParts, PNCP_PAGE_LIMIT, validPncpValue,
  type PncpMunicipality, type PncpNotice, type PncpSearchPage,
} from '../domain/pncp.ts';
import { addDaysISO, clampStr, isValidISODate } from '../domain/formatters.ts';
import { planningTodayISO } from '../domain/pilotisAdapters.ts';

const PNCP = 'https://pncp.gov.br/api/consulta/v1/contratacoes/proposta';
const IBGE = 'https://servicodados.ibge.gov.br/api/v1/localidades/estados/';
const PAGE_SIZE = 50;
const PROPOSAL_DAYS = 60;
const UPSTREAM_TIMEOUT_MS = 20_000;
const CACHE_TTL = 10 * 60_000;
const CACHE_SIZE = 300;
const brasiliaTime = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo', hourCycle: 'h23', hour: '2-digit', minute: '2-digit', second: '2-digit',
});

type Options = {
  authorizedEmail: string;
  verifyToken: (token: string) => Promise<{ uid?: string; email?: string; email_verified?: boolean }>;
  fetcher?: typeof fetch;
  now?: () => number;
};

class PncpError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? value as Record<string, unknown> : {};
}

function messageField(value: unknown, size: number) {
  return typeof value === 'string' ? clampStr(value.trim(), size) : '';
}

function proposalDate(value: unknown) {
  const match = typeof value === 'string' ? /^(\d{4}-\d{2}-\d{2})(?:T((?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?))?/.exec(value) : null;
  if (!match || !isValidISODate(match[1])) return { date: '', time: '' };
  return { date: match[1], time: match[2] ?? '' };
}

function parseNotice(value: unknown, today: string, time: string): PncpNotice | null {
  const row = record(value);
  const number = messageField(row.numeroControlePNCP, 40);
  const agency = messageField(record(row.orgaoEntidade).razaoSocial, 140);
  const objectTitle = messageField(row.objetoCompra, 5120);
  const location = record(row.unidadeOrgao);
  const opening = proposalDate(row.dataAberturaProposta);
  const closing = proposalDate(row.dataEncerramentoProposta);
  const instrument = row.tipoInstrumentoConvocatorioCodigo ?? row.tipoInstrumentoConvocatorioId;
  if (!pncpNoticeParts(number) || !agency || !objectTitle || (instrument != null && instrument !== 1) ||
    (row.situacaoCompraId !== undefined && row.situacaoCompraId !== 1) || (closing.date && closing.date < today) ||
    (closing.date === today && closing.time && closing.time <= time)) return null;
  const estimate = row.valorTotalEstimado;
  return { number, agency, objectTitle, state: messageField(location.ufSigla, 2), city: messageField(location.municipioNome, 120),
    openingDate: opening.date, openingTime: opening.time, closingDate: closing.date, closingTime: closing.time,
    estimatedValue: validPncpValue(estimate) && !(estimate === 0 && row.orcamentoSigiloso !== false) ? estimate : null };
}

function createPublicApiCache(fetcher: typeof fetch, now: () => number) {
  const cache = new Map<string, { expiresAt: number; result: Promise<unknown> }>();
  return (url: string) => {
    const timestamp = now();
    const cached = cache.get(url);
    if (cached && timestamp < cached.expiresAt) return cached.result;
    if (cached) cache.delete(url);
    if (cache.size >= CACHE_SIZE) cache.delete(cache.keys().next().value!);
    const result = (async () => {
      const response = await fetcher(url, { headers: { Accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) });
      if (response.status === 204) return null;
      if (!response.ok) throw new PncpError(503, 'O serviço de consulta está indisponível. Tente novamente em alguns minutos.');
      return response.json();
    })();
    cache.set(url, { expiresAt: timestamp + CACHE_TTL, result });
    void result.catch(() => { if (cache.get(url)?.result === result) cache.delete(url); });
    return result;
  };
}

export function createPncpRouter(options: Options) {
  const router = express.Router();
  const now = options.now ?? Date.now;
  const fetchJson = createPublicApiCache(options.fetcher ?? fetch, now);
  let hits: number[] = [];

  router.use((req, res, next) => void (async () => {
    res.set('Cache-Control', 'private, no-store');
    const token = /^Bearer\s+(\S+)$/i.exec(req.get('Authorization')?.trim() ?? '')?.[1];
    const user = token ? await options.verifyToken(token).catch(() => null) : null;
    if (!user?.uid || (user.email_verified !== true && !hasTemporaryPartnerAccess(user)) || !companyRole(user.email, options.authorizedEmail)) {
      res.status(401).json({ error: 'Conta autorizada obrigatória.' });
      return;
    }
    const current = now();
    hits = hits.filter((hit) => hit > current - 60_000);
    if (hits.length >= 20) {
      res.set('Retry-After', '60').status(429).json({ error: 'Limite de consultas do Pilotis atingido. Tente em um minuto.' });
      return;
    }
    hits.push(current);
    next();
  })().catch(next));

  function route(handler: (req: Request, res: Response) => Promise<void>) {
    return (req: Request, res: Response, next: NextFunction) => void handler(req, res).catch(next);
  }

  router.get('/municipalities', route(async (req, res) => {
    const state = req.query.uf;
    if (!isPncpState(state)) throw new PncpError(400, 'Selecione uma UF válida.');
    const payload = await fetchJson(IBGE + state + '/municipios');
    if (!Array.isArray(payload)) throw new PncpError(503, 'A lista de municípios do IBGE está indisponível.');
    const items: PncpMunicipality[] = payload.flatMap((item) => {
      const row = record(item);
      const id = String(row.id ?? '');
      const name = messageField(row.nome, 120);
      return /^[1-5]\d{6}$/.test(id) && name ? [{ id, name }] : [];
    }).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
    res.json({ items });
  }));

  router.post('/search', express.json({ limit: '4kb' }), route(async (req, res) => {
    const filter = parsePncpFilters(req.body?.filter);
    const page = req.body?.page;
    if (!filter || !Number.isInteger(page) || page < 1 || page > PNCP_PAGE_LIMIT) {
      throw new PncpError(400, 'Confira as localidades, a faixa de valores e a página da consulta.');
    }
    const endDate = addDaysISO(planningTodayISO(new Date(now())), PROPOSAL_DAYS).replaceAll('-', '');
    const scopes = filter.locations.split(',');
    const locations = scopes.filter((code) => !code.includes(':') || !scopes.includes(code.slice(0, 2)));
    const urls = locations.map((code) => {
      const [state, municipality] = code.split(':');
      const params = new URLSearchParams({ dataFinal: endDate, uf: state, pagina: String(page), tamanhoPagina: String(PAGE_SIZE) });
      if (municipality) params.set('codigoMunicipioIbge', municipality);
      return PNCP + '?' + params.toString();
    });
    const items = new Map<string, PncpNotice>();
    let more = false;
    let failed = 0;
    for (let i = 0; i < urls.length; i += 4) {
      const pages = await Promise.allSettled(urls.slice(i, i + 4).map(fetchJson));
      const checkedAt = new Date(now());
      const today = planningTodayISO(checkedAt);
      const time = brasiliaTime.format(checkedAt);
      for (const result of pages) {
        if (result.status === 'rejected') { failed++; continue; }
        if (result.value === null) continue;
        const payload = record(result.value);
        if (!Array.isArray(payload.data)) { failed++; continue; }
        if (typeof payload.totalPaginas === 'number' && payload.totalPaginas > page) more = true;
        for (const source of payload.data.slice(0, PAGE_SIZE)) {
          const notice = parseNotice(source, today, time);
          if (notice && matchesPncpFilters(notice, filter)) items.set(notice.number, notice);
        }
      }
    }
    if (failed === urls.length) throw new PncpError(503, 'O PNCP está indisponível. Tente novamente em alguns minutos.');
    const payload: PncpSearchPage = {
      items: [...items.values()].sort((a, b) => (a.closingDate || '9999').localeCompare(b.closingDate || '9999') ||
        a.closingTime.localeCompare(b.closingTime) || a.number.localeCompare(b.number)),
      more: more && page < PNCP_PAGE_LIMIT,
      limited: more && page === PNCP_PAGE_LIMIT,
      incomplete: failed > 0,
    };
    res.json(payload);
  }));

  router.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (error instanceof PncpError) { res.status(error.status).json({ error: error.message }); return; }
    const status = (error as { status?: number } | null)?.status;
    if (status === 400 || status === 413) { res.status(status).json({ error: 'Dados de consulta inválidos.' }); return; }
    res.status(503).json({ error: 'A consulta está indisponível. Tente novamente em alguns minutos.' });
  });
  return router;
}
