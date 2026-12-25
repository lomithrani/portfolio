import { env } from '../env';

/**
 * The web app a request came from, when it is an allowed CORS origin: the only address what the API
 * writes to people links to (a meeting's invitation, the email about a proposal)
 */
export const webOrigin = (request: Request): string | undefined => {
  const origin = request.headers.get('origin');
  return origin && env.ALLOWED_DOMAINS.includes(origin) ? origin : undefined;
};
