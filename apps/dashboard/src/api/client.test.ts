import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { ApiClient, getApiClient, resetApiClient } from './client'

function mockFetch(response: Partial<Response> & { body?: unknown }): void {
  vi.fn().mockResolvedValue({
    ok: true,
    status: 200,
    headers: new Headers({ 'content-type': 'application/json' }),
    text: () => Promise.resolve(JSON.stringify(response.body)),
    ...response,
  })
}

describe('ApiClient', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.stubGlobal('fetch', vi.fn())
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    resetApiClient()
  })

  it('creates with default options', () => {
    const client = new ApiClient()
    expect(client.getBaseUrl()).toBe('')
  })

  it('creates with custom base URL', () => {
    const client = new ApiClient({ baseUrl: 'http://localhost:3000' })
    expect(client.getBaseUrl()).toBe('http://localhost:3000')
  })

  it('setApiKey updates the key', () => {
    const client = new ApiClient()
    client.setApiKey('test-key')
    // setApiKey is void, just verify it doesn't throw
    expect(() => client.setApiKey('new-key')).not.toThrow()
  })

  it('GET request succeeds', async () => {
    const mockResponse = { foo: 'bar' }
    vi.mocked(fetch).mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'application/json' }),
      text: () => Promise.resolve(JSON.stringify(mockResponse)),
    } as Response)

    const client = new ApiClient({ baseUrl: 'http://test' })
    const result = await client.get<typeof mockResponse>('/api/test')

    expect(result.data).toEqual(mockResponse)
    expect(result.error).toBeNull()
    expect(result.status).toBe(200)
    expect(fetch).toHaveBeenCalledWith(
      'http://test/api/test',
      expect.objectContaining({ method: 'GET' })
    )
  })

  it('POST request sends body', async () => {
    const requestBody = { name: 'test' }
    vi.mocked(fetch).mockResolvedValue({
      ok: true,
      status: 201,
      headers: new Headers({ 'content-type': 'application/json' }),
      text: () => Promise.resolve(JSON.stringify({ id: '1' })),
    } as Response)

    const client = new ApiClient({ baseUrl: 'http://test' })
    await client.post('/api/items', requestBody)

    expect(fetch).toHaveBeenCalledWith(
      'http://test/api/items',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify(requestBody),
      })
    )
  })

  it('PUT request sends body', async () => {
    vi.mocked(fetch).mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'application/json' }),
      text: () => Promise.resolve(JSON.stringify({ updated: true })),
    } as Response)

    const client = new ApiClient({ baseUrl: 'http://test' })
    await client.put('/api/items/1', { name: 'updated' })

    expect(fetch).toHaveBeenCalledWith(
      'http://test/api/items/1',
      expect.objectContaining({
        method: 'PUT',
        body: JSON.stringify({ name: 'updated' }),
      })
    )
  })

  it('DELETE request succeeds', async () => {
    vi.mocked(fetch).mockResolvedValue({
      ok: true,
      status: 204,
      headers: new Headers(),
      text: () => Promise.resolve(''),
    } as Response)

    const client = new ApiClient({ baseUrl: 'http://test' })
    const result = await client.delete('/api/items/1')

    expect(result.status).toBe(204)
    expect(fetch).toHaveBeenCalledWith(
      'http://test/api/items/1',
      expect.objectContaining({ method: 'DELETE' })
    )
  })

  it('returns error on HTTP 4xx', async () => {
    vi.mocked(fetch).mockResolvedValue({
      ok: false,
      status: 404,
      statusText: 'Not Found',
      headers: new Headers({ 'content-type': 'application/json' }),
      text: () => Promise.resolve(JSON.stringify({ error: 'Not found' })),
    } as Response)

    const client = new ApiClient({ baseUrl: 'http://test' })
    const result = await client.get('/api/missing')

    expect(result.data).toBeNull()
    expect(result.error).toBe('Not found')
    expect(result.status).toBe(404)
  })

  it('returns generic error for non-JSON error response', async () => {
    vi.mocked(fetch).mockResolvedValue({
      ok: false,
      status: 500,
      statusText: 'Internal Server Error',
      headers: new Headers({ 'content-type': 'text/plain' }),
      text: () => Promise.resolve('Server Error'),
    } as Response)

    const client = new ApiClient({ baseUrl: 'http://test' })
    const result = await client.get('/api/error')

    expect(result.data).toBeNull()
    expect(result.error).toBe('HTTP 500: Internal Server Error')
    expect(result.status).toBe(500)
  })

  it('returns error on network failure', async () => {
    vi.mocked(fetch).mockRejectedValue(new Error('Network error'))

    const client = new ApiClient({ baseUrl: 'http://test' })
    const result = await client.get('/api/fail')

    expect(result.data).toBeNull()
    expect(result.error).toBe('Network error')
    expect(result.status).toBe(0)
  })

  it('returns timeout error on AbortError', async () => {
    const abortError = new DOMException('The operation was aborted.', 'AbortError')
    vi.mocked(fetch).mockRejectedValue(abortError)

    const client = new ApiClient({ baseUrl: 'http://test' })
    const result = await client.get('/api/slow')

    expect(result.data).toBeNull()
    expect(result.error).toBe('Request timed out')
    expect(result.status).toBe(0)
  })

  it('handles empty 204 response', async () => {
    vi.mocked(fetch).mockResolvedValue({
      ok: true,
      status: 204,
      headers: new Headers(),
      text: () => Promise.resolve(''),
    } as Response)

    const client = new ApiClient({ baseUrl: 'http://test' })
    const result = await client.get('/api/no-content')

    expect(result.data).toBeNull()
    expect(result.error).toBeNull()
    expect(result.status).toBe(204)
  })

  it('handles 401 by removing API key', async () => {
    vi.mocked(fetch).mockResolvedValue({
      ok: false,
      status: 401,
      statusText: 'Unauthorized',
      headers: new Headers(),
      text: () => Promise.resolve(''),
    } as Response)

    const removeItemSpy = vi.spyOn(Storage.prototype, 'removeItem')

    const client = new ApiClient({ baseUrl: 'http://test' })
    const result = await client.get('/api/unauthorized')

    expect(result.status).toBe(401)
    expect(result.error).toBe('Unauthorized')
    expect(removeItemSpy).toHaveBeenCalledWith('aigateway_api_key')

    removeItemSpy.mockRestore()
  })

  it('handles invalid JSON response', async () => {
    vi.mocked(fetch).mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'application/json' }),
      text: () => Promise.resolve('not json {{{'),
    } as Response)

    const client = new ApiClient({ baseUrl: 'http://test' })
    const result = await client.get('/api/bad-json')

    expect(result.data).toBeNull()
    expect(result.error).toContain('Invalid JSON response')
    expect(result.status).toBe(200)
  })

  it('handles non-JSON content-type gracefully', async () => {
    vi.mocked(fetch).mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'application/octet-stream' }),
      text: () => Promise.resolve('binary data'),
    } as Response)

    const client = new ApiClient({ baseUrl: 'http://test' })
    const result = await client.get('/api/binary')

    expect(result.data).toBeNull()
    expect(result.error).toContain('Unexpected response type')
  })

  it('includes Authorization header when API key is set', async () => {
    vi.mocked(fetch).mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'application/json' }),
      text: () => Promise.resolve(JSON.stringify({ ok: true })),
    } as Response)

    const client = new ApiClient({ baseUrl: 'http://test', apiKey: 'sk-test-key' })
    await client.get('/api/test')

    const callArgs = vi.mocked(fetch).mock.calls[0]
    const headers = callArgs?.[1]?.headers as Record<string, string>
    expect(headers?.Authorization).toBe('Bearer sk-test-key')
  })
})

describe('getApiClient', () => {
  beforeEach(() => {
    resetApiClient()
    vi.spyOn(Storage.prototype, 'getItem').mockReturnValue(null)
  })

  afterEach(() => {
    vi.restoreAllMocks()
    resetApiClient()
  })

  it('creates a singleton instance', () => {
    const client1 = getApiClient()
    const client2 = getApiClient()
    expect(client1).toBe(client2)
  })
})

describe('resetApiClient', () => {
  it('allows creating a new instance after reset', () => {
    const client1 = getApiClient()
    resetApiClient()
    const client2 = getApiClient()
    expect(client1).not.toBe(client2)
  })
})
