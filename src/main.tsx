import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { installBrowserMonitoring } from './services/monitoring';

installBrowserMonitoring();

createRoot(document.getElementById('root')!).render(<App />);

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register(import.meta.env.BASE_URL + 'sw.js')
    .catch((error) => console.warn('Modo instalável do Pilotis:', error));
}
