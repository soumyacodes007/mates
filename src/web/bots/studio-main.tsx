import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './studio.css';
import { BotStudioApp } from './bot-studio-app.tsx';

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <BotStudioApp />
    </StrictMode>,
  );
}
