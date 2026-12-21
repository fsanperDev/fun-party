import { CheckCircle2, ExternalLink, Eye, EyeOff, KeyRound, Loader2, ShieldCheck, Trash2, XCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { useAiAvailability } from '../hooks/useAi';
import { AI_PROVIDERS, clearAiConfig, saveAiConfig, testAiKey, type AiConfig, type AiProvider } from '../lib/ai';
import { Button } from './ui/Button';
import { useConfirm } from './ui/Confirm';
import { Segmented } from './ui/Segmented';

type TestState = { status: 'idle' | 'testing' | 'ok' | 'error'; message?: string };

type Draft = { model: string; apiKey: string };

/** Modelo sugerido y sin clave para cada proveedor, salvo el guardado, que lleva lo suyo. */
const draftsFrom = (device: AiConfig | null): Record<AiProvider, Draft> => {
  const out = Object.fromEntries(
    (Object.keys(AI_PROVIDERS) as AiProvider[]).map((p) => [p, { model: AI_PROVIDERS[p].defaultModel, apiKey: '' }]),
  ) as Record<AiProvider, Draft>;
  if (device) out[device.provider] = { model: device.model, apiKey: device.apiKey };
  return out;
};

const maskKey = (k: string) => (k.length > 8 ? `••••${k.slice(-4)}` : '••••');

/** Ajustes › IA: proveedor, modelo y clave del usuario (guardados solo en este dispositivo). */
export function AiSettings() {
  const { server, device } = useAiAvailability();
  const confirm = useConfirm();
  const [provider, setProvider] = useState<AiProvider>(device?.provider ?? 'anthropic');
  // Borrador de cada proveedor: al cambiar de pestaña, cada uno conserva su propio modelo y clave
  // (el modelo de un proveedor nunca pasa a otro).
  const [drafts, setDrafts] = useState<Record<AiProvider, Draft>>(() => draftsFrom(device));
  const [showKey, setShowKey] = useState(false);
  const [test, setTest] = useState<TestState>({ status: 'idle' });

  useEffect(() => {
    if (!device) return;
    setProvider(device.provider);
    setDrafts((d) => ({ ...d, [device.provider]: { model: device.model, apiKey: device.apiKey } }));
  }, [device]);

  const info = AI_PROVIDERS[provider];
  const { model, apiKey } = drafts[provider];
  const setDraft = (patch: Partial<Draft>) => {
    setDrafts((d) => ({ ...d, [provider]: { ...d[provider], ...patch } }));
    setTest({ status: 'idle' });
  };
  const setModel = (m: string) => setDraft({ model: m });
  const setApiKey = (k: string) => setDraft({ apiKey: k });
  const dirty = !device || device.provider !== provider || device.model !== model.trim() || device.apiKey !== apiKey.trim();

  function changeProvider(p: AiProvider) {
    setProvider(p);
    setTest({ status: 'idle' });
  }

  async function runTest() {
    if (!apiKey.trim()) return toast.error('Pega primero tu clave');
    setTest({ status: 'testing' });
    try {
      await testAiKey({ provider, apiKey: apiKey.trim(), model: model.trim() || info.defaultModel });
      setTest({ status: 'ok', message: 'Clave válida' });
    } catch (e) {
      setTest({ status: 'error', message: (e as Error).message });
    }
  }

  function save() {
    if (!apiKey.trim()) return toast.error('Pega tu clave antes de guardar');
    saveAiConfig({ provider, apiKey: apiKey.trim(), model: model.trim() || info.defaultModel });
    toast.success(`Clave de ${info.label} guardada en este dispositivo`);
  }

  async function remove() {
    const ok = await confirm({
      title: '¿Borrar la clave de IA?',
      description: 'Se eliminará de este dispositivo. Podrás volver a añadirla cuando quieras.',
      confirmLabel: 'Borrar',
      danger: true,
    });
    if (!ok) return;
    clearAiConfig();
    setDrafts(draftsFrom(null));
    setTest({ status: 'idle' });
    toast('Clave borrada de este dispositivo');
  }

  return (
    <div className="space-y-4">
      <div className="flex gap-3 rounded-[18px] border border-violet-500/30 bg-violet-500/10 p-4 text-sm text-violet-100">
        <ShieldCheck className="mt-0.5 size-4 shrink-0" />
        <p>
          Usa tu propia clave de <b>Claude</b>, <b>Gemini</b> o <b>ChatGPT</b> para «Crear ficha con IA» y «Completar con IA». La clave se
          guarda <b>solo en este dispositivo</b>: no se sube a ningún sitio ni se incluye en la copia de seguridad. Pon un límite de gasto en la
          consola del proveedor.
        </p>
      </div>

      {server && (
        <p className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-200">
          Este servidor ya tiene IA configurada y se usará primero. Tu clave solo se usará si el servidor no la tiene.
        </p>
      )}

      {device && (
        <div className="card flex items-center gap-3 px-4 py-3 text-sm">
          <KeyRound className="size-4 text-violet-300" />
          <span className="flex-1">
            Guardada: <b>{AI_PROVIDERS[device.provider].label}</b> · <span className="font-mono text-xs">{device.model}</span> ·{' '}
            <span className="font-mono text-xs">{maskKey(device.apiKey)}</span>
          </span>
        </div>
      )}

      <div className="card space-y-4 p-4">
        <div>
          <p className="label">Proveedor</p>
          <Segmented
            value={provider}
            onChange={changeProvider}
            options={(Object.keys(AI_PROVIDERS) as AiProvider[]).map((p) => ({ value: p, label: AI_PROVIDERS[p].label }))}
          />
        </div>

        <div>
          <label className="label" htmlFor="ai-key">
            Clave API de {info.label} ({info.company})
          </label>
          <div className="relative">
            <input
              id="ai-key"
              type={showKey ? 'text' : 'password'}
              autoComplete="off"
              spellCheck={false}
              className="field pr-11 font-mono text-sm"
              placeholder={info.keyPlaceholder}
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
            />
            <button
              type="button"
              aria-label={showKey ? 'Ocultar clave' : 'Mostrar clave'}
              onClick={() => setShowKey((v) => !v)}
              className="absolute top-1/2 right-3 -translate-y-1/2 text-zinc-400 hover:text-zinc-100"
            >
              {showKey ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </button>
          </div>
          <a href={info.keyUrl} target="_blank" rel="noreferrer" className="mt-1.5 inline-flex items-center gap-1 text-xs text-violet-300">
            Conseguir una clave de {info.label} <ExternalLink className="size-3" />
          </a>
        </div>

        <div>
          <label className="label" htmlFor="ai-model">
            Modelo
          </label>
          <input
            id="ai-model"
            className="field font-mono text-sm"
            placeholder={info.defaultModel}
            value={model}
            onChange={(e) => setModel(e.target.value)}
          />
          <p className="mt-1.5 text-xs text-zinc-500">
            Sugerido: <span className="font-mono">{info.defaultModel}</span>. Los modelos cambian con el tiempo;{' '}
            <a href={info.modelsUrl} target="_blank" rel="noreferrer" className="text-violet-300">
              ver modelos disponibles
            </a>
            .
          </p>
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
            {test.status === 'testing' ? 'Probando la clave…' : test.message}
          </p>
        )}

        <div className="grid grid-cols-2 gap-2">
          <Button variant="secondary" onClick={runTest} disabled={!apiKey.trim() || test.status === 'testing'}>
            Probar clave
          </Button>
          <Button onClick={save} disabled={!apiKey.trim() || !dirty}>
            Guardar
          </Button>
        </div>
        {device && (
          <Button variant="danger" className="w-full" onClick={remove}>
            <Trash2 className="size-4" /> Borrar clave
          </Button>
        )}
      </div>
    </div>
  );
}
