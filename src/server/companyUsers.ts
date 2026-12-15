import express from 'express';
import type { Auth } from 'firebase-admin/auth';
import { hasTemporaryPartnerAccess, isPilotisPartner } from '../config/companyIdentity.ts';

type CompanyAuth = Pick<Auth, 'verifyIdToken' | 'createUser' | 'setCustomUserClaims' | 'updateUser' | 'deleteUser'>;

export function createCompanyUsersRouter(getAuth: () => CompanyAuth) {
  const router = express.Router();
  router.post('/', async (req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    const token = /^Bearer\s+(\S+)$/i.exec(req.get('Authorization') ?? '')?.[1];
    if (!token) { res.sendStatus(401); return; }
    try {
      const user = await getAuth().verifyIdToken(token, true);
      if (!isPilotisPartner(user) || (user.email_verified !== true && !hasTemporaryPartnerAccess(user))) {
        res.status(403).json({ error: 'Somente a conta do sócio da Pilotis pode cadastrar usuários.' });
        return;
      }
      next();
    } catch {
      res.status(401).json({ error: 'Não foi possível confirmar a sessão do sócio. Entre novamente.' });
    }
  }, express.json({ limit: '4kb' }), async (req, res) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = req.body?.password;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
      res.status(400).json({ error: 'Informe um e-mail válido.' });
      return;
    }
    if (typeof password !== 'string' || password.length < 8 || password.length > 128 || !password.trim()) {
      res.status(400).json({ error: 'Use uma senha de 8 a 128 caracteres.' });
      return;
    }
    try {
      const auth = getAuth();
      // A conta só pode entrar depois de receber a autorização assinada pelo Firebase.
      const account = await auth.createUser({ email, password, disabled: true, emailVerified: false });
      try {
        await auth.setCustomUserClaims(account.uid, { pilotisAdminEmail: email });
        await auth.updateUser(account.uid, { disabled: false });
      } catch (error) {
        await auth.deleteUser(account.uid);
        throw error;
      }
      res.status(201).json({ email });
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code === 'auth/email-already-exists') {
        res.status(409).json({ error: 'Este e-mail já possui uma conta. Use outro endereço ou recupere a senha no login.' });
      } else if (code === 'auth/invalid-password' || code === 'auth/password-does-not-meet-requirements') {
        res.status(400).json({ error: 'Escolha uma senha mais forte e tente novamente.' });
      } else if (code === 'auth/invalid-email') {
        res.status(400).json({ error: 'Informe um e-mail válido.' });
      } else {
        res.status(503).json({ error: 'Não foi possível cadastrar o usuário agora.' });
      }
    }
  });
  return router;
}
