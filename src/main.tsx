import { installWorkspaceWriteGuard, purgeForeignWorkspaceData } from './lib/tenantWorkspace';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// Fix 10 A8: delete any plain-text credentials an older build may have written to this browser, before anything runs.
try { localStorage.removeItem('maps_local_credentials'); } catch {}

// Company isolation: stamp saved data with its company and drop data left by another company BEFORE the app starts
installWorkspaceWriteGuard();
purgeForeignWorkspaceData();

createRoot(document.getElementById('root')!).render(<App />);
