import React, { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

const TOUR_KEY = 'ps-banks:tour-seen';
const STEPS = [
  { path: '/overview', title: 'Overview', description: 'Review customers with the highest risk scores and open cases.' },
  { path: '/pulse', title: 'Customer Retention', description: 'Find a customer, review their score, and open their profile.' },
  { path: '/complaints', title: 'Complaints', description: 'Review cases in the inbox or switch to the board to see cases by status.' },
  { path: '/blockchain', title: 'Audit Trail', description: 'Check the audit connection and inspect any records stored on the demo chain.' },
];

export default function StoryMode() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [seen, setSeen] = useState(() => {
    try { return localStorage.getItem(TOUR_KEY) === 'true'; } catch { return false; }
  });
  const [step, setStep] = useState(null);

  const remember = () => {
    setSeen(true);
    try { localStorage.setItem(TOUR_KEY, 'true'); } catch { /* Browser storage can be disabled. */ }
  };

  const moveTo = (index) => {
    setStep(index);
    navigate(STEPS[index].path);
  };

  const current = step === null ? null : STEPS[step];
  if (!current && (seen || pathname !== '/overview')) return null;
  if (current && pathname !== current.path) return null;

  return (
    <aside className="tour-strip" aria-labelledby="tour-heading">
      <div aria-live="polite">
        <h2 id="tour-heading">{current ? `${step + 1} of ${STEPS.length} · ${current.title}` : 'Guided tour'}</h2>
        {current && <p>{current.description}</p>}
      </div>
      <div className="tour-actions">
        {current ? (
          <>
            <button type="button" className="btn-ghost control" onClick={() => setStep(null)}>
              {step === STEPS.length - 1 ? 'Finish' : 'End tour'}
            </button>
            {step < STEPS.length - 1 && <button type="button" className="btn-primary control" onClick={() => moveTo(step + 1)}>Next</button>}
          </>
        ) : (
          <>
            <button type="button" className="btn-ghost control" onClick={remember}>Skip</button>
            <button type="button" className="btn-ghost control" onClick={() => { remember(); moveTo(0); }}>Start tour</button>
          </>
        )}
      </div>
    </aside>
  );
}
