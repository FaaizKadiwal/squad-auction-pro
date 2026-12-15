import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { LiveViewerApp } from '@/components/LiveViewer/LiveViewer';
import { CaptainApp } from '@/components/CaptainApp/CaptainApp';
import './styles/globals.css';

const rootElement = document.getElementById('root');

if (!rootElement) {
  throw new Error(
    '[main.tsx] Root element #root not found. Check your index.html.'
  );
}

// One build, three screens: the admin app, the projector (?mode=live) and a
// captain's own device (?mode=captain).
const mode = new URLSearchParams(window.location.search).get('mode');

ReactDOM.createRoot(rootElement).render(
  <React.StrictMode>
    {mode === 'live' ? <LiveViewerApp /> : mode === 'captain' ? <CaptainApp /> : <App />}
  </React.StrictMode>
);
