import '@fontsource/archivo/500.css';
import '@fontsource/archivo/700.css';
import '@fontsource/archivo/800.css';
import './theme/global.css.ts';
import { type JSX, StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { BootError } from './boot/BootError.tsx';
import { boot } from './boot/boot.ts';

const root = document.getElementById('root');
if (!root) throw new Error('missing #root');

function startApp(): JSX.Element {
  try {
    boot(import.meta.env);
    return <App />;
  } catch {
    return <BootError />;
  }
}

createRoot(root).render(<StrictMode>{startApp()}</StrictMode>);
