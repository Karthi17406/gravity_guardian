import './index.css';

import { requestExpandedMode } from '@devvit/web/client';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { GravityMark } from './brandMark';

export const Splash = () => (
  <main className="splash-shell">
    <section className="splash-card">
      <div className="splash-art">
        <GravityMark />
      </div>
      <h1>Gravity Guardian</h1>
      <p>
        Absorb street debris to build mass. Then intercept asteroids before they
        strike Harbor District.
      </p>
      <button
        className="start-button"
        onClick={(event) => requestExpandedMode(event.nativeEvent, 'game')}
      >
        Enter the city
      </button>
      <div className="splash-caption">CLICK OR TAP A ROAD OR ROOFTOP</div>
    </section>
  </main>
);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Splash />
  </StrictMode>
);
