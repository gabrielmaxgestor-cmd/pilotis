import { deleteToken, getMessaging, getToken, isSupported } from 'firebase/messaging';
import { auth } from '../lib/firebase';
import type { ActorRole } from '../types/pilotis';

const storageKey = 'pilotis-notice-device';
export function isNoticeDeviceEnabled() {
  try { return Boolean(localStorage.getItem(storageKey)); }
  catch { return false; }
}

async function api(path: string, body?: object) {
  const token = await auth.currentUser?.getIdToken();
  if (!token) throw new Error('Entre no Pilotis para configurar o dispositivo.');
  const response = await fetch('/api/notifications/' + path, {
    method: body ? 'POST' : 'GET', cache: 'no-store',
    headers: { Authorization: 'Bearer ' + token, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) throw new Error('O servidor não conseguiu atualizar o dispositivo.');
  return response;
}

export async function setNoticeDevice(enabled: boolean, actor: ActorRole) {
  const previous = localStorage.getItem(storageKey);
  if (!enabled) {
    if (previous) await api('device', { token: previous, enabled: false, actor });
    localStorage.removeItem(storageKey);
    if (await isSupported()) await deleteToken(getMessaging(auth.app)).catch(() => undefined);
    return;
  }
  if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) {
    throw new Error('Abra o Pilotis instalado em um navegador compatível com notificações.');
  }
  if (await Notification.requestPermission() !== 'granted') throw new Error('Autorize as notificações no aparelho.');
  if (!await isSupported()) throw new Error('Este navegador não oferece suporte ao push do Firebase.');
  const config = await (await api('config')).json() as { vapidKey?: string };
  if (!config.vapidKey) throw new Error('Configure a chave pública de Web Push do Firebase no servidor.');
  const registration = await navigator.serviceWorker.getRegistration();
  if (!registration?.active) throw new Error('Instale o Pilotis, reabra o aplicativo e tente novamente.');
  const token = await getToken(getMessaging(auth.app), { vapidKey: config.vapidKey, serviceWorkerRegistration: registration });
  if (previous && previous !== token) await api('device', { token: previous, enabled: false, actor });
  await api('device', { token, enabled, actor });
  localStorage.setItem(storageKey, token);
}
