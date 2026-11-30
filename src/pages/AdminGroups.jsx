import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import useCohort from '../lib/useCohort';
import { Banner, Card, CohortPicker } from '../components/ui';

const input = 'px-3 py-2 border border-brand-line rounded-lg bg-white';
const btn = 'bg-brand-blue text-white px-4 py-2 rounded-lg font-semibold hover:bg-brand-navy disabled:opacity-50';
const ghost = 'px-3 py-2 rounded-lg border border-brand-line bg-white text-sm font-semibold hover:bg-slate-50 disabled:opacity-50';
const pts = (v) => (v === null || v === undefined ? '—' : v);

function GroupCard({ g, learners, stacks, run }) {
  const [edit, setEdit] = useState({ name: g.name, whatsappUrl: g.whatsapp_url || '', stackId: g.stack_id || '' });
  const [picked, setPicked] = useState([]);
  // Only learners who qualified for the capstone can be placed in a group.
  const eligible = learners.filter((l) => l.capstone_qualified === true && (!g.stack_id || l.stack_id === g.stack_id));
  const scored = g.members.filter((m) => m.performance !== null && m.performance !== undefined);
  const average = scored.length ? Math.round((scored.reduce((s, m) => s + m.performance, 0) / scored.length) * 10) / 10 : null;
  const mix = g.members.reduce((m, x) => ({ ...m, [x.stack]: (m[x.stack] || 0) + 1 }), {});
  return (
    <Card>
      <div className="flex flex-wrap gap-2 items-end">
        <input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} className={input} aria-label="Group name" />
        <input value={edit.whatsappUrl} onChange={(e) => setEdit({ ...edit, whatsappUrl: e.target.value })} placeholder="WhatsApp link (add when ready)" className={`${input} flex-1 min-w-[220px]`} aria-label="WhatsApp link" />
        <select value={edit.stackId} onChange={(e) => setEdit({ ...edit, stackId: e.target.value })} className={input} aria-label="Stack">
          <option value="">Any stack (cross-functional)</option>{stacks.map((s) => <option key={s.id} value={s.id}>{s.name} only</option>)}
        </select>
        <button className={btn} onClick={() => run(() => api(`/admin/groups/${g.id}`, { method: 'PUT', body: { name: edit.name, whatsappUrl: edit.whatsappUrl.trim() || null, stackId: edit.stackId || null } }), 'Group saved')}>Save</button>
      </div>
      <h3 className="font-heading font-bold mt-3">Members ({g.members.length}){average !== null ? <span className="ml-2 text-sm font-normal text-brand-body">average performance {average} pts</span> : null}</h3>
      {g.members.length > 0 && <p className="text-xs text-brand-body">Stack mix: {Object.entries(mix).map(([k, v]) => `${k} ${v}`).join(' · ')}</p>}
      <div className="flex flex-wrap gap-2 my-2">
        {g.members.map((m) => (
          <span key={m.id} className="text-sm bg-slate-100 rounded-full pl-3 pr-1 py-0.5 flex items-center gap-1">
            {m.full_name} <span className="text-brand-body">({m.stack}{m.performance !== null && m.performance !== undefined ? ` · ${m.performance} pts` : ''})</span>
            <button aria-label={`Remove ${m.full_name}`} onClick={() => run(() => api(`/admin/groups/${g.id}/members/${m.id}`, { method: 'DELETE' }), 'Member removed')} className="px-1.5 text-brand-body hover:text-red-600">✕</button>
          </span>
        ))}
      </div>
      <div className="flex flex-wrap gap-2 items-start">
        <select multiple size={6} value={picked} onChange={(e) => setPicked(Array.from(e.target.selectedOptions, (o) => o.value))} className={`${input} min-w-[280px]`} aria-label="Qualified learners to assign">
          {eligible.map((l) => <option key={l.id} value={l.id}>{l.full_name} · {l.stack} · {pts(l.performance)} pts{l.group_id && l.group_id !== g.id ? ' (moves from another group)' : ''}</option>)}
        </select>
        <button disabled={!picked.length} className={btn} onClick={() => { run(() => api(`/admin/groups/${g.id}/members`, { method: 'PUT', body: { learnerIds: picked } }), 'Learners assigned'); setPicked([]); }}>Assign / reassign</button>
      </div>
      {eligible.length === 0 && <p className="mt-1 text-xs text-brand-body">No qualified learners to show.</p>}
    </Card>
  );
}

