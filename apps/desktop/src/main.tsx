import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { HashRouter } from 'react-router-dom'
import { installTauriFledgeApi } from './bridge/tauriFledgeApi'
import App from './App'
import './i18n'
import '@fontsource-variable/outfit'
import '@fontsource-variable/noto-sans-jp'
import './styles/globals.css'

function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
}

async function installFledgeApi(): Promise<void> {
  if (isTauriRuntime()) {
    installTauriFledgeApi()
    return
  }
  // 製品ビルド（vite build）には載せない。DEV のブラウザプレビュー専用。
  if (import.meta.env.DEV) {
    const { installBrowserPreviewFledgeApi } = await import('./bridge/browserPreviewFledgeApi')
    installBrowserPreviewFledgeApi()
    return
  }
  throw new Error('Fledge API が利用できません。製品版は Tauri シェルから起動してください。')
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
      staleTime: 60_000,
      gcTime: 3 * 60_000,
    },
  },
})

const rootEl = document.getElementById('root')
if (!rootEl) {
  throw new Error('#root が見つかりません')
}

void installFledgeApi().then(() => {
  createRoot(rootEl).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <HashRouter>
          <App />
        </HashRouter>
      </QueryClientProvider>
    </StrictMode>,
  )
})
