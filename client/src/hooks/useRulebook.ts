import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getRulebook, listRulebooks } from '../lib/rulebooks/store';

export const rulebookKey = (gameId: string) => ['rulebook', gameId] as const;

/** Reglamento guardado en este dispositivo para un juego (o null). */
export const useRulebook = (gameId: string) =>
  useQuery({ queryKey: rulebookKey(gameId), queryFn: () => getRulebook(gameId), enabled: Boolean(gameId), staleTime: Infinity });

export const useRulebookList = () => useQuery({ queryKey: ['rulebook', '__list'], queryFn: listRulebooks });

export function useRefreshRulebooks() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: ['rulebook'] });
}
