import './index.css';
import './spaceUi.css';
import './cosmicLaunch.css';

import { requestExpandedMode } from '@devvit/web/client';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { CosmicCanvas, LaunchEnvironment } from './cosmicLaunch';

export const Splash = () => (
  <main className="splash-shell launch-splash">
    <LaunchEnvironment />
    <section className="splash-card">
      <div className="splash-art">
        <CosmicCanvas kind="orbit" />
      </div>
      <h1>Gravity Guardian</h1>
      <p>Grow. Absorb. Defend the City.</p>
      <button
        className="start-button launch-play"
        onClick={(event) => requestExpandedMode(event.nativeEvent, 'game')}
      >
        <span className="launch-play-icon" aria-hidden="true" />
        <strong>Enter the city</strong>
      </button>
    </section>
  </main>
);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Splash />
  </StrictMode>
);
