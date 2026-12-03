import './index.css';

import { requestExpandedMode } from '@devvit/web/client';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

export const Splash = () => (
  <main className="splash-shell">
    <section className="splash-card">
      <div className="splash-art" aria-hidden="true" />
      <h1>Gravity Guardian</h1>
      <p>
        Explore Harbor District as a growing black hole. Clean up the streets
        and steer incoming meteors away from the city.
      </p>
      <button
        className="start-button"
        onClick={(event) => requestExpandedMode(event.nativeEvent, 'game')}
      >
        Enter Harbor District
      </button>
      <div className="splash-caption">CLICK TO PLACE · ARROW KEYS TO MOVE</div>
    </section>
  </main>
);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Splash />
  </StrictMode>
);
