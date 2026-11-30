import { useEffect, useState, type FormEvent } from 'react';
import { Button, Card, Input, Modal, RegisteredBySelect, Select } from '../../components/ui/PilotisUI';
import { DataList } from '../../components/ui/DataList';
import { formatBRL } from '../../domain/formatters';
import {
  parsePncpFilters, pncpNoticeLink, PNCP_SCOPES_LIMIT, PNCP_STATES, PNCP_VALUE_LIMIT, tenderDeadlineText,
  type PncpMunicipality, type PncpNotice, type PncpSearchPage,
} from '../../domain/pncp';
import { createRecord, deleteRecord, followPncpNotice, updateRecord } from '../../services/pilotisService';
import { loadPncpMunicipalities, SAVED_PNCP_SEARCH_LIMIT, searchPncp, subscribePncpSearches, type SavedPncpSearch } from '../../services/pncpService';
import type { ActorRole, Tender } from '../../types/pilotis';

type SearchDraft = { id: string; label: string; keywords: string; locations: string[]; min: string; max: string };
const blankSearch: SearchDraft = { id: '', label: '', keywords: '', locations: [], min: '', max: '' };
const sourceLinkClass = 'font-semibold text-[#1F3A5F] underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1F3A5F]';

function localityLabel(code: string, municipalities: ReadonlyMap<string, string>) {
  const [state, city] = code.split(':');
  return !city ? state + ' (UF inteira)' : (municipalities.get(city) || 'IBGE ' + city) + ' · ' + state;
}

