import { lazy, Suspense, useRef, useState } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useActor } from '../hooks/useActor';
import { advanceGettingStarted, emptyGettingStarted, GETTING_STARTED_STEPS, type GettingStartedProgress, type GettingStartedStep } from '../domain/gettingStarted';
import { upsertCompanySettings } from '../services/pilotisService';
import type { CompanySettings, PilotisDataState } from '../types/pilotis';
import { AlertNote, Button } from '../components/ui/PilotisUI';
import { SettingsView } from './SettingsView';
const TeamView = lazy(() => import('./TeamView').then((module) => ({ default: module.TeamView })));

const tabs: Record<GettingStartedStep, string> = { company: 'Dados da empresa', access: 'Acesso inicial', charges: 'Encargos e meta', goals: 'Metas iniciais', import: 'Importar dados', team: '' };
export function GettingStartedView({ uid, data, companyEmail, initialStep, onExit }: {
  uid: string; data: PilotisDataState; companyEmail?: string | null; initialStep?: string; onExit: () => void;
}) {
  const actor = useActor();
  const [progress, setProgress] = useState<GettingStartedProgress>(() => ({ ...(data.settings?.gettingStarted || emptyGettingStarted()),
    ...(GETTING_STARTED_STEPS.some((step) => step.id === initialStep) ? { current: initialStep as GettingStartedStep } : {}) }));
  const [busy, setBusy] = useState(false);
  const [formBusy, setFormBusy] = useState(false);
  const lock = useRef(false);
  const [error, setError] = useState('');
  const step = GETTING_STARTED_STEPS.find((item) => item.id === progress.current)!;
  const index = GETTING_STARTED_STEPS.indexOf(step);
  async function persist(next: GettingStartedProgress, exit = false) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError('');
    try {
      // Read after the form commits so saving progress cannot overwrite fresh company fields.
      const snapshot = await getDoc(doc(db, 'companySettings', uid));
      const existing = snapshot.exists() ? { ...snapshot.data(), id: uid } as CompanySettings : null;
      await upsertCompanySettings(uid, actor, existing, { gettingStarted: next, ...(!existing ? { companyName: 'Minha empresa', city: '' } : {}) });
      setProgress(next);
      if (exit) onExit();
      else window.scrollTo({ top: 0, behavior: 'auto' });
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Não foi possível salvar o progresso. Tente novamente.'); }
    finally { lock.current = false; setBusy(false); }
  }
  const advance = (status: 'completed' | 'skipped') => persist(advanceGettingStarted(progress, step.id, status));
  return <section aria-label="Assistente de primeiros passos" className="grid gap-5">
    <header className="grid gap-2">
      <h1 className="text-2xl font-bold">Primeiros passos</h1>
      <p className="text-sm">Configure sua empresa em uma sessão. Você pode pular qualquer etapa e retomá-la aqui em Configurações.</p>
      <label className="text-sm font-semibold" htmlFor="getting-started-progress">{progress.completed.length} de 6 etapas concluídas · {progress.skipped.length} para depois</label>
      <progress id="getting-started-progress" className="w-full h-3" max={6} value={progress.completed.length} />
      <nav aria-label="Etapas dos primeiros passos" className="flex flex-wrap gap-2">
        {GETTING_STARTED_STEPS.map((item, itemIndex) => <button key={item.id} type="button" disabled={busy || formBusy} aria-current={item.id === step.id ? 'step' : undefined}
          className={'rounded-lg border px-3 py-2 text-sm ' + (item.id === step.id ? 'bg-[#1F3A5F] text-white' : 'bg-white')}
          onClick={() => { if (item.id !== step.id) void persist({ ...progress, current: item.id }); }}>
          {itemIndex + 1}. {item.title}{progress.completed.includes(item.id) ? ' ✓' : progress.skipped.includes(item.id) ? ' · depois' : ''}
        </button>)}
      </nav>
    </header>
    <div><h2 className="text-lg font-bold">{index + 1}. {step.title}</h2><p className="text-sm text-[#424D5D]">{step.why}</p></div>
    {error && <AlertNote tone="bad" title="Não foi possível salvar o progresso">{error} Os dados já confirmados nos formulários continuam salvos.</AlertNote>}
    <fieldset disabled={busy} className="min-w-0">
      {step.id === 'team' ? <><Suspense fallback={<p role="status">Carregando cadastro da equipe…</p>}><TeamView uid={uid} data={data} companyEmail={companyEmail} guided onGuidedBusy={setFormBusy} /></Suspense>
        <Button type="button" className="mt-4" disabled={formBusy || !data.employees.length} onClick={() => void advance('completed')}>Equipe cadastrada, continuar</Button></>
        : <SettingsView key={step.id} uid={uid} data={data} companyEmail={companyEmail} guidedStep={step.id} initialTab={tabs[step.id]} onGuidedSave={() => void advance('completed')} onGuidedBusy={setFormBusy} />}
    </fieldset>
    <footer className="flex flex-wrap gap-3 border-t pt-4">
      {index > 0 && <Button type="button" variant="secondary" disabled={busy || formBusy} onClick={() => void persist({ ...progress, current: GETTING_STARTED_STEPS[index - 1].id })}>Voltar</Button>}
      <Button type="button" variant="secondary" disabled={busy || formBusy} onClick={() => void advance('skipped')}>Pular por enquanto</Button>
      <Button type="button" variant="secondary" disabled={busy || formBusy} onClick={() => void persist({ ...progress, finished: true }, true)}>Continuar depois no Dashboard</Button>
      {index === 5 && <Button type="button" disabled={busy || formBusy} onClick={() => void persist({ ...progress, finished: true }, true)}>Ir para o Dashboard</Button>}
      {busy && <span role="status">Salvando progresso…</span>}
    </footer>
  </section>;
}
