import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import useCohort from '../lib/useCohort';
import { Link } from 'react-router-dom';
import { Banner, Card, CohortPicker } from '../components/ui';

const btn = 'bg-brand-blue text-white px-4 py-2 rounded-lg font-semibold hover:bg-brand-navy disabled:opacity-50';
const ghost = 'px-3 py-2 rounded-lg border border-brand-line bg-white text-sm font-semibold hover:bg-slate-50 disabled:opacity-50';
const LETTER = { present: ['P', 'bg-green-100 text-green-800'], late: ['L', 'bg-amber-100 text-amber-800'], excused: ['E', 'bg-slate-200 text-slate-700'], absent: ['A', 'bg-red-100 text-red-800'] };
const FIELDS = [['softSkill', 'Soft skill'], ['bonus', 'Bonus session II'], ['capstone', 'Capstone']];
const show = (v) => (v === null || v === undefined ? '' : String(v));

export default function AdminScores() {
  const { cohorts, cohortId, setCohortId, error } = useCohort();
  const [data, setData] = useState(null);
  const [edits, setEdits] = useState({});
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api(`/admin/scores?cohortId=${cohortId}`).then((r) => { setData(r); setEdits({}); }).catch((e) => setErr(e.message)), [cohortId]);
  useEffect(() => { if (cohortId) api(`/admin/scores?cohortId=${cohortId}`).then((r) => { setData(r); setEdits({}); }).catch((e) => setErr(e.message)); }, [cohortId]);

  const value = (l, f) => (edits[l.id]?.[f] !== undefined ? edits[l.id][f] : show(l[f]));
  const isChanged = (l, f) => edits[l.id]?.[f] !== undefined && edits[l.id][f] !== show(l[f]);
  const changed = useMemo(() => (data?.learners || []).filter((l) => FIELDS.some(([f]) => isChanged(l, f))), [data, edits]); // eslint-disable-line react-hooks/exhaustive-deps

  async function run(fn, ok) {
    if (busy) return;
    setBusy(true); setErr(''); setMsg('');
    try { const r = await fn(); if (ok) setMsg(typeof ok === 'function' ? ok(r) : ok); await load(); } catch (e) { setErr(e.message); } finally { setBusy(false); }
  }
  const save = () => run(() => api(`/admin/scores?cohortId=${cohortId}`, { method: 'PUT', body: { scores: changed.map((l) => ({
    learnerId: l.id, ...Object.fromEntries(FIELDS.filter(([f]) => isChanged(l, f)).map(([f]) => [f, edits[l.id][f].trim() === '' ? null : Number(edits[l.id][f])])),
  })) } }), 'Scores saved. Grades and capstone qualification have been recalculated.');
  const recalc = () => run(() => api(`/admin/cohorts/${cohortId}/recalculate`, { method: 'POST' }), (r) => `Recalculated: ${r.qualified} qualified, ${r.notQualified} not qualified, ${r.unknown} not yet determined.`);
  const switchTo = (source) => {
    const text = source === 'platform' ? 'Switch this cohort to platform grading? Learners will see grades calculated by the platform, and the grading sheet will no longer be read.'
      : 'Switch this cohort back to the grading sheet? Learners will see what the sheet says, and attendance recorded here will no longer count.';
    if (window.confirm(text)) run(() => api(`/admin/cohorts/${cohortId}/grading-source`, { method: 'POST', body: { source } }), source === 'platform' ? 'This cohort is now graded by the platform.' : 'This cohort now reads the grading sheet.');
  };
  const platform = data?.cohort.gradingSource === 'platform';

  return (
    <div className="mx-auto max-w-7xl space-y-4 p-4 md:p-6">
      <h1 className="font-heading text-3xl font-extrabold text-brand-navy">Scores and grades</h1>
      <Banner error={error || err} message={msg} />
      <CohortPicker cohorts={cohorts} value={cohortId} onChange={(id) => { setCohortId(id); setData(null); }} />

      {data?.unpublishedTotal > 0 && (
        <div role="alert" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          <b>{data.unpublishedTotal} grade{data.unpublishedTotal === 1 ? ' is' : 's are'} saved but not published.</b> They are not counted below until a facilitator publishes them.
          <Link to="/admin/grading" className="ml-3 font-semibold underline">Review and publish</Link>
        </div>
      )}

      {data && !platform && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          This cohort still reads the <b>grading sheet</b>. The numbers below are what the platform would calculate; learners do not see them yet.
          <button className="ml-3 font-semibold underline" onClick={() => switchTo('platform')} disabled={busy}>Switch to platform grading</button>
        </div>
      )}
      <Card>
        <h2 className="mb-1 font-heading text-lg font-bold">How grades are worked out</h2>
        <ul className="list-disc space-y-0.5 pl-5 text-sm text-brand-body">
          <li><b>Attendance</b> (recorded on the Attendance page, six weekly classes): present 5, late 4, excused 3, absent 0.</li>
          <li><b>Total score</b> = attendance weeks 1 to 6 + assessments weeks 1 to 5 + soft skill + bonus session II + capstone.</li>
          <li><b>Final grade:</b> A from 70, B from 50, C from 40, otherwise Fail.</li>
          <li><b>Qualified for capstone</b> = attendance weeks 1 to 5 + assessments weeks 1 to 4 + soft skill is 30 or more.</li>
          <li>Assessment scores come from grades the facilitator has <b>published</b> and from finished quizzes. You enter the soft skill (max {data?.max.softSkill ?? 2.5}), bonus session II (max {data?.max.bonus ?? 2.5}) and capstone (max {data?.max.capstone ?? 20}) scores below.</li>
        </ul>
        {platform && <div className="mt-3 flex flex-wrap gap-2"><button className={ghost} onClick={recalc} disabled={busy}>Recalculate capstone qualification</button><button className={ghost} onClick={() => switchTo('sheet')} disabled={busy}>Use the grading sheet instead</button></div>}
      </Card>

      {!data && !err && <p className="text-brand-body">Loading…</p>}
      {data && (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-brand-body">
                  <th className="sticky left-0 bg-white py-1 pr-3">Learner</th>
                  <th className="px-1">Attendance W1–W6</th><th className="px-1">Assessments W1–W5</th>
                  {FIELDS.map(([f, label]) => <th key={f} className="px-1">{label}</th>)}
                  <th className="px-2">Qualifying points</th><th className="px-2">Total</th><th className="px-2">Grade</th><th className="px-2">Capstone</th>
                </tr>
              </thead>
              <tbody>
                {data.learners.map((l) => (
                  <tr key={l.id} className="border-t border-brand-border align-middle">
                    <td className="sticky left-0 bg-white py-1.5 pr-3"><span className="font-semibold">{l.name}</span><span className="block text-xs text-brand-body">{l.stack}</span></td>
                    <td className="px-1"><div className="flex gap-0.5">{[1, 2, 3, 4, 5, 6].map((w) => { const st = l.attendanceStatus[`class${w}`]; return st ? <span key={w} title={`Week ${w}: ${st}`} className={`inline-block w-5 rounded text-center text-xs font-bold ${LETTER[st][1]}`}>{LETTER[st][0]}</span> : <span key={w} title={`Week ${w}: not recorded`} className="inline-block w-5 text-center text-xs text-slate-400">–</span>; })}</div></td>
                    <td className="px-1 tabular-nums">{[1, 2, 3, 4, 5].map((w) => l.assessments[`w${w}`] ?? '–').join(' · ')}{l.unpublishedWeeks?.length > 0 && <span className="block text-xs font-semibold text-amber-800">Not published: {l.unpublishedWeeks.map((w) => `W${w}`).join(', ')}</span>}</td>
                    {FIELDS.map(([f, label]) => (
                      <td key={f} className="px-1"><input type="number" min="0" max={data.max[f]} step="0.5" value={value(l, f)} onChange={(e) => setEdits({ ...edits, [l.id]: { ...edits[l.id], [f]: e.target.value } })} disabled={data.cohort.status === 'archived'} aria-label={`${label} for ${l.name}`} className="w-20 rounded-lg border border-brand-line px-2 py-1" /></td>
                    ))}
                    <td className="px-2 tabular-nums">{l.qualificationPoints} / 30</td>
                    <td className="px-2 font-semibold tabular-nums">{l.total === null ? '—' : l.total}</td>
                    <td className="px-2 font-semibold">{l.grade ?? '—'}</td>
                    <td className="px-2">{l.qualified === true ? <span className="font-semibold text-green-800">Qualified</span> : l.qualified === false ? <span className="text-slate-600">Not qualified</span> : <span className="text-amber-800">Not yet determined</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {data.learners.length === 0 && <p className="py-3 text-sm text-brand-body">No learners in this cohort.</p>}
          </div>
          <p className="mt-2 text-xs text-brand-body"><b>P</b> present · <b>L</b> late · <b>E</b> excused · <b>A</b> absent · – not recorded. "Not yet determined" means nothing has been recorded for the learner yet.</p>
        </Card>
      )}

      {data && (
        <div className="sticky bottom-0 z-10 -mx-4 flex flex-wrap items-center gap-3 border-t border-brand-border bg-white/95 px-4 py-3 backdrop-blur md:-mx-6 md:px-6">
          <button className={btn} onClick={save} disabled={busy || changed.length === 0}>{busy ? 'Saving…' : `Save scores${changed.length ? ` (${changed.length} learner${changed.length === 1 ? '' : 's'})` : ''}`}</button>
          <span className="text-sm text-brand-body">{changed.length ? 'You have unsaved changes.' : 'Everything is saved.'} Leave a box empty to clear it.</span>
        </div>
      )}
    </div>
  );
}
