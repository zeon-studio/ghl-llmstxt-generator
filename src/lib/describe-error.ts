import axios from "axios";

/**
 * Makes an error safe to log. Axios errors carry the whole request, including
 * the Authorization header and, for token requests, the client secret and
 * refresh token. Keep only what helps with debugging.
 */
export function describeError(error: unknown): unknown {
  if (!axios.isAxiosError(error)) return error;

  return {
    message: error.message,
    code: error.code,
    method: error.config?.method,
    url: error.config?.url,
    status: error.response?.status,
    response: error.response?.data,
  };
}
