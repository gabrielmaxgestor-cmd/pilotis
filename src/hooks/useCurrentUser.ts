import { useCallback, useEffect, useState } from 'react';
import {
  onAuthStateChanged,
  sendEmailVerification,
  signOut,
  type User,
} from 'firebase/auth';
import { hasRegisteredLogin, isAuthorizedCompanyEmail } from '../config/companyAuth';
import { hasTemporaryPartnerAccess } from '../config/companyIdentity';
import { auth } from '../lib/firebase';

export type AuthIssue = 'unauthorized_email' | 'email_not_verified' | 'pending_access' | null;
export type VerificationEmailResult = 'sent' | 'already-verified';

export interface CurrentUserState {
  user: User | null;
  loading: boolean;
  isAuthorized: boolean;
  authIssue: AuthIssue;
  logout: () => Promise<void>;
  resendVerificationEmail: () => Promise<VerificationEmailResult>;
  reloadUser: () => Promise<boolean>;
}

export function useCurrentUser(): CurrentUserState {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [authIssue, setAuthIssue] = useState<AuthIssue>(null);

  useEffect(() => {
    let active = true;
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      if (!firebaseUser) {
        setUser(null);
        setAuthIssue(null);
        setLoading(false);
        return;
      }

      const registered = await hasRegisteredLogin(firebaseUser).catch(() => false);
      if (!active || firebaseUser !== auth.currentUser) return;
      if (!registered) {
        setUser(firebaseUser);
        setAuthIssue('unauthorized_email');
        setLoading(false);
        void signOut(auth);
        return;
      }

      if (!firebaseUser.emailVerified && !hasTemporaryPartnerAccess(firebaseUser)) {
        setUser(firebaseUser);
        setAuthIssue('email_not_verified');
        setLoading(false);
        return;
      }

      setUser(firebaseUser);
      setAuthIssue(isAuthorizedCompanyEmail(firebaseUser.email) ? null : 'pending_access');
      setLoading(false);
    });

    return () => { active = false; unsubscribe(); };
  }, []);

  const logout = useCallback(async () => {
    await signOut(auth);
    setUser(null);
    setAuthIssue(null);
  }, []);

  const reloadUser = useCallback(async (): Promise<boolean> => {
    const session = auth.currentUser;
    if (!session || !(await hasRegisteredLogin(session))) return false;
    await session.reload();
    const refreshed = auth.currentUser;
    if (refreshed?.uid !== session.uid) return false;
    if (
      refreshed &&
      (refreshed.emailVerified || hasTemporaryPartnerAccess(refreshed))
    ) {
      // Firestore evaluates the verification claim in the ID token.
      await refreshed.getIdToken(true);
      if (!(await hasRegisteredLogin(refreshed)) || auth.currentUser?.uid !== refreshed.uid) return false;
      setUser(refreshed);
      setAuthIssue(isAuthorizedCompanyEmail(refreshed.email) ? null : 'pending_access');
      return true;
    }
    if (refreshed && !refreshed.emailVerified) {
      setAuthIssue('email_not_verified');
    }
    return false;
  }, []);

  const resendVerificationEmail = useCallback(async (): Promise<VerificationEmailResult> => {
    const before = auth.currentUser;
    if (!before || !(await hasRegisteredLogin(before))) {
      throw new Error('Entre com a conta autorizada para solicitar a verificação.');
    }
    if (await reloadUser()) return 'already-verified';
    const current = auth.currentUser;
    if (!current || current.uid !== before.uid || !(await hasRegisteredLogin(current))) {
      throw new Error('A sessão mudou. Entre novamente para solicitar a verificação.');
    }
    await sendEmailVerification(current);
    return 'sent';
  }, [reloadUser]);

  const isAuthorized = Boolean(
    user && isAuthorizedCompanyEmail(user.email) && (user.emailVerified || hasTemporaryPartnerAccess(user)),
  );

  return {
    user,
    loading,
    isAuthorized,
    authIssue,
    logout,
    resendVerificationEmail,
    reloadUser,
  };
}
