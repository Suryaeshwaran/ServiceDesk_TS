export class ApiError extends Error {
  status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export async function request<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const { headers, ...rest } = options
  const isFormData =
    typeof FormData !== 'undefined' && rest.body instanceof FormData

  const response = await fetch(path, {
    credentials: 'include',
    ...rest,
    headers: {
      // For uploads the browser sets the multipart boundary itself
      ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
      'X-Requested-With': 'ServiceDesk',
      ...(headers as Record<string, string> | undefined),
    },
  })

  if (!response.ok) {
    let detail = 'Request failed'
    try {
      const body = await response.json()
      if (typeof body.detail === 'string') {
        detail = body.detail
      }
    } catch {
      // response had no JSON body; keep the generic message
    }
    throw new ApiError(response.status, detail)
  }

  if (response.status === 204) {
    return undefined as T
  }

  return response.json() as Promise<T>
}