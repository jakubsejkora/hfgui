import { QueryClient } from '@tanstack/react-query'
import { HfApiError } from './hfApi'

/**
 * One retry for a dropped connection or a Hub hiccup. A 4xx answer won't change
 * a second later — and retrying a 429 only digs the rate limit deeper.
 */
export function shouldRetry(failureCount: number, error: unknown): boolean {
  if (error instanceof HfApiError && error.status >= 400 && error.status < 500) return false
  return failureCount < 1
}

/** The app's one query cache — importable by plain action helpers that need to refresh it. */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: shouldRetry,
      refetchOnWindowFocus: false,
      staleTime: 60_000
    }
  }
})
