/** The API's base URL. Dev uses :3000 for the API and :5174 for this page. See docs/dev-ports.md. */
export const API_BASE_URL: string
  = import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:3000'