function Suggestion({ cohortId, run }) {
  const [s, setS] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  async function load() { setErr(''); setBusy(true); try { setS(await api(`/admin/groups/suggestion?cohortId=${cohortId}`)); } catch (e) { setS(null); setErr(e.message); } finally { setBusy(false); } }
  async function apply() {
    await run(async () => { for (const g of s.groups.filter((x) => x.add.length)) await api(`/admin/groups/${g.id}/members`, { method: 'PUT', body: { learnerIds: g.add.map((l) => l.id) } }); }, 'Suggestion applied');
    setS(null);
  }
  return (
    <Card>
      <h2 className="font-heading font-bold">Suggest balanced groups</h2>
      <p className="mb-2 text-sm text-brand-body">Takes the qualified learners who have no group yet and spreads them so every group has a similar size, a similar average performance (high and low performers mixed) and a mix of stacks. It only suggests; nothing changes until you apply it, and you can still move people by hand.</p>
      <button className={ghost} onClick={load} disabled={busy || !cohortId}>{busy ? 'Working…' : 'Suggest placements'}</button>
      {err && <p role="alert" className="mt-2 text-sm text-red-700">{err}</p>}
      {s && (
        <div className="mt-3 space-y-2">
          <p className="text-sm">{s.qualifiedWaiting} qualified learner(s) waiting for a group · {s.notQualified} not qualified (not shown).</p>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-brand-body"><th className="py-1 pr-3">Group</th><th className="pr-3">Already in</th><th className="pr-3">Would add</th><th className="pr-3">Then</th></tr></thead>
              <tbody>
                {s.groups.map((g) => (
                  <tr key={g.id} className="border-t border-brand-border align-top">
                    <td className="py-1.5 pr-3 font-semibold">{g.name}</td><td className="pr-3">{g.existing}</td>
                    <td className="pr-3">{g.add.length ? g.add.map((l) => `${l.name} (${l.stack}, ${l.score})`).join('; ') : '—'}</td>
                    <td className="pr-3">{g.size} people · avg {pts(g.average)} · {Object.entries(g.stackMix).map(([k, v]) => `${k} ${v}`).join(', ') || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {s.unplaced.length > 0 && <p className="text-sm text-amber-800">Could not place (no group takes their stack): {s.unplaced.map((l) => l.name).join(', ')}.</p>}
          <button className={btn} onClick={apply} disabled={!s.groups.some((g) => g.add.length)}>Apply this suggestion</button>
        </div>
      )}
    </Card>
  );
}

export default function AdminGroups() {
  const { cohorts, cohortId, setCohortId, error } = useCohort();
  const [data, setData] = useState({ groups: [], learners: [] });
  const [stacks, setStacks] = useState([]);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');

  const load = useCallback((id) => api(`/admin/groups?cohortId=${id}`).then(setData), []);
  useEffect(() => { api('/admin/stacks').then((r) => setStacks(r.stacks.filter((s) => s.is_active))).catch((e) => setErr(e.message)); }, []);
  useEffect(() => { if (cohortId) load(cohortId).catch((e) => setErr(e.message)); }, [cohortId, load]);

  async function run(fn, ok) {
    setErr(''); setMsg('');
    try { await fn(); setMsg(ok); await load(cohortId); } catch (e) { setErr(e.message); }
  }
  function create(e) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget));
    e.currentTarget.reset();
    run(() => api(`/admin/groups?cohortId=${cohortId}`, { method: 'POST', body: { name: f.name, whatsappUrl: f.url?.trim() || null, stackId: f.stackId || null } }), 'Group created');
  }
  function createMany(e) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget));
    run(() => api(`/admin/groups/bulk?cohortId=${cohortId}`, { method: 'POST', body: { count: Number(f.count), prefix: f.prefix?.trim() || 'Group' } }), `${f.count} group(s) created. Add the WhatsApp links when ready.`);
  }
  const qualified = data.learners.filter((l) => l.capstone_qualified === true).length;

  return (
    <div className="p-4 md:p-6 max-w-5xl mx-auto space-y-4">
      <h1 className="font-heading text-3xl font-extrabold text-brand-navy">Capstone groups</h1>
      <Banner error={error || err} message={msg} />
      <CohortPicker cohorts={cohorts} value={cohortId} onChange={setCohortId} />
      <p className="text-sm text-brand-body">Groups are cross-functional by default (open to every stack). Only learners who qualified for the capstone can be placed in a group: {qualified} of {data.learners.length} qualify so far. Qualification is calculated automatically, see the Scores page.</p>
      <Card>
        <h2 className="font-heading font-bold mb-2">Create several groups at once</h2>
        <form onSubmit={createMany} className="flex flex-wrap gap-2 items-end">
          <label className="text-sm font-semibold">How many<input name="count" type="number" min="1" max="20" defaultValue="4" className={`${input} mt-1 block w-24 font-normal`} required /></label>
          <label className="text-sm font-semibold">Name<input name="prefix" defaultValue="Group" maxLength={60} className={`${input} mt-1 block font-normal`} aria-label="Group name prefix" /></label>
          <button className={btn} disabled={!cohortId}>Create groups</button>
          <span className="text-xs text-brand-body">Makes "Group 1", "Group 2" and so on, open to every stack, with no WhatsApp link yet.</span>
        </form>
      </Card>
      {data.groups.length > 0 && data.gradingSource === 'platform' && <Suggestion cohortId={cohortId} run={run} />}
      <Card>
        <h2 className="font-heading font-bold mb-2">Create one group</h2>
        <form onSubmit={create} className="flex flex-wrap gap-2 items-end">
          <input name="name" placeholder="Group name" className={input} required />
          <input name="url" placeholder="WhatsApp link (optional, can be added later)" className={`${input} flex-1 min-w-[220px]`} />
          <select name="stackId" className={input} defaultValue=""><option value="">Any stack (cross-functional)</option>{stacks.map((s) => <option key={s.id} value={s.id}>{s.name} only</option>)}</select>
          <button className={btn}>Create</button>
        </form>
      </Card>
      {data.groups.map((g) => <GroupCard key={`${g.id}-${g.updated_at}`} g={g} learners={data.learners} stacks={stacks} run={run} />)}
    </div>
  );
}
