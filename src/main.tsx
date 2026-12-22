import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import {DesktopAuthBridge} from './components/DesktopAuthBridge.tsx';
import {DetachedMiniPlayerWindow} from './components/DetachedMiniPlayerWindow.tsx';
import {ErrorBoundary} from './components/ErrorBoundary.tsx';
import {isDesktopAuthBridgeRequest} from './utils/desktopAuth';
import {isDetachedMiniPlayerWindow} from './utils/desktopMiniPlayer';
import './index.css';

const isMiniPlayerWindow = isDetachedMiniPlayerWindow();
const isDesktopAuthBridge = !isMiniPlayerWindow && isDesktopAuthBridgeRequest();

if (isMiniPlayerWindow && typeof document !== 'undefined') {
  document.documentElement.dataset.window = 'miniplayer';
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    {isMiniPlayerWindow ? (
      <DetachedMiniPlayerWindow />
    ) : isDesktopAuthBridge ? (
      <DesktopAuthBridge />
    ) : (
      <App />
    )}
  </ErrorBoundary>
);
