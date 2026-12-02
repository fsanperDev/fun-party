import { Router } from 'express';
import { h, HttpError, int, str } from '../lib/http.js';
import { bggSearch, bggThing } from '../lib/integrations.js';

/** Búsqueda y ficha de BoardGameGeek con el token del servidor (BGG_API_TOKEN). */
export function bggRouter() {
  const r = Router();
  r.get(
    '/search',
    h(async (req) => {
      const q = str(req.query.q, 100);
      if (q.length < 2) throw new HttpError(400, 'Escribe al menos 2 letras');
      return bggSearch(q);
    }),
  );
  r.get(
    '/thing',
    h(async (req) => {
      const id = int(req.query.id);
      if (!id || id <= 0) throw new HttpError(400, 'Id de BoardGameGeek no válido');
      return bggThing(id);
    }),
  );
  return r;
}
