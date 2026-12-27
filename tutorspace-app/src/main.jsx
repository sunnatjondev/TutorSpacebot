import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import { I18nProvider } from './i18n/index.jsx'
import { ThemeProvider } from './hooks/useTheme.jsx'
import { SnackbarProvider } from './components/ui/m3/Snackbar.jsx'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import './index.css'
import uz from './i18n/uz'
import ru from './i18n/ru'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry(failureCount, error) {
        if (error?.name === 'AuthError') return false
        const status = error?.status
        if (typeof status === 'number' && status >= 400 && status < 500) return false
        return failureCount < 1
      },
      refetchOnWindowFocus: false,
      staleTime: 60_000,
    },
  },
})

class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props)
    this.state = { hasError: false, error: null }
  }
  static getDerivedStateFromError(error) {
    return { hasError: true, error }
  }
  componentDidCatch(error, info) {
    console.error('[ErrorBoundary]', error, info)
  }
  render() {
    if (this.state.hasError) {
      const lang = (() => {
        try {
          return localStorage.getItem('tutorspace_lang') || 'uz'
        } catch {
          return 'uz'
        }
      })()
      const dict = lang === 'ru' ? ru : uz
      return (
        <div
          className="min-h-screen bg-surface-lowest text-on-surface flex flex-col items-center justify-center px-6 text-center gap-4"
        >
          <h2 className="m3-title-lg">{dict.errors.boundaryTitle}</h2>
          <p className="text-m3-body-md text-on-surface-variant">
            {dict.errors.boundaryBody}
          </p>
          <button
            type="button"
            className="m3-btn-filled"
            onClick={() => window.location.reload()}
          >
            {dict.errors.reload}
          </button>
        </div>
      )
    }
    return this.props.children
  }
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <I18nProvider>
          <ThemeProvider>
            <SnackbarProvider>
              <App />
            </SnackbarProvider>
          </ThemeProvider>
        </I18nProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  </React.StrictMode>,
)
