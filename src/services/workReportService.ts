import { auth } from '../lib/firebase';

export async function workReportRequest(projectId: string, path = '', body?: object) {
  const token = await auth.currentUser?.getIdToken();
  if (!token) throw new Error('Entre no Pilotis para acessar os relatórios.');
  const response = await fetch('/api/work-reports/projects/' + encodeURIComponent(projectId) + path, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: 'Bearer ' + token, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined, cache: 'no-store',
  });
  if (!response.ok) {
    const result = await response.json().catch(() => null);
    throw new Error(result?.error || 'Não foi possível acessar o relatório.');
  }
  return response;
}
