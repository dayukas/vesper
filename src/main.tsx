import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import {DetachedMiniPlayerWindow} from './components/DetachedMiniPlayerWindow.tsx';
import {ErrorBoundary} from './components/ErrorBoundary.tsx';
import {isDetachedMiniPlayerWindow} from './utils/desktopMiniPlayer';
import './index.css';

const isMiniPlayerWindow = isDetachedMiniPlayerWindow();

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    {isMiniPlayerWindow ? <DetachedMiniPlayerWindow /> : <App />}
  </ErrorBoundary>
);
