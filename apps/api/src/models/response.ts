import type { StatusCode } from 'hono/utils/http-status'

export interface APIError {
  message: string
  code: string
}

/** A success. `error?: never` lets the union discriminate. */
export interface SuccessResponse<T = unknown> {
  status: StatusCode
  data: T
  error?: never
}

/** A failure. */
export interface ErrorResponse {
  status: StatusCode
  data?: never
  error: APIError
}

/** One or the other, never both. Narrow with `if (res.error)`. */
export type StandardResponse<T = unknown> = SuccessResponse<T> | ErrorResponse
