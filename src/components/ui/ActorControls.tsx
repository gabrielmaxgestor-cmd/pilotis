import { useEffect, useState, type ReactNode } from 'react';
import { useActorSession } from '../../hooks/useActor';
import { Button, Modal, Select } from './PilotisUI';
import type { ActorRole } from '../../types/pilotis';

export function ActorSelector() {
  const { actor, choose } = useActorSession();
  return <Select label="Quem está usando" value={actor} onChange={(event) => choose(event.target.value as ActorRole)}>
    <option>Sócio</option><option>Responsável administrativo</option>
  </Select>;
}

export function ActorGate({ children }: { children: ReactNode }) {
  const session = useActorSession();
  const [draft, setDraft] = useState(session.actor);
  useEffect(() => { if (session.prompt) setDraft(session.actor); }, [session.prompt, session.actor]);
  return <>
    {session.confirmed && children}
    <Modal open={session.prompt} onClose={session.close} title="Quem está usando" maxWidth="max-w-md">
      <form className="grid gap-4" onSubmit={(event) => { event.preventDefault(); session.choose(draft); }}>
        <Select label="Perfil de uso" value={draft} onChange={(event) => setDraft(event.target.value as ActorRole)}>
          <option>Sócio</option><option>Responsável administrativo</option>
        </Select>
        <Button type="submit">Confirmar perfil</Button>
      </form>
    </Modal>
  </>;
}
