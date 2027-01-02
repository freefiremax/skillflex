import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AuthProvider } from './lib/auth'
import App from './App'
import './styles/global.css'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
      staleTime: 30_000,
    },
  },
})

// A different user can submit, review or switch while this tab is open.
// Revalidate workflow screens on return, leaving static catalogue caching alone.
for (const key of [
  'my-week', 'my-feedback', 'lesson', 'assignment', 'plan-current', 'progress-me',
  'org-report', 'org-students', 'org-subscription', 'mentor-health',
  'mentor-queue', 'mentor-roster', 'mentor-health-me', 'submission',
]) {
  queryClient.setQueryDefaults([key], { staleTime: 0, refetchOnWindowFocus: true, gcTime: 0 })
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AuthProvider>
          <App />
        </AuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
)
