import { createRoot } from 'react-dom/client';
import App from './App';
import { useStore } from './store';
import './styles.css';

const container = document.getElementById('root');
if (container) {
  // No StrictMode: its double mount breaks pdf.js worker/rendering lifecycles.
  // Exposed for diagnostics/e2e checks from the DevTools protocol; UI state is not secret.
  (window as unknown as { __PDFKC_STORE__?: typeof useStore }).__PDFKC_STORE__ = useStore;
  createRoot(container).render(<App />);
}
