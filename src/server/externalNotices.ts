import { hasTemporaryPartnerAccess, companyOwner, companyRole } from '../config/companyIdentity.ts';
import { activePilotisData } from '../domain/recordLifecycle.ts';
import { createHash, timingSafeEqual } from 'node:crypto';
import express, { type Request, type Response, type NextFunction } from 'express';
import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { externalNotices, noticeClock, validNoticePreferences, type ExternalNotice } from '../domain/externalNotices.ts';
import { readCompanyData } from './aiStore.ts';
import type { AiTopic } from '../domain/aiContext.ts';
import type { ActorRole } from '../types/pilotis.ts';

type Identity = { uid?: string; email?: string; email_verified?: boolean };
type RouterOptions = {
  database: () => Firestore;
  authorizedEmail: string;
  verifyToken: (token: string) => Promise<Identity>;
  companyUser: () => Promise<Identity>;
  push: (token: string, notice: ExternalNotice) => Promise<unknown>;
  settings: () => { secret?: string; origin?: string; vapidKey?: string };
  now?: () => Date;
};

const hash = (key: string) => createHash('sha256').update(key).digest('hex');
const documentId = /^[A-Za-z0-9_-]{1,128}$/;
const deviceToken = /^[\w:-]{20,4096}$/;
const owned = (user: Identity | null, email: string) => Boolean(user?.uid && documentId.test(user.uid) &&
  (user.email_verified === true || hasTemporaryPartnerAccess(user)) && companyRole(user.email, email));
const bearer = (req: Request) => /^Bearer\s+(\S+)$/i.exec(req.get('Authorization') ?? '')?.[1] ?? '';
const actorOf = (value: unknown): ActorRole | null => value === 'Sócio' || value === 'Responsável administrativo' ? value : null;

function dispatch(db: Firestore, uid: string, key: string) {
  return db.collection('externalNotices').doc(uid).collection('dispatches').doc(hash(key));
}

export async function claimNotice(db: Firestore, uid: string, key: string) {
  try {
    await dispatch(db, uid, key).create({
      createdAt: FieldValue.serverTimestamp(),
    });
    return true;
  } catch (error) {
    const code = (error as { code?: number }).code;
    if (code === 6) return false;
    throw error;
  }
}

export async function collectNewNotices(rows: ExternalNotice[], claim: (key: string) => Promise<boolean>) {
  const selected: ExternalNotice[] = [];
  for (const row of rows) if (await claim(row.key)) selected.push(row);
  return selected;
}

export function createExternalNoticeRouter(options: RouterOptions) {
  const router = express.Router();
  const handle = (callback: (req: Request, res: Response) => Promise<void>) =>
    (req: Request, res: Response, next: NextFunction) => void callback(req, res).catch(next);
  router.use((_req, res, next) => { res.set('Cache-Control', 'private, no-store'); next(); });
  router.post('/run', handle(async (req, res) => {
    const { secret, origin } = options.settings();
    if (!secret || secret.length < 32 || !timingSafeEqual(Buffer.from(hash(secret)), Buffer.from(hash(bearer(req))))) {
      res.sendStatus(401); return;
    }
    const base = new URL(origin ?? '');
    if (base.protocol !== 'https:' || base.username || base.password) { res.sendStatus(503); return; }
    const user = await options.companyUser();
    if (!owned(user, options.authorizedEmail)) { res.sendStatus(403); return; }
    const uid = user.uid!;
    const db = options.database();
    const preferences = (await db.collection('companySettings').doc(uid).get()).get('noticePreferences');
    if (!validNoticePreferences(preferences) || (!preferences.email && !preferences.push) ||
      !Object.values(preferences.types).some(Boolean)) { res.json({ email: null, pushed: 0 }); return; }

    const clock = noticeClock(options.now?.() ?? new Date());
    const claim = (key: string) => claimNotice(db, uid, key);
    const dailyKey = 'daily:' + clock.date;
    const pushKey = 'push-hour:' + clock.date + ':' + clock.hour;
    const mailDue = preferences.email && clock.time >= preferences.time &&
      !(await dispatch(db, uid, dailyKey).get()).exists;
    const devices = db.collection('externalNotices').doc(uid).collection('devices');
    const pushDue = preferences.push && !(await dispatch(db, uid, pushKey).get()).exists;
    const deviceRows = pushDue ? (await devices.limit(100).get()).docs : [];
    if (pushDue && !deviceRows.length) await claim(pushKey);
    if (!mailDue && !deviceRows.length) { res.json({ email: null, pushed: 0 }); return; }

    const topics = new Set<AiTopic>();
    if (preferences.types.cash) topics.add('forecast');
    if (preferences.types.due || preferences.types.overdue) { topics.add('finance'); topics.add('debts'); }
    if (preferences.types.overdue) topics.add('stages');
    if (preferences.types.certificates || preferences.types.due || preferences.types.overdue) topics.add('compliance');
    const data = activePilotisData(await readCompanyData(db, uid, topics));
    const candidates = externalNotices(data, preferences, clock.date);
    const mail = mailDue && await claim(dailyKey) ? await collectNewNotices(candidates, (key) => claim('email:' + key)) : [];
    let pushed = 0;
    for (const device of deviceRows.length && await claim(pushKey) ? deviceRows : []) {
      const token = device.get('token');
      if (typeof token !== 'string' || !deviceToken.test(token)) continue;
      for (const notice of candidates) {
        if (!notice.urgent || !await claim('push:' + device.id + ':' + notice.key)) continue;
        try { await options.push(token, notice); pushed++; }
        catch (error) {
          const code = (error as { code?: string }).code;
          if (code === 'messaging/registration-token-not-registered' || code === 'messaging/invalid-registration-token') {
            await device.ref.delete();
            break;
          }
          console.warn('Aviso push não confirmado pelo FCM.', code ?? 'unknown');
        }
      }
    }
    res.json({
      email: mail.length ? { to: options.authorizedEmail, subject: 'Pilotis · Resumo diário',
        body: mail.map((row) => row.title + '\n' + new URL(row.path, base.origin).href).join('\n\n') } : null,
      pushed,
    });
  }));

  router.use((req, res, next) => void (async () => {
    const token = bearer(req);
    const user = token ? await options.verifyToken(token).catch(() => null) : null;
    if (!owned(user, options.authorizedEmail)) { res.sendStatus(401); return; }
    res.locals.uid = companyOwner({ uid: user!.uid!, email: user!.email });
    res.locals.actor = companyRole(user!.email, options.authorizedEmail);
    next();
  })().catch(next));
  router.get('/config', (_req, res) => res.json({ vapidKey: options.settings().vapidKey ?? '' }));
  router.post('/device', express.json({ limit: '8kb' }), handle(async (req, res) => {
    const { token, enabled } = req.body ?? {};
    const actor = actorOf(res.locals.actor);
    if (typeof token !== 'string' || !deviceToken.test(token) || typeof enabled !== 'boolean' || !actor) {
      res.status(400).json({ error: 'Confira o dispositivo e o responsável.' }); return;
    }
    const ref = options.database().collection('externalNotices').doc(res.locals.uid).collection('devices').doc(hash(token));
    if (enabled) await ref.set({ token, updatedBy: actor, updatedAt: FieldValue.serverTimestamp() });
    else await ref.delete();
    res.sendStatus(204);
  }));
  router.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.warn('Falha na operação de avisos.', (error as { code?: string })?.code ?? 'unknown');
    res.status(503).json({ error: 'Não foi possível concluir a operação de avisos.' });
  });
  return router;
}
