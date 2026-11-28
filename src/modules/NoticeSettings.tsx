import { useEffect, useState } from 'react';
import { Button, Card, RegisteredBySelect } from '../components/ui/PilotisUI';
import { DEFAULT_NOTICE_PREFERENCES, NOTICE_TYPES, validNoticePreferences, type NoticeType } from '../domain/externalNotices';
import { isNoticeDeviceEnabled, setNoticeDevice } from '../services/noticeDevices';
import { upsertCompanySettings } from '../services/pilotisService';
import type { ActorRole, CompanySettings } from '../types/pilotis';

const input = 'w-fit rounded-lg border border-[#E4E1DA] bg-white px-3 py-2 focus-visible:ring-2 focus-visible:ring-[#1F3A5F]';

export function NoticeSettings({ uid, settings }: { uid: string; settings: CompanySettings | null }) {
  const configured = settings?.noticePreferences ?? DEFAULT_NOTICE_PREFERENCES;
  const [prefs, setPrefs] = useState(configured);
  const [actor, setActor] = useState<ActorRole>('Responsável administrativo');
  const [device, setDevice] = useState(isNoticeDeviceEnabled);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [failure, setFailure] = useState('');
  useEffect(() => setPrefs(configured), [configured]);

  async function perform(action: () => Promise<void>, success: string) {
    setBusy(true); setFeedback(''); setFailure('');
    try { await action(); setFeedback(success); }
    catch (error) { setFailure(error instanceof Error ? error.message : 'Não foi possível salvar.'); }
    finally { setBusy(false); }
  }

  return <Card title="Avisos por e-mail e push">
    <form className="grid max-w-xl gap-4 text-sm" onSubmit={(event) => {
      event.preventDefault();
      if (busy) return;
      void perform(async () => {
        if (!validNoticePreferences(prefs)) throw new Error('Confira o horário e a antecedência.');
        await upsertCompanySettings(uid, actor, settings, { noticePreferences: prefs });
      }, 'Preferências salvas.');
    }}>
      <label className="flex items-center gap-2"><input type="checkbox" checked={prefs.email}
        onChange={(event) => setPrefs({ ...prefs, email: event.target.checked })} /> Enviar resumo diário ao e-mail da empresa</label>
      <label className="grid gap-1 font-semibold">Horário do resumo (Brasília)
        <input className={input} type="time" required value={prefs.time}
          onChange={(event) => setPrefs({ ...prefs, time: event.target.value })} />
      </label>
      <label className="flex items-center gap-2"><input type="checkbox" checked={prefs.push}
        onChange={(event) => setPrefs({ ...prefs, push: event.target.checked })} /> Enviar avisos urgentes por push</label>
      <fieldset className="grid gap-2 rounded-lg border border-[#E4E1DA] p-3">
        <legend className="px-1 font-semibold">Tipos de aviso</legend>
        {(Object.keys(NOTICE_TYPES) as NoticeType[]).map((type) => <label key={type} className="flex items-center gap-2">
          <input type="checkbox" checked={prefs.types[type]} onChange={(event) =>
            setPrefs({ ...prefs, types: { ...prefs.types, [type]: event.target.checked } })} /> {NOTICE_TYPES[type]}
        </label>)}
        <label className="grid gap-1 font-semibold">Antecedência dos vencimentos e certidões (dias)
          <input className={input} type="number" min={0} max={30} step={1} required
            value={Number.isNaN(prefs.leadDays) ? '' : prefs.leadDays}
            onChange={(event) => setPrefs({ ...prefs, leadDays: event.target.valueAsNumber })} />
        </label>
      </fieldset>
      <RegisteredBySelect id="external-notice-actor" value={actor} onChange={setActor} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy}>Salvar preferências</Button>
        <Button variant="secondary" disabled={busy} onClick={() => void perform(async () => {
          await setNoticeDevice(!device, actor);
          setDevice(!device);
        }, device ? 'Push desativado neste aparelho.' : 'Aparelho registrado para receber push.')}>
          {device ? 'Desativar push neste aparelho' : 'Ativar push neste aparelho'}
        </Button>
      </div>
      <p className="text-[#424D5D]">Para receber push, ative o canal e registre cada aparelho pelo Pilotis instalado.</p>
      {feedback && <p role="status" className="text-[#1D6849]">{feedback}</p>}
      {failure && <p role="alert" className="text-[#B42318]">{failure}</p>}
    </form>
  </Card>;
}
