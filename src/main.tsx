import { createRoot } from 'react-dom/client';
import { App } from './ui/App';
import { Guard } from './ui/Recovery';
import { boot } from './app/store';
import { initInstall } from './app/install';
import { initBack } from './app/back';
import './ui/styles.css';

createRoot(document.getElementById('root')!).render(<Guard whole><App /></Guard>);
void boot().then(initBack);
initInstall();
