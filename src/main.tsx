import { createRoot } from 'react-dom/client';
import 'maplibre-gl/dist/maplibre-gl.css';
import './styles.css';
import App from './App';
import { useStore } from './store';
(window as any).__store = useStore;
createRoot(document.getElementById('root')!).render(<App />);
