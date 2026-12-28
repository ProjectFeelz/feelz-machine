import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

/**
 * ErrorBoundary
 * Wrap around any component tree. If a child throws, shows a friendly
 * recovery screen instead of a white blank page.
 *
 * Usage:
 *   <ErrorBoundary>
 *     <SomeComponent />
 *   </ErrorBoundary>
 *
 * Or with a custom fallback:
 *   <ErrorBoundary fallback={<p>Something went wrong</p>}>
 *     <SomeComponent />
 *   </ErrorBoundary>
 */
// The browser could not fetch a piece of the app because a newer version replaced it
export function isStaleVersion(error) {
  const m = String((error && (error.message || error.name)) || '');
  return /ChunkLoadError|Loading chunk|Loading CSS chunk|dynamically imported module|Importing a module script failed|Unexpected token '<'/i.test(m);
}

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, info) {
    console.error('ErrorBoundary caught:', error, info);
    // After a new version goes live, the old page files are gone. A page opened from the version still in memory
    // asks for a file that no longer exists. Loading the app again fetches the new version, so do that, once.
    if (isStaleVersion(error)) {
      try {
        const key = 'fm-reloaded-for-new-version', last = Number(sessionStorage.getItem(key) || 0);
        if (Date.now() - last > 60000) { sessionStorage.setItem(key, String(Date.now())); window.location.reload(); return; }
      } catch (e) { window.location.reload(); return; }
    }
  }

  handleReset = () => {
    if (isStaleVersion(this.state.error)) { window.location.reload(); return; }
    this.setState({ hasError: false, error: null });
  };

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) return this.props.fallback;

      return (
        <div className="min-h-[200px] flex flex-col items-center justify-center px-6 py-12 text-center">
          <div className="w-12 h-12 rounded-2xl bg-red-500/10 flex items-center justify-center mx-auto mb-4">
            <AlertTriangle className="w-6 h-6 text-red-400" />
          </div>
          <p className="text-sm font-semibold text-white mb-1">Something went wrong</p>
          <p className="text-xs text-white/30 mb-5 max-w-xs">
            This section ran into a problem. Your music keeps playing.
          </p>
          <button
            onClick={this.handleReset}
            className="flex items-center space-x-2 px-4 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] transition text-sm text-white/60"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Try again</span>
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}
