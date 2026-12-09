import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import { App } from './App';
import { captureRef } from './lib/referral';
import './styles/global.css';

captureRef(); // ?ref=код партнёра из ссылки — запоминаем до регистрации

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <HashRouter>
      <App />
    </HashRouter>
  </StrictMode>,
);
