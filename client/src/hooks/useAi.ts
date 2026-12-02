import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { AI_CONFIG_EVENT, generateGameSheet, loadAiConfig, type AiConfig } from '../lib/ai';
import { api } from '../lib/api';
import type { Game } from '../lib/types';
import { keys } from './queries';

/** Configuración de IA de este dispositivo; se actualiza al guardarla o borrarla. */
export function useAiConfig(): AiConfig | null {
  const [cfg, setCfg] = useState(() => loadAiConfig());
  useEffect(() => {
    const update = () => setCfg(loadAiConfig());
    window.addEventListener(AI_CONFIG_EVENT, update);
    window.addEventListener('storage', update);
    return () => {
      window.removeEventListener(AI_CONFIG_EVENT, update);
      window.removeEventListener('storage', update);
    };
  }, []);
  return cfg;
}

/**
 * ¿Hay IA disponible? El servidor (ANTHROPIC_API_KEY) tiene prioridad;
 * si no, se usa la clave guardada en este dispositivo.
 */
export function useAiAvailability() {
  const device = useAiConfig();
  const { data: integrations } = useQuery({ queryKey: ['integrations'], queryFn: () => api.games.integrations() });
  const server = Boolean(integrations?.ai);
  return { server, device, available: server || Boolean(device), source: server ? ('server' as const) : device ? ('device' as const) : null };
}

/** Texto con los datos ya conocidos de una ficha, para dar contexto a la IA. */
export function gameContext(g: Partial<Game>): string {
  const lines: string[] = [];
  if (g.manufacturer) lines.push(`Editorial: ${g.manufacturer}`);
  if (g.min_players || g.max_players) lines.push(`Jugadores: ${g.min_players ?? '?'}–${g.max_players ?? '?'}`);
  if (g.category) lines.push(`Categoría: ${g.category}`);
  if (g.description) lines.push(`Descripción: ${g.description}`);
  if (g.objective) lines.push(`Objetivo: ${g.objective}`);
  if (g.rules?.length) lines.push(`Normas ya escritas: ${g.rules.join(' / ')}`);
  return lines.join('\n');
}

/** Fichas que se están generando ahora mismo en este navegador. */
const running = new Set<string>();
const RUNNING_EVENT = 'funparty:ai-running';
const setRunning = (id: string, on: boolean) => {
  if (on) running.add(id);
  else running.delete(id);
  window.dispatchEvent(new Event(RUNNING_EVENT));
};

/** ¿Se está generando esta ficha en este navegador? */
export function useAiRunning(id: string) {
  const [on, setOn] = useState(() => running.has(id));
  useEffect(() => {
    const update = () => setOn(running.has(id));
    update();
    window.addEventListener(RUNNING_EVENT, update);
    return () => window.removeEventListener(RUNNING_EVENT, update);
  }, [id]);
  return on;
}

/**
 * Generación de fichas con la clave del dispositivo: la ficha se crea al momento en estado
 * "pending" y se completa cuando responde la IA (igual que el flujo del servidor).
 */
export function useDeviceAiGeneration() {
  const qc = useQueryClient();
  const cfg = useAiConfig();

  const fill = useCallback(
    async (game: Pick<Game, 'id' | 'name'> & Partial<Game>) => {
      if (!cfg) throw new Error('Configura una clave de IA en Ajustes › IA');
      const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: keys.games })]);
      if (running.has(game.id)) return;
      setRunning(game.id, true);
      await api.games.update(game.id, { ai_status: 'pending', ai_error: null });
      await refresh();
      try {
        const sheet = await generateGameSheet(cfg, game.name, gameContext(game));
        await api.games.update(game.id, { ...sheet, name: sheet.name || game.name, ai_status: 'ready', ai_error: null, rules_source: 'ai', rules_refs: [] });
        toast.success(`Ficha de ${sheet.name || game.name} lista`);
      } catch (e) {
        await api.games.update(game.id, { ai_status: 'error', ai_error: (e as Error).message });
        toast.error((e as Error).message);
      } finally {
        setRunning(game.id, false);
        await refresh();
      }
    },
    [cfg, qc],
  );

  /** Crea la ficha y lanza la generación en segundo plano; devuelve la ficha creada. */
  const create = useCallback(
    async (name: string) => {
      const g = await api.games.create({ name });
      void fill(g);
      return g;
    },
    [fill],
  );

  return { cfg, create, fill };
}
