import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

function telegramScriptPlugin(isPreviewMock) {
  return {
    name: 'tutorspace-telegram-script',
    transformIndexHtml(html) {
      if (!isPreviewMock) return html
      return html.replace(
        /\s*<script[^>]*src="https:\/\/telegram\.org\/js\/telegram-web-app\.js"[^>]*><\/script>\s*/i,
        '\n',
      )
    },
  }
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '')
  const isPreviewMock = env.VITE_PREVIEW_MOCK === 'true'

  return {
    plugins: [react(), telegramScriptPlugin(isPreviewMock)],
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (!id.includes('node_modules')) return undefined
            if (id.includes('@tanstack')) return 'vendor-query'
            if (id.includes('react-router')) return 'vendor-router'
            if (id.includes('lucide-react')) return 'vendor-icons'
            if (
              id.includes('/node_modules/react/') ||
              id.includes('/node_modules/react-dom/') ||
              id.includes('/node_modules/scheduler/')
            ) {
              return 'vendor-react'
            }
            return 'vendor'
          },
        },
      },
    },
    server: {
      host: true,
      port: 5173,
      // Allow all hosts including localtunnel / cloudflared / ngrok
      allowedHosts: true,
      headers: {
        // Required for Telegram WebApp to load inside Telegram
        'Access-Control-Allow-Origin': '*',
      },
    },
  }
})
