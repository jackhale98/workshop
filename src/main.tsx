import { createRoot } from 'react-dom/client';
import { App } from './ui/App';
import { boot } from './app/store';
import { initInstall } from './app/install';
import './ui/styles.css';

createRoot(document.getElementById('root')!).render(<App />);
void boot();
initInstall();
