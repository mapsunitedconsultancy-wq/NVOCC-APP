import { installWorkspaceWriteGuard, purgeForeignWorkspaceData } from './lib/tenantWorkspace';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// Company isolation: stamp saved data with its company and drop data left by another company BEFORE the app starts
installWorkspaceWriteGuard();
purgeForeignWorkspaceData();

createRoot(document.getElementById('root')!).render(<App />);
