import { Play } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

const START_EVENT = 'aurus:tour-start';
const STEPS = [
  { path: '/overview', title: 'Overview', description: 'Review customers with the highest risk scores and open cases.' },
  { path: '/pulse', title: 'Customer Retention', description: 'Find a customer, review their score, and open their profile.' },
  { path: '/complaints', title: 'Complaints', description: 'Review cases in the inbox or switch to the board to see cases by status.' },
  { path: '/blockchain', title: 'Audit Trail', description: 'Check the audit connection and inspect any records stored on the demo chain.' },
];

/** The entry point: lives in the sidebar footer (wide screens) and the phone menu, never over the page. */
export function TourStartButton({ onStart }) {
  return (
    <button
      type="button"
      className="tour-start"
      onClick={(event) => { onStart?.(event); window.dispatchEvent(new CustomEvent(START_EVENT)); }}
    >
      <Play size={13} aria-hidden="true" /> Take the 1-minute tour
    </button>
  );
}

/** The running tour: one floating card while a step is open, nothing otherwise. */
export default function StoryMode() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [step, setStep] = useState(null);

  const moveTo = (index) => {
    setStep(index);
    navigate(STEPS[index].path);
  };

  useEffect(() => {
    const start = () => { setStep(0); navigate(STEPS[0].path); };
    window.addEventListener(START_EVENT, start);
    return () => window.removeEventListener(START_EVENT, start);
  }, [navigate]);

  const current = step === null ? null : STEPS[step];
  if (!current || pathname !== current.path) return null;

  return (
    <aside className="tour-strip" aria-labelledby="tour-heading">
      <div aria-live="polite">
        <h2 id="tour-heading">{`${step + 1} of ${STEPS.length} · ${current.title}`}</h2>
        <p>{current.description}</p>
      </div>
      <div className="tour-actions">
        <button type="button" className="btn-ghost control" onClick={() => setStep(null)}>
          {step === STEPS.length - 1 ? 'Finish' : 'End tour'}
        </button>
        {step < STEPS.length - 1 && <button type="button" className="btn-primary control" onClick={() => moveTo(step + 1)}>Next</button>}
      </div>
    </aside>
  );
}
