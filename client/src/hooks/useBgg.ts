import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { API_BASE, api } from '../lib/api';
import { BGG_CONFIG_EVENT, loadBggConfig, validProxyUrl, type BggConfig, type BggSource } from '../lib/bgg';

/** Configuración de BGG de este dispositivo; se actualiza al guardarla o borrarla. */
export function useBggConfig(): BggConfig {
  const [cfg, setCfg] = useState(() => loadBggConfig());
  useEffect(() => {
    const update = () => setCfg(loadBggConfig());
    window.addEventListener(BGG_CONFIG_EVENT, update);
    window.addEventListener('storage', update);
    return () => {
      window.removeEventListener(BGG_CONFIG_EVENT, update);
      window.removeEventListener('storage', update);
    };
  }, []);
  return cfg;
}

/**
 * ¿Se puede consultar BoardGameGeek? Primero el servidor propio (BGG_API_TOKEN);
 * si no, el intermediario configurado (con o sin token del dispositivo).
 */
export function useBggAvailability(): { source: BggSource | null; server: boolean; cfg: BggConfig } {
  const cfg = useBggConfig();
  const { data: integrations } = useQuery({ queryKey: ['integrations'], queryFn: () => api.games.integrations() });
  const server = Boolean(integrations?.bgg);
  const source: BggSource | null = server
    ? { kind: 'server', apiBase: API_BASE }
    : validProxyUrl(cfg.proxyUrl)
      ? { kind: 'proxy', cfg }
      : null;
  return { source, server, cfg };
}
