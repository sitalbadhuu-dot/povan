import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import '@fontsource-variable/anek-latin';
import '@fontsource/mukta/400.css';
import '@fontsource/mukta/500.css';
import '@fontsource/mukta/600.css';
import '@fontsource/mukta/700.css';
import './index.css';
import { AuthProvider } from './lib/auth';
import { ToastProvider } from './components/ui';
import { CatchCrash, ServerDownBar } from './components/errors';
import App from './App';
import { InLanguage } from './components/language';
import { savedLang, setLang } from './i18n/lang';

// The Nepali texts are fetched first, so the page never shows English for a moment. If that fails, the site opens in English.
const start = () => createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <InLanguage>
          <ToastProvider>
            <CatchCrash full><App /></CatchCrash>
            <ServerDownBar />
          </ToastProvider>
        </InLanguage>
      </AuthProvider>
    </BrowserRouter>
  </StrictMode>,
);
if (savedLang() === 'ne') setLang('ne').catch(() => undefined).then(start);
else start();
