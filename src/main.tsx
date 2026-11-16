import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import './index.css';

// Monkey-patch customElements.define to safely initialize Lit ReactiveElement static metadata
// Resolves Google Maps JS API v3.66 bug: "Cannot read properties of undefined (reading 'keys')"
if (typeof window !== 'undefined' && window.customElements?.define) {
  const origDefine = window.customElements.define.bind(window.customElements);
  window.customElements.define = function (name: string, constructor: any, options?: ElementDefinitionOptions) {
    try {
      if (constructor && typeof constructor === 'function') {
        void constructor.observedAttributes;
      }
    } catch {}
    return origDefine(name, constructor, options);
  };
}

// Periodic check for Google Maps marker library initialization
if (typeof window !== 'undefined') {
  const ensureMarkerProps = () => {
    try {
      const g = (window as any).google?.maps?.marker;
      if (g) {
        if (g.AdvancedMarkerElement) void (g.AdvancedMarkerElement as any).observedAttributes;
        if (g.PinElement) void (g.PinElement as any).observedAttributes;
      }
    } catch {}
  };
  window.addEventListener('load', ensureMarkerProps);
  setInterval(ensureMarkerProps, 500);
}

// Tier 1 Google Maps Platform quota & auth failure listener (module root before React render)
(window as Window & { gm_authFailure?: () => void }).gm_authFailure = () => {
  window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
};

const origConsoleError = console.error;
console.error = (...args: unknown[]) => {
  origConsoleError.apply(console, args);
  const msg = args.map((a) => String(a)).join(' ');
  if (
    msg.includes('OverQuotaMapError') ||
    msg.includes('QuotaExceededError')
  ) {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
  }
};

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>
);
