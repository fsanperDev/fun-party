import { CheckCircle2, Dice5, ExternalLink, Eye, EyeOff, Loader2, Trash2, XCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { useBggAvailability } from '../hooks/useBgg';
import { clearBggConfig, DEFAULT_PROXY_URL, saveBggConfig, testBggConnection, validProxyUrl } from '../lib/bgg';
import { Button } from './ui/Button';
import { useConfirm } from './ui/Confirm';

type TestState = { status: 'idle' | 'testing' | 'ok' | 'error'; message?: string };

/** Ajustes › IA y BGG: intermediario de BoardGameGeek y token opcional (solo en este dispositivo). */
export function BggSettings() {
  const { server, cfg } = useBggAvailability();
  const confirm = useConfirm();
  const [proxyUrl, setProxyUrl] = useState(cfg.proxyUrl);
  const [token, setToken] = useState(cfg.token);
  const [showToken, setShowToken] = useState(false);
  const [test, setTest] = useState<TestState>({ status: 'idle' });

  useEffect(() => {
    setProxyUrl(cfg.proxyUrl);
    setToken(cfg.token);
  }, [cfg.proxyUrl, cfg.token]);

  const dirty = proxyUrl.trim().replace(/\/+$/, '') !== cfg.proxyUrl || token.trim() !== cfg.token;
  const hasSaved = Boolean(cfg.token) || (Boolean(cfg.proxyUrl) && cfg.proxyUrl !== DEFAULT_PROXY_URL);

  async function runTest() {
    setTest({ status: 'testing' });
    try {
      setTest({ status: 'ok', message: await testBggConnection({ proxyUrl, token }) });
    } catch (e) {
      setTest({ status: 'error', message: (e as Error).message });
    }
  }

  function save() {
    if (!validProxyUrl(proxyUrl)) return toast.error('La dirección del intermediario debe empezar por https://');
    saveBggConfig({ proxyUrl, token });
    toast.success('Configuración de BoardGameGeek guardada en este dispositivo');
  }

  async function remove() {
    const ok = await confirm({
      title: '¿Borrar la configuración de BGG?',
      description: 'Se eliminarán de este dispositivo la dirección y el token.',
      confirmLabel: 'Borrar',
      danger: true,
    });
    if (!ok) return;
    clearBggConfig();
    setTest({ status: 'idle' });
    toast('Configuración de BGG borrada de este dispositivo');
  }

  return (
    <div className="space-y-3 pt-2">
      <div className="flex items-center gap-2">
        <Dice5 className="size-5 text-violet-300" />
        <h2 className="text-lg font-bold">BoardGameGeek</h2>
      </div>
      <p className="text-sm text-zinc-400">
        Sirve para buscar el juego al escribir su nombre y rellenar editorial, jugadores e imagen oficial. BGG no deja que una web le pregunte
        directamente, así que hace falta un pequeño <b>intermediario</b> (gratis en Cloudflare). El token, si lo pones aquí, solo se envía a ese
        intermediario.
      </p>

      {server && (
        <p className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-200">
          Este servidor ya tiene BoardGameGeek configurado y se usará primero.
        </p>
      )}

      <div className="card space-y-4 p-4">
        <div>
          <label className="label" htmlFor="bgg-proxy">
            Dirección del intermediario
          </label>
          <input
            id="bgg-proxy"
            className="field font-mono text-sm"
            inputMode="url"
            spellCheck={false}
            placeholder="https://fun-party-bgg.tu-usuario.workers.dev"
            value={proxyUrl}
            onChange={(e) => {
              setProxyUrl(e.target.value);
              setTest({ status: 'idle' });
            }}
          />
          {DEFAULT_PROXY_URL && <p className="mt-1.5 text-xs text-zinc-500">Esta web ya trae uno configurado; normalmente no hace falta cambiarlo.</p>}
        </div>

        <div>
          <label className="label" htmlFor="bgg-token">
            Token de BGG (opcional)
          </label>
          <div className="relative">
            <input
              id="bgg-token"
              type={showToken ? 'text' : 'password'}
              autoComplete="off"
              spellCheck={false}
              className="field pr-11 font-mono text-sm"
              placeholder="Vacío si el intermediario ya tiene el suyo"
              value={token}
              onChange={(e) => {
                setToken(e.target.value);
                setTest({ status: 'idle' });
              }}
            />
            <button
              type="button"
              aria-label={showToken ? 'Ocultar token' : 'Mostrar token'}
              onClick={() => setShowToken((v) => !v)}
              className="absolute top-1/2 right-3 -translate-y-1/2 text-zinc-400 hover:text-zinc-100"
            >
              {showToken ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </button>
          </div>
          <a
            href="https://boardgamegeek.com/applications"
            target="_blank"
            rel="noreferrer"
            className="mt-1.5 inline-flex items-center gap-1 text-xs text-violet-300"
          >
            Solicitar un token en BoardGameGeek <ExternalLink className="size-3" />
          </a>
        </div>

        {test.status !== 'idle' && (
          <p
            role="status"
            className={
              test.status === 'ok'
                ? 'flex items-center gap-2 text-sm text-emerald-300'
                : test.status === 'error'
                  ? 'flex items-start gap-2 text-sm text-rose-300'
                  : 'flex items-center gap-2 text-sm text-zinc-400'
            }
          >
            {test.status === 'testing' && <Loader2 className="size-4 animate-spin" />}
            {test.status === 'ok' && <CheckCircle2 className="size-4" />}
            {test.status === 'error' && <XCircle className="mt-0.5 size-4 shrink-0" />}
            {test.status === 'testing' ? 'Probando la conexión…' : test.message}
          </p>
        )}

        <div className="grid grid-cols-2 gap-2">
          <Button variant="secondary" onClick={runTest} disabled={!proxyUrl.trim() || test.status === 'testing'}>
            Probar conexión
          </Button>
          <Button onClick={save} disabled={!proxyUrl.trim() || !dirty}>
            Guardar
          </Button>
        </div>
        {hasSaved && (
          <Button variant="danger" className="w-full" onClick={remove}>
            <Trash2 className="size-4" /> Borrar configuración de BGG
          </Button>
        )}
      </div>
    </div>
  );
}
