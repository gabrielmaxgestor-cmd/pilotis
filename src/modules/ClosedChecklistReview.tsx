import { useState } from 'react';
import { linkedPopChecklist } from '../domain/pops';
import { useActor } from '../hooks/useActor';
import { ActingAs, Button, Modal } from '../components/ui/PilotisUI';
import { regularizeClosedStageChecklist } from '../services/pilotisService';
import type { PilotisDataState, ProjectStage } from '../types/pilotis';

export function ClosedChecklistReview({ uid, data, projectId }: { uid: string; data: PilotisDataState; projectId: string }) {
  const actor = useActor();
  const [stage, setStage] = useState<ProjectStage | null>(null);
  const [checked, setChecked] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const reviewOf = (row: ProjectStage) => linkedPopChecklist(row, data.pops.find((pop) => pop.id === row.popId));
  const pending = data.stages.filter((row) => row.projectId === projectId && (row.popId || row.standardChecklist?.length) &&
    (!reviewOf(row) || reviewOf(row)!.acceptanceCriteria.some((item) => !(row.checklistCompleted || []).includes(item))));
  const review = stage && reviewOf(stage);
  return <div className="grid gap-2">
    {pending.map((row) => <Button key={row.id} type="button" variant="secondary" onClick={() => { setStage(row); setChecked(row.checklistCompleted || []); setError(''); }}>Conferir checklist · {row.name}</Button>)}
    <Modal open={!!stage} onClose={() => { if (!saving) setStage(null); }} title="Regularizar checklist">
      <form className="grid gap-3" onSubmit={async (event) => {
        event.preventDefault(); if (!stage || saving) return;
        setSaving(true); setError('');
        try { await regularizeClosedStageChecklist(uid, actor, stage.id, checked); setStage(null); }
        catch (failure) { setError(failure instanceof Error ? failure.message : 'Não foi possível regularizar.'); }
        finally { setSaving(false); }
      }}>
        <p>{stage?.name}</p>
        {review ? review.acceptanceCriteria.map((item) => <label key={item} className="flex gap-2 text-sm">
          <input type="checkbox" checked={checked.includes(item)} onChange={(event) => setChecked((before) => event.target.checked ? [...before, item] : before.filter((value) => value !== item))} />{item}
        </label>) : <p>O POP vinculado precisa estar publicado e disponível para conferir os critérios.</p>}
        <ActingAs />{error && <p role="alert" className="text-red-700">{error}</p>}
        <Button type="submit" disabled={saving || !review || !review.acceptanceCriteria.every((item) => checked.includes(item))}>Confirmar checklist regularizado</Button>
      </form>
    </Modal>
  </div>;
}
