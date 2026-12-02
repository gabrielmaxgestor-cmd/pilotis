import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { ActorRole } from '../types/pilotis';

const roles: ActorRole[] = ['Sócio', 'Responsável administrativo'];
const isActor = (value: unknown): value is ActorRole => roles.includes(value as ActorRole);
const ActorContext = createContext<{
  actor: ActorRole; choose: (value: ActorRole) => void; requestChange: () => void;
  prompt: boolean; confirmed: boolean; close: () => void;
} | null>(null);

function read(storage: 'localStorage' | 'sessionStorage', key: string) {
  try { return window[storage].getItem(key); } catch { return null; }
}

function write(storage: 'localStorage' | 'sessionStorage', key: string, value: string) {
  try { window[storage].setItem(key, value); } catch { /* Keep the choice in memory when storage is unavailable. */ }
}

export function ActorProvider({ uid, loginId, children, requireConfirmation = true }: {
  uid: string; loginId: string; children: ReactNode; requireConfirmation?: boolean;
}) {
  const key = 'pilotis.actor.' + uid;
  const sessionKey = key + '.login';
  const [actor, setActor] = useState<ActorRole>(() => {
    const remembered = read('localStorage', key);
    return isActor(remembered) ? remembered : 'Sócio';
  });
  const [confirmed, setConfirmed] = useState(() =>
    !requireConfirmation || (isActor(read('localStorage', key)) && read('sessionStorage', sessionKey) === loginId));
  const [prompt, setPrompt] = useState(!confirmed);
  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key === key && isActor(event.newValue)) setActor(event.newValue);
    };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, [key]);

  function choose(value: ActorRole) {
    if (!isActor(value)) return;
    setActor(value);
    write('localStorage', key, value);
    write('sessionStorage', sessionKey, loginId);
    setConfirmed(true);
    setPrompt(false);
  }
  return <ActorContext.Provider value={{ actor, choose, confirmed, prompt,
    requestChange: () => setPrompt(true), close: () => { if (confirmed) setPrompt(false); } }}>
    {children}
  </ActorContext.Provider>;
}

export function useActorSession() {
  const session = useContext(ActorContext);
  if (!session) throw new Error('Selecione quem está usando antes de registrar.');
  return session;
}

export function useActor() { return useActorSession().actor; }
