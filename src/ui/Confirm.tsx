import { setUI, type UIState } from '../app/store';

type Confirm = Extract<NonNullable<UIState['modal']>, { kind: 'confirm' }>;

/** A choice worth a second thought. Saying no goes back to the job it was about. */
export function ConfirmBody({ m }: { m: Confirm }) {
  return (
    <div className="stack">
      <p style={{ fontSize: 16 }}>{m.body}</p>
      <div className="row">
        <button className={`btn ${m.danger ? 'danger' : 'primary'}`} onClick={() => { setUI({ modal: null }); m.run(); }}>{m.yes}</button>
        <button className="btn" onClick={() => setUI({ modal: m.jobId ? { kind: 'job', jobId: m.jobId } : null })}>{m.no}</button>
      </div>
    </div>
  );
}
