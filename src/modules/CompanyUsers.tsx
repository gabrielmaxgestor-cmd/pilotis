import { useState, type FormEvent } from 'react';
import { Eye, EyeOff, UserPlus } from 'lucide-react';
import { AlertNote, Button, Card, Input } from '../components/ui/PilotisUI';
import { isPilotisPartner } from '../config/companyIdentity';
import { auth } from '../lib/firebase';
import { logSecurityAudit } from '../services/pilotisService';

export function CompanyUsers({ uid }: { uid: string }) {
  const [saving, setSaving] = useState(false);
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState('');
  const [created, setCreated] = useState('');
  const [auditFailed, setAuditFailed] = useState(false);

  async function register(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const email = String(fields.get('email')).trim().toLowerCase();
    const password = String(fields.get('password'));
    setCreated('');
    setAuditFailed(false);
    setError('');
    if (password !== fields.get('confirmation')) {
      setError('As senhas não coincidem. Confira a confirmação.');
      return;
    }
    const partner = auth.currentUser;
    if (!partner || !isPilotisPartner(partner)) {
      setError('Entre novamente com a conta do sócio da Pilotis.');
      return;
    }
    setSaving(true);
    try {
      const token = await partner.getIdToken();
      const response = await fetch('/api/company-users', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const result = await response.json().catch(() => null);
      if (response.status !== 201 || result?.email !== email) {
        setError(result?.error || 'Não foi possível confirmar o cadastro. Tente novamente.');
        return;
      }
      form.reset();
      setVisible(false);
      setCreated(email);
      try {
        await logSecurityAudit(uid, 'Sócio', 'Usuário cadastrado', '', email);
      } catch {
        setAuditFailed(true);
      }
    } catch {
      setError('Falha de conexão. Confira sua internet e tente novamente.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card title="Cadastrar usuário" subtitle="Somente a conta do sócio da Pilotis pode criar logins." className="max-w-2xl">
      {created && <div role="status" className="break-words">
        <AlertNote tone="ok" title="Usuário cadastrado">
          A conta de <strong>{created}</strong> foi criada. No primeiro login, a pessoa deve solicitar e confirmar o e-mail de verificação.
        </AlertNote>
      </div>}
      {auditFailed && <AlertNote tone="warn" title="Cadastro concluído">Não foi possível registrar a criação no histórico.</AlertNote>}
      <form className="grid gap-4" onSubmit={register} aria-busy={saving}>
        <Input name="email" label="E-mail do novo usuário" type="email" required maxLength={254}
          autoComplete="off" disabled={saving} placeholder="nome@empresa.com.br" />
        <div className="grid gap-4 sm:grid-cols-2">
          <Input name="password" label="Senha inicial" type={visible ? 'text' : 'password'} required
            minLength={8} maxLength={128} autoComplete="new-password" disabled={saving} help="Mínimo de 8 caracteres." />
          <Input name="confirmation" label="Confirmar senha" type={visible ? 'text' : 'password'} required
            minLength={8} maxLength={128} autoComplete="new-password" disabled={saving} />
        </div>
        {error && <div role="alert"><AlertNote tone="bad" title="Confira o cadastro">{error}</AlertNote></div>}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Button variant="text" size="sm" onClick={() => setVisible(!visible)} aria-pressed={visible}>
            {visible ? <EyeOff size={16} /> : <Eye size={16} />}{visible ? 'Ocultar senhas' : 'Mostrar senhas'}
          </Button>
          <Button type="submit" disabled={saving}>
            <UserPlus size={17} />{saving ? 'Cadastrando…' : 'Cadastrar usuário'}
          </Button>
        </div>
      </form>
    </Card>
  );
}
