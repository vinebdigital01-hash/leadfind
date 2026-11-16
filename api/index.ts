import type { IncomingMessage, ServerResponse } from 'http';
import { createApiApp } from '../server';

const app = createApiApp();

export default function handler(req: IncomingMessage, res: ServerResponse) {
  const parsed = new URL(req.url || '/api', 'http://localhost');
  const forwardedPath = parsed.searchParams.get('__path');
  if (forwardedPath !== null) {
    parsed.searchParams.delete('__path');
    const cleanPath = forwardedPath.replace(/^\/+/, '');
    if (
      parsed.pathname === '/api' ||
      parsed.pathname === '/api/' ||
      parsed.pathname === '/api/index'
    ) {
      parsed.pathname = cleanPath ? `/api/${cleanPath}` : '/api';
    }
  }
  if (!parsed.pathname.startsWith('/api')) {
    parsed.pathname = parsed.pathname.startsWith('/')
      ? `/api${parsed.pathname}`
      : `/api/${parsed.pathname}`;
  }
  const qs = parsed.searchParams.toString();
  req.url = qs ? `${parsed.pathname}?${qs}` : parsed.pathname;

  return app(
    req as unknown as Parameters<typeof app>[0],
    res as unknown as Parameters<typeof app>[1]
  );
}
