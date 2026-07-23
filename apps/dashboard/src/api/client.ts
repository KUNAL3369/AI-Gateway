type ApiClientOptions = {
  readonly baseUrl?: string
  readonly apiKey?: string
}

export type ApiResponse<T> = {
  readonly data: T | null
  readonly error: string | null
  readonly status: number
}

const REQUEST_TIMEOUT_MS = 15_000

export class ApiClient {
  private readonly baseUrl: string
  private apiKey: string

  constructor(options: ApiClientOptions = {}) {
    this.baseUrl = options.baseUrl ?? ''
    this.apiKey = options.apiKey ?? ''
  }

  setApiKey(key: string): void {
    this.apiKey = key
  }

  getBaseUrl(): string {
    return this.baseUrl
  }

  private buildHeaders(): Record<string, string> {
    const headers: Record<string, string> = {
      'Accept': 'application/json',
    }
    if (this.apiKey) {
      headers['Authorization'] = `Bearer ${this.apiKey}`
    }
    return headers
  }

  private async request<T>(path: string, options: RequestInit = {}): Promise<ApiResponse<T>> {
    const url = `${this.baseUrl}${path}`

    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)

    try {
      const response = await fetch(url, {
        ...options,
        signal: controller.signal,
        headers: {
          ...this.buildHeaders(),
          ...(options.headers != null ? Object.fromEntries(new Headers(options.headers as HeadersInit | undefined)) : {}),
        },
      })

      // 401 — unauthorized, redirect to login
      if (response.status === 401) {
        localStorage.removeItem('aigateway_api_key')
        window.location.href = '/dashboard/login'
        return { data: null, error: 'Unauthorized', status: 401 }
      }

      // 204 — no content
      if (response.status === 204) {
        return { data: null, error: null, status: 204 }
      }

      const contentType = response.headers.get('content-type') ?? ''

      // Read as text first — never call .json() directly on the Response
      const text = await response.text()

      if (!response.ok) {
        // Try to extract a useful error message from JSON response
        if (contentType.includes('application/json') && text.length > 0) {
          try {
            const parsed = JSON.parse(text) as Record<string, unknown>
            const message = typeof parsed.error === 'string'
              ? parsed.error
              : typeof parsed.message === 'string'
                ? parsed.message
                : `HTTP ${response.status}: ${response.statusText}`
            return { data: null, error: message, status: response.status }
          } catch {
            // JSON parse failed — fall through to generic error
          }
        }
        return { data: null, error: `HTTP ${response.status}: ${response.statusText}`, status: response.status }
      }

      // Success — validate content-type before parsing JSON
      if (text.length === 0) {
        return { data: null, error: null, status: response.status }
      }

      if (!contentType.includes('application/json') && !contentType.includes('text/')) {
        return {
          data: null,
          error: `Unexpected response type: ${contentType}. Expected JSON.`,
          status: response.status,
        }
      }

      try {
        const data = JSON.parse(text) as T
        return { data, error: null, status: response.status }
      } catch {
        return {
          data: null,
          error: `Invalid JSON response from server. Response starts with: "${text.slice(0, 100)}"`,
          status: response.status,
        }
      }
    } catch (error: unknown) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        return { data: null, error: 'Request timed out', status: 0 }
      }
      const message = error instanceof Error ? error.message : 'Network error'
      return { data: null, error: message, status: 0 }
    } finally {
      clearTimeout(timeout)
    }
  }

  async get<T>(path: string): Promise<ApiResponse<T>> {
    return this.request<T>(path, { method: 'GET' })
  }

  async post<T>(path: string, body?: unknown): Promise<ApiResponse<T>> {
    const init: RequestInit = { method: 'POST' }
    if (body != null) {
      init.body = JSON.stringify(body)
    }
    return this.request<T>(path, init)
  }

  async put<T>(path: string, body?: unknown): Promise<ApiResponse<T>> {
    const init: RequestInit = { method: 'PUT' }
    if (body != null) {
      init.body = JSON.stringify(body)
    }
    return this.request<T>(path, init)
  }

  async delete<T>(path: string): Promise<ApiResponse<T>> {
    return this.request<T>(path, { method: 'DELETE' })
  }
}

let clientInstance: ApiClient | null = null

export function getApiClient(): ApiClient {
  if (clientInstance == null) {
    const apiKey = localStorage.getItem('aigateway_api_key') ?? ''
    clientInstance = new ApiClient({ apiKey })
  }
  return clientInstance
}

export function resetApiClient(): void {
  clientInstance = null
}
