import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import express from 'express';
import { createPncpRouter } from '../../server/pncpRoutes';
import { parsePncpFilters, pncpNoticeLink, tenderDeadlineText } from '../pncp';

const number = '12345678000123-1-000001/2027';
const notice = {
  numeroControlePNCP: number, orgaoEntidade: { razaoSocial: 'Órgão em teste' }, objetoCompra: 'Execução de obras de CONSTRUÇÃO',
  unidadeOrgao: { ufSigla: 'RJ', municipioNome: 'Valença' }, situacaoCompraId: 1, tipoInstrumentoConvocatorioCodigo: 1,
  valorTotalEstimado: 240000, dataAberturaProposta: '2027-01-04T08:30:00', dataEncerramentoProposta: '2027-01-22T17:45:00',
};

test('consulta PNCP valida a conta, mapeia filtros e prazos, pagina e reutiliza o cache', async (context) => {
  const email = 'pilotis@example.invalid';
  const urls: URL[] = [];
  let now = Date.parse('2027-01-01T16:00:00Z');
  const app = express();
  app.use('/api/pncp', createPncpRouter({
    authorizedEmail: email, verifyToken: async (token) => ({ uid: 'test', email, email_verified: token === 'authorized' }),
    now: () => now,
    fetcher: async (input, options) => {
      assert.deepEqual(options.headers, { Accept: 'application/json' });
      const url = new URL(String(input));
      urls.push(url);
      if (url.hostname === 'servicodados.ibge.gov.br') return Response.json([{ id: 3306107, nome: 'Valença' }]);
      assert.equal(url.origin + url.pathname, 'https://pncp.gov.br/api/consulta/v1/contratacoes/proposta');
      assert.equal(url.searchParams.has('codigoModalidadeContratacao'), false);
      if (url.searchParams.get('uf') === 'SP') return new Response(null, { status: 204 });
      return Response.json({
        data: [notice, { ...notice, numeroControlePNCP: '12345678000123-1-000002/2027', objetoCompra: 'Arte' },
          { ...notice, numeroControlePNCP: '12345678000123-1-000003/2027', valorTotalEstimado: 0 },
          { ...notice, numeroControlePNCP: '12345678000123-1-000004/2027', tipoInstrumentoConvocatorioCodigo: 2 },
          { ...notice, numeroControlePNCP: '12345678000123-1-000005/2027', situacaoCompraId: 4 }],
        totalPaginas: 2,
      });
    },
  }));
  const listener = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve, reject) => listener.once('listening', resolve).once('error', reject));
  context.after(() => new Promise<void>((resolve) => listener.close(() => resolve())));
  const baseUrl = 'http://127.0.0.1:' + (listener.address() as AddressInfo).port + '/api/pncp/';
  const filter = { keywords: 'reforma, construcao', locations: 'RJ:3306107,SP', minValue: 200000, maxValue: 300000 };
  const post = (body: object, token = 'authorized') => fetch(baseUrl + 'search', { method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  assert.equal((await post({ filter, page: 1 }, 'unverified')).status, 401);
  assert.equal((await post({ filter: { ...filter, locations: 'https://example.invalid' }, page: 1 })).status, 400);
  assert.equal(urls.length, 0);
  const response = await post({ filter, page: 1 });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  const page = await response.json();
  assert.deepEqual({ more: page.more, incomplete: page.incomplete, ids: page.items.map((row) => row.number) }, { more: true, incomplete: false, ids: [number] });
  assert.equal(page.items[0].openingDate, '2027-01-04');
  assert.equal(page.items[0].closingTime, '17:45:00');
  assert.equal(page.items[0].estimatedValue, 240000);
  assert.equal(pncpNoticeLink(number), 'https://pncp.gov.br/app/editais/12345678000123/2027/1');
  assert.equal(tenderDeadlineText(page.items[0].closingDate, page.items[0].closingTime), '22/01/2027 às 17:45');
  assert.equal(urls.length, 2);
  assert.deepEqual(urls.map((url) => url.searchParams.get('uf')), ['RJ', 'SP']);
  for (const url of urls) {
    assert.equal(url.searchParams.get('codigoMunicipioIbge'), url.searchParams.get('uf') === 'RJ' ? '3306107' : null);
    assert.equal(url.searchParams.get('dataFinal'), '20270302');
    assert.equal(url.searchParams.get('tamanhoPagina'), '50');
  }
  const withoutRange = await (await post({ filter: { ...filter, minValue: null, maxValue: null }, page: 1 })).json();
  assert.equal(withoutRange.items.length, 2);
  assert.equal(withoutRange.items.find((row) => row.number.endsWith('000003/2027')).estimatedValue, null);
  assert.equal(urls.length, 2, 'Filtros de palavra-chave e valor reaproveitam a mesma página externa');
  const nextPage = await (await post({ filter, page: 2 })).json();
  assert.equal(nextPage.more, false);
  assert.equal(urls.length, 4);
  now += 10 * 60_000 + 100;
  await post({ filter, page: 1 });
  assert.equal(urls.length, 6);
  const municipality = await fetch(baseUrl + 'municipalities?uf=RJ', { headers: { Authorization: 'Bearer authorized' } });
  assert.deepEqual(await municipality.json(), { items: [{ id: '3306107', name: 'Valença' }] });
  now = Date.parse('2027-01-22T20:44:59Z');
  const beforeClosing = await (await post({ filter, page: 1 })).json();
  assert.deepEqual(beforeClosing.items.map((row) => row.number), [number]);
  const callsBeforeClosing = urls.length;
  now += 1000;
  const afterClosing = await (await post({ filter, page: 1 })).json();
  assert.deepEqual(afterClosing.items, []);
  assert.equal(urls.length, callsBeforeClosing, 'O prazo expira mesmo quando a página vem do cache');
});

test('validação de busca aceita faixas abertas e rejeita faixas invertidas', () => {
  assert.ok(parsePncpFilters({ keywords: '', locations: 'RJ,SP', minValue: 0, maxValue: null }));
  assert.equal(parsePncpFilters({ keywords: 'obra', locations: 'RJ', minValue: 1000, maxValue: 900 }), null);
});