export function PncpTenderSearch({ uid, tenders }: { uid: string; tenders: Tender[] }) {
  const [searches, setSearches] = useState<SavedPncpSearch[]>([]);
  const [loadState, setLoadState] = useState<'loading' | 'failed' | 'ready'>('loading');
  const [draft, setDraft] = useState<SearchDraft | null>(null);
  const [state, setState] = useState('');
  const [city, setCity] = useState('');
  const [municipalities, setMunicipalities] = useState<PncpMunicipality[]>([]);
  const [municipalityNames, setMunicipalityNames] = useState(() => new Map<string, string>());
  const [cityState, setCityState] = useState<'idle' | 'loading' | 'failed' | 'ready'>('idle');
  const [editError, setEditError] = useState('');
  const [saving, setSaving] = useState(false);
  const [actor, setActor] = useState<ActorRole>('Sócio');
  const [selected, setSelected] = useState<SavedPncpSearch | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<SavedPncpSearch | null>(null);
  const [querying, setQuerying] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [result, setResult] = useState<{ search: SavedPncpSearch; number: number; page: PncpSearchPage } | null>(null);
  const [notice, setNotice] = useState<PncpNotice | null>(null);
  const [followed, setFollowed] = useState<string[]>([]);
  const [feedback, setFeedback] = useState('');

  useEffect(() => subscribePncpSearches(uid, (items) => { setSearches(items); setLoadState('ready'); },
    () => setLoadState('failed')), [uid]);

  useEffect(() => {
    if (!state || !draft) return;
    const controller = new AbortController();
    void loadPncpMunicipalities(state, controller.signal).then(({ items }) => {
      if (controller.signal.aborted) return;
      setMunicipalities(items);
      setMunicipalityNames((previous) => new Map([...previous, ...items.map(({ id, name }) => [id, name] as const)]));
      setCityState('ready');
    }).catch(() => { if (!controller.signal.aborted) setCityState('failed'); });
    return () => controller.abort();
  }, [state, Boolean(draft)]);

  function openSearch(row?: SavedPncpSearch) {
    setEditError(''); setActor('Sócio'); setState(''); setCity(''); setMunicipalities([]); setCityState('idle');
    setDraft(row ? { id: row.id, label: row.label, keywords: row.keywords, locations: row.locations.split(','),
      min: row.minValue?.toString() ?? '', max: row.maxValue?.toString() ?? '' } : blankSearch);
  }

  function addLocality(code: string) {
    if (!draft || draft.locations.includes(code)) return;
    if (draft.locations.length >= PNCP_SCOPES_LIMIT) { setEditError('Selecione até cinco localidades por busca.'); return; }
    setDraft({ ...draft, locations: [...draft.locations, code] });
    setEditError('');
  }

  async function saveSearch(event: FormEvent) {
    event.preventDefault();
    if (!draft || saving) return;
    const label = draft.label.trim();
    const filters = parsePncpFilters({ keywords: draft.keywords, locations: draft.locations.join(','),
      minValue: draft.min.trim() ? Number(draft.min) : null, maxValue: draft.max.trim() ? Number(draft.max) : null });
    if (!label || !filters) { setEditError('Informe o nome e ao menos uma localidade. Confira a faixa de valores.'); return; }
    setSaving(true); setEditError(''); setFeedback('');
    try {
      const payload = { label, ...filters };
      const id = draft.id || await createRecord('pncpSearches', uid, actor, payload, 'Busca do PNCP cadastrada · ' + label);
      if (draft.id) await updateRecord('pncpSearches', id, uid, actor, payload, 'Busca do PNCP atualizada · ' + label);
      setDraft(null);
      setResult(null);
      setSearchError('');
      setSelected({ ...payload, id, ownerUid: uid, createdBy: actor, updatedBy: actor });
      setFeedback('Busca salva.');
    } catch { setEditError('Não foi possível salvar a busca. Tente novamente.'); }
    finally { setSaving(false); }
  }

  async function runSearch(search: SavedPncpSearch, number: number) {
    if (querying) return;
    setQuerying(true); setSearchError(''); setFeedback('');
    try { setResult({ search, number, page: await searchPncp(search, number) }); }
    catch (error) { setSearchError(error instanceof Error ? error.message : 'Não foi possível consultar o PNCP.'); }
    finally { setQuerying(false); }
  }

  async function deleteSearch(event: FormEvent) {
    event.preventDefault();
    if (!confirmDelete || saving) return;
    setEditError(''); setSaving(true);
    try {
      await deleteRecord('pncpSearches', confirmDelete.id, uid, actor, 'Busca do PNCP excluída · ' + confirmDelete.label);
      if (selected?.id === confirmDelete.id) setSelected(null);
      if (result?.search.id === confirmDelete.id) setResult(null);
      setConfirmDelete(null);
      setFeedback('Busca excluída.');
    } catch { setEditError('Não foi possível excluir a busca. Tente novamente.'); }
    finally { setSaving(false); }
  }

  async function follow(event: FormEvent) {
    event.preventDefault();
    if (!notice || saving) return;
    setEditError(''); setSaving(true);
    try {
      const saved = await followPncpNotice(uid, actor, notice);
      setFollowed((items) => [...items, notice.number]);
      setNotice(null);
      setFeedback(saved.created ? 'Edital cadastrado em Editais acompanhados, com prazos e checklist.' : 'Este edital já está em acompanhamento.');
    } catch { setEditError('Não foi possível acompanhar o edital. Tente novamente.'); }
    finally { setSaving(false); }
  }

  function changeDraft(changes: Partial<SearchDraft>) {
    setDraft((previous) => previous ? { ...previous, ...changes } : previous);
  }

  const followedNumbers = new Set([...followed, ...tenders.map((row) => row.pncpNumber).filter(Boolean)]);
  const activeSearch = searches.find((row) => row.id === selected?.id) || selected;
  return <Card className="min-w-0 lg:col-span-3" title="Buscar editais no PNCP"
    actions={<Button size="sm" onClick={() => openSearch()} disabled={loadState !== 'ready' || querying || searches.length >= SAVED_PNCP_SEARCH_LIMIT}>Nova busca</Button>}>
    <p className="text-sm text-[#424D5D]">Editais com prazo para propostas nos próximos 60 dias. As localidades são as informadas pelo órgão no PNCP. Horários de Brasília.</p>
    {loadState === 'loading' && <p role="status" className="text-sm">Carregando buscas salvas…</p>}
    {loadState === 'failed' && <p role="alert" className="text-sm text-[#B42318]">Não foi possível carregar as buscas salvas.</p>}
    {loadState === 'ready' && !searches.length && !activeSearch && <p className="text-sm text-[#424D5D]">Nenhuma busca salva.</p>}
    {searches.length >= SAVED_PNCP_SEARCH_LIMIT && <p className="text-sm">Exclua uma busca para criar outra. Limite de 50 buscas salvas.</p>}
    {(searches.length > 0 || activeSearch) && <div className="flex flex-wrap items-end gap-2">
      <Select label="Buscas salvas" value={activeSearch?.id ?? ''} className="min-w-52" disabled={querying}
        onChange={(event) => {
          setSelected(searches.find((row) => row.id === event.target.value) ?? null);
          setResult(null); setSearchError(''); setFeedback('');
        }}>
        <option value="">Selecione uma busca</option>
        {searches.map((row) => <option key={row.id} value={row.id}>{row.label}</option>)}
        {activeSearch && !searches.some((row) => row.id === activeSearch.id) && <option value={activeSearch.id}>{activeSearch.label}</option>}
      </Select>
      <Button size="sm" disabled={!activeSearch || querying} onClick={() => activeSearch && void runSearch(activeSearch, 1)}>
        {querying ? 'Consultando…' : 'Consultar PNCP'}
      </Button>
      <Button size="sm" variant="secondary" disabled={!activeSearch || querying} onClick={() => activeSearch && openSearch(activeSearch)}>Editar busca</Button>
      <Button size="sm" variant="text" disabled={!activeSearch || querying} onClick={() => {
        setEditError(''); setActor('Sócio'); setConfirmDelete(activeSearch);
      }}>Excluir busca</Button>
    </div>}
    {searchError && <p role="alert" className="text-sm text-[#B42318]">{searchError}</p>}
    {feedback && <p role="status" className="text-sm text-[#1D6849]">{feedback}</p>}

    {result && <section className="grid min-w-0 gap-3" aria-label="Resultados da busca no PNCP" aria-busy={querying}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="break-words text-sm font-semibold">{result.search.label} · página {result.number}</h3>
        <div className="flex flex-wrap gap-2">
          {result.number > 1 && <Button size="sm" variant="secondary" disabled={querying}
            onClick={() => void runSearch(result.search, result.number - 1)}>Página anterior</Button>}
          {result.page.more && <Button size="sm" variant="secondary" disabled={querying}
            onClick={() => void runSearch(result.search, result.number + 1)}>Próxima página no PNCP</Button>}
        </div>
      </div>
      {result.page.incomplete && <p role="status" className="text-sm text-[#8A5200]">Consulta parcial. Algumas localidades não responderam. Consulte a busca novamente.</p>}
      {result.page.limited && <p className="text-sm text-[#8A5200]">Limite de páginas desta busca atingido. Refine a localidade para consultar uma área menor.</p>}
      <DataList caption="Editais encontrados no PNCP" rows={result.page.items} keyExtractor={(row) => row.number}
        emptyTitle="Nenhum edital neste recorte" emptyDescription={result.page.more ? 'Continue na próxima página para verificar outros editais.' : 'Revise as palavras-chave, as localidades ou a faixa de valores.'}
        columns={[
          { key: 'agency', header: 'Órgão', render: (row) => <div className="break-words">{row.agency}
            {(row.city || row.state) && <p className="text-xs text-[#424D5D]">{[row.city, row.state].filter(Boolean).join(' · ')}</p>}</div> },
          { key: 'object', header: 'Objeto', render: (row) => <div className="max-w-2xl break-words">
            {row.objectTitle}
            <a className={sourceLinkClass + ' mt-1 block w-fit'} href={pncpNoticeLink(row.number)} target="_blank" rel="noopener noreferrer"
              aria-label={'Abrir edital ' + row.number + ' no PNCP'}>{row.number}</a>
          </div> },
          { key: 'estimatedValue', header: 'Valor estimado', numeric: true, render: (row) => formatBRL(row.estimatedValue) },
          { key: 'opening', header: 'Abertura', render: (row) => tenderDeadlineText(row.openingDate, row.openingTime) },
          { key: 'closing', header: 'Prazo final', render: (row) => tenderDeadlineText(row.closingDate, row.closingTime) },
          { key: 'action', header: 'Ação', render: (row) => followedNumbers.has(row.number) ? <span className="text-sm font-semibold">Acompanhando</span> :
            <Button size="sm" variant="secondary" aria-label={'Acompanhar edital ' + row.number} onClick={() => {
              setEditError(''); setActor('Sócio'); setNotice(row);
            }}>Acompanhar</Button> },
        ]} />
    </section>}

    <Modal open={Boolean(draft)} onClose={() => { if (!saving) setDraft(null); }} title={draft?.id ? 'Editar busca no PNCP' : 'Nova busca no PNCP'}>
      {draft && <form className="grid gap-4" onSubmit={saveSearch}>
        <Input label="Nome da busca" required maxLength={80} value={draft.label} onChange={(event) => changeDraft({ label: event.target.value })} />
        <Input label="Palavras-chave separadas por vírgula" maxLength={200} value={draft.keywords}
          placeholder="obra, reforma, construção" onChange={(event) => changeDraft({ keywords: event.target.value })} />
        <fieldset className="grid gap-2 rounded-lg border border-[#E4E1DA] p-3">
          <legend className="px-1 text-sm font-semibold">Localidades de interesse</legend>
          <div className="flex flex-wrap items-end gap-2">
            <Select label="UF" value={state} onChange={(event) => {
              setState(event.target.value); setCity(''); setMunicipalities([]); setCityState(event.target.value ? 'loading' : 'idle');
            }}>
              <option value="">Selecione</option>
              {PNCP_STATES.map((uf) => <option key={uf}>{uf}</option>)}
            </Select>
            <Button size="sm" variant="secondary" disabled={!state || draft.locations.includes(state)} onClick={() => addLocality(state)}>Adicionar UF inteira</Button>
          </div>
          {cityState === 'loading' && <p role="status" className="text-sm">Carregando municípios do IBGE…</p>}
          {cityState === 'ready' && <div className="flex flex-wrap items-end gap-2">
            <Select label="Município" value={city} onChange={(event) => setCity(event.target.value)}>
              <option value="">Selecione</option>
              {municipalities.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </Select>
            <Button size="sm" variant="secondary" disabled={!city || draft.locations.includes(state + ':' + city)}
              onClick={() => addLocality(state + ':' + city)}>Adicionar município</Button>
          </div>}
          {cityState === 'failed' && <div className="grid gap-2">
            <p role="status" className="text-sm">Lista do IBGE indisponível. Informe o código de município com sete dígitos.</p>
            <div className="flex flex-wrap items-end gap-2">
              <Input label="Código IBGE do município" inputMode="numeric" maxLength={7} value={city} onChange={(event) => setCity(event.target.value)} />
              <Button size="sm" variant="secondary" disabled={!/^[1-5]\d{6}$/.test(city)} onClick={() => addLocality(state + ':' + city)}>Adicionar município</Button>
            </div>
          </div>}
          {draft.locations.length > 0 && <ul className="flex flex-wrap gap-x-3 gap-y-1">
            {draft.locations.map((code) => <li key={code} className="flex flex-wrap items-center gap-1 text-sm">
              {localityLabel(code, municipalityNames)}
              <Button size="sm" variant="text" aria-label={'Remover ' + localityLabel(code, municipalityNames)}
                onClick={() => changeDraft({ locations: draft.locations.filter((location) => location !== code) })}>Remover</Button>
            </li>)}
          </ul>}
        </fieldset>
        <div className="grid gap-3 sm:grid-cols-2">
          <Input type="number" min={0} max={PNCP_VALUE_LIMIT} step={0.01} label="Valor mínimo (R$)" value={draft.min}
            onChange={(event) => changeDraft({ min: event.target.value })} />
          <Input type="number" min={0} max={PNCP_VALUE_LIMIT} step={0.01} label="Valor máximo (R$)" value={draft.max}
            onChange={(event) => changeDraft({ max: event.target.value })} />
        </div>
        <RegisteredBySelect id="pncp-search-actor" value={actor} onChange={setActor} />
        {editError && <p role="alert" className="text-sm text-[#B42318]">{editError}</p>}
        <Button type="submit" className="justify-self-end" disabled={saving}>{saving ? 'Salvando…' : 'Salvar busca'}</Button>
      </form>}
    </Modal>

    <Modal open={Boolean(notice)} onClose={() => { if (!saving) setNotice(null); }} title="Acompanhar edital do PNCP">
      {notice && <form className="grid gap-3" onSubmit={follow}>
        <p className="text-sm font-semibold">{notice.agency} · {notice.number}</p>
        <p className="break-words text-sm">{notice.objectTitle}</p>
        <p className="text-sm">Prazo final · {tenderDeadlineText(notice.closingDate, notice.closingTime)}</p>
        <RegisteredBySelect id="pncp-follow-actor" value={actor} onChange={setActor} />
        {editError && <p role="alert" className="text-sm text-[#B42318]">{editError}</p>}
        <Button type="submit" className="justify-self-end" disabled={saving}>{saving ? 'Cadastrando…' : 'Acompanhar'}</Button>
      </form>}
    </Modal>

    <Modal open={Boolean(confirmDelete)} onClose={() => { if (!saving) setConfirmDelete(null); }} title="Excluir busca do PNCP">
      {confirmDelete && <form className="grid gap-3" onSubmit={deleteSearch}>
        <p className="break-words text-sm">{confirmDelete.label}</p>
        <RegisteredBySelect id="pncp-delete-actor" value={actor} onChange={setActor} />
        {editError && <p role="alert" className="text-sm text-[#B42318]">{editError}</p>}
        <Button type="submit" className="justify-self-end" disabled={saving}>{saving ? 'Excluindo…' : 'Excluir busca'}</Button>
      </form>}
    </Modal>
  </Card>;
}
