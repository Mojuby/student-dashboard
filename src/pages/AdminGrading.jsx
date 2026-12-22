import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import useCohort from '../lib/useCohort';
import { fmt } from '../lib/format';
import { Banner, Card, CohortPicker, StatusBadge } from '../components/ui';

const btn = 'bg-brand-blue text-white px-3 py-1.5 rounded-lg text-sm font-semibold hover:bg-brand-navy disabled:opacity-50';
const ghost = 'border border-brand-line bg-white text-brand-navy px-3 py-1.5 rounded-lg text-sm font-semibold hover:bg-slate-50 disabled:opacity-50';

// Everything a facilitator sees, across every stack. Admins can publish or retract saved grades (one, selected, a stack, an
// assessment, or all) but cannot change a score or feedback: grading stays with the facilitator.
export default function AdminGrading() {
  const { cohorts, cohortId, setCohortId, error } = useCohort();
  const [sum, setSum] = useState(null);
  const [pick, setPick] = useState(null); // { assessmentId, stackId, label }
  const [detail, setDetail] = useState(null);
  const [selected, setSelected] = useState(new Set());
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const loadSummary = useCallback(() => api(`/admin/grading/summary?cohortId=${cohortId}`).then(setSum).catch((e) => setErr(e.message)), [cohortId]);
  const loadDetail = useCallback(() => {
    if (!pick) return Promise.resolve();
    const q = `cohortId=${cohortId}&assessmentId=${pick.assessmentId}${pick.stackId ? `&stackId=${pick.stackId}` : ''}`;
    return api(`/admin/grading/detail?${q}`).then((r) => { setDetail(r); setSelected(new Set()); }).catch((e) => setErr(e.message));
  }, [cohortId, pick]);
  useEffect(() => { if (cohortId) loadSummary(); }, [cohortId, loadSummary]);
  useEffect(() => { loadDetail(); }, [loadDetail]);

  async function act(path, body, label, confirmText) {
    if (confirmText && !window.confirm(confirmText)) return;
    setBusy(true); setErr(''); setMsg('');
    try {
      const r = await api(path, { method: 'POST', body: { cohortId, ...body } });
      setMsg(`${label}: ${r.published ?? r.unpublished} grade(s).`);
      await Promise.all([loadSummary(), loadDetail()]);
    } catch (e) { setErr(e.message); } finally { setBusy(false); }
  }
  const toggle = (id) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const rows = detail?.learners || [];
  const drafts = rows.filter((l) => l.state === 'draft' && l.submissionId);
  const published = rows.filter((l) => l.state === 'published' && l.submissionId);
  const chosen = rows.filter((l) => selected.has(l.submissionId));

  return (
    <div className="mx-auto max-w-7xl space-y-4 p-4 md:p-6">
      <h1 className="font-heading text-3xl font-extrabold text-brand-navy">Grading across all stacks</h1>
      <p className="text-sm text-brand-body">This is what facilitators see. You can publish or retract saved grades here, one at a time or in bulk. Scores and feedback can only be changed by the facilitator.</p>
      <Banner error={error || err} message={msg} />
      <CohortPicker cohorts={cohorts} value={cohortId} onChange={(id) => { setCohortId(id); setSum(null); setPick(null); setDetail(null); }} />

      {sum?.draftTotal > 0 && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          <span><b>{sum.draftTotal} grade{sum.draftTotal === 1 ? ' is' : 's are'} saved but not published.</b> Learners cannot see them and they are not in the scores.</span>
          <button className={btn} disabled={busy} onClick={() => act('/admin/grading/publish', { all: true }, 'Published', `Publish all ${sum.draftTotal} saved grades in this cohort? Learners will be emailed that they have been graded.`)}>Publish all {sum.draftTotal}</button>
        </div>
      )}

      <Card>
        <h2 className="font-semibold text-brand-navy">Progress by assessment and stack</h2>
        {!sum ? <p className="mt-2 text-sm text-brand-body">Loading…</p> : (
          <div className="mt-2 overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead><tr className="text-left text-brand-body"><th className="py-1">Assessment</th><th>Stack</th><th>Enrolled</th><th>Submitted</th><th>Not graded</th><th>Saved, not published</th><th>Published</th><th /></tr></thead>
              <tbody>
                {sum.assessments.flatMap((a) => a.rows.map((r) => (
                  <tr key={`${a.assessmentId}-${r.stackId}`} className="border-t border-brand-border">
                    <td className="py-1.5">Week {a.weekNumber}: {a.title}{a.kind === 'peer_review' ? ' · peer review' : a.kind === 'quiz' ? ' · quiz' : ''}</td>
                    <td>{r.stack}</td><td>{r.enrolled}</td><td>{r.submitted}</td><td>{r.notGraded}</td>
                    <td className={r.draft ? 'font-semibold text-amber-800' : ''}>{r.draft}</td><td>{r.published}</td>
                    <td className="whitespace-nowrap text-right">
                      <button className={ghost} onClick={() => { setPick({ assessmentId: a.assessmentId, stackId: r.stackId, label: `Week ${a.weekNumber}: ${a.title} · ${r.stack}` }); setMsg(''); }}>View</button>
                      {r.draft > 0 && <button className={`${btn} ml-2`} disabled={busy} onClick={() => act('/admin/grading/publish', { assessmentId: a.assessmentId, stackId: r.stackId }, 'Published', `Publish ${r.draft} saved grade(s) for ${r.stack}, Week ${a.weekNumber}?`)}>Publish {r.draft}</button>}
                    </td>
                  </tr>
                )))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {pick && (
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold text-brand-navy">{pick.label}</h2>
            <div className="flex flex-wrap gap-2">
              <button className={ghost} onClick={() => setSelected(new Set(drafts.map((l) => l.submissionId)))} disabled={!drafts.length}>Select all saved ({drafts.length})</button>
              <button className={ghost} onClick={() => setSelected(new Set(published.map((l) => l.submissionId)))} disabled={!published.length}>Select all published ({published.length})</button>
              <button className={btn} disabled={busy || !chosen.some((l) => l.state === 'draft')} onClick={() => act('/admin/grading/publish', { submissionIds: chosen.filter((l) => l.state === 'draft').map((l) => l.submissionId) }, 'Published')}>Publish selected</button>
              <button className={ghost} disabled={busy || !chosen.some((l) => l.state === 'published')} onClick={() => act('/admin/grading/unpublish', { submissionIds: chosen.filter((l) => l.state === 'published').map((l) => l.submissionId) }, 'Retracted', 'Retract the selected published grades? Learners will stop seeing them and they leave the scores until published again.')}>Retract selected</button>
            </div>
          </div>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead><tr className="text-left text-brand-body"><th /><th className="py-1">Learner</th><th>Submission</th><th>Score</th><th>Status</th><th>Feedback</th></tr></thead>
              <tbody>
                {rows.map((l) => (
                  <tr key={l.learnerId} className="border-t border-brand-border align-top">
                    <td className="py-1.5 pr-2">{l.submissionId && ['draft', 'published'].includes(l.state) && <input type="checkbox" aria-label={`Select ${l.name}`} checked={selected.has(l.submissionId)} onChange={() => toggle(l.submissionId)} />}</td>
                    <td className="py-1.5"><span className="font-semibold">{l.name}</span><span className="block text-xs text-brand-body">{l.stack}</span></td>
                    <td>
                      {l.peer && <span className="block text-xs text-brand-body">{l.peer.paired ? <>Reviewed: {l.peer.partnerName}{l.peer.tagged ? ' · confirmed tagging' : ''}</> : 'Not paired'}</span>}
                      {l.url ? <><a className="break-all text-brand-blue underline" href={l.url} target="_blank" rel="noreferrer">Open</a><span className="block text-xs text-brand-body">{fmt(l.submittedAt)}{l.resubmitted ? ' · edited after grading' : ''}</span></> : '—'}
                    </td>
                    <td>{l.score != null ? `${l.score}/${l.maxScore}` : '—'}</td>
                    <td><StatusBadge status={l.state} /></td>
                    <td className="max-w-xs text-xs text-brand-body">{l.feedback ? (l.feedback.length > 160 ? `${l.feedback.slice(0, 160)}…` : l.feedback) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
