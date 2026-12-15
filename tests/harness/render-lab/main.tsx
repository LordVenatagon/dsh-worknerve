import { createRoot } from 'react-dom/client';
import { Lab } from './app';
import './style.css';

// Note: React StrictMode is intentionally NOT used for the lab measurement
// mount because StrictMode double-invokes effects in development only and would
// change repeated-mount accounting. Production-mode build is used by runner.
createRoot(document.getElementById('root') as HTMLElement).render(<Lab />);
