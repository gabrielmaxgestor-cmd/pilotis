import { createContext, useContext, type ReactNode } from 'react';
import type { ActorRole } from '../types/pilotis';

const ActorContext = createContext<ActorRole | null>(null);

export function ActorProvider({ actor, children }: { actor: ActorRole; children: ReactNode }) {
  return <ActorContext.Provider value={actor}>{children}</ActorContext.Provider>;
}

export function useActor() {
  const actor = useContext(ActorContext);
  if (!actor) throw new Error('Entre na sua conta para registrar.');
  return actor;
}
