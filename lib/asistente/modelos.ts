// Los modelos que puede usar el motor. Todos cumplen la misma interfaz: reciben el historial y las
// herramientas, y devuelven un paso (texto, llamadas a herramientas, o las dos cosas).

import type { DefHerramienta, Llamada, MensajeModelo, Modelo, Paso } from './tipos.ts';

let contador = 0;
const idLlamada = () => `ll-${Date.now().toString(36)}-${(contador++).toString(36)}`;

/**
 * Ollama, en la PC (por defecto qwen3.5:9b). Usa la API propia de Ollama para poder apagar el
 * modo de razonamiento (think: false), que con herramientas solo agrega demora.
 */
export function modeloOllama(modelo: string, url = process.env.OLLAMA_URL ?? 'http://127.0.0.1:11434'): Modelo {
  return {
    nombre: `ollama:${modelo}`,
    async paso(historial: MensajeModelo[], herramientas: DefHerramienta[], senal?: AbortSignal): Promise<Paso> {
      const messages = historial.map(m => {
        switch (m.rol) {
          case 'sistema': return { role: 'system', content: m.texto };
          case 'cliente': return { role: 'user', content: m.texto };
          case 'asistente': return {
            role: 'assistant', content: m.texto,
            ...(m.llamadas?.length ? { tool_calls: m.llamadas.map(l => ({ function: { name: l.nombre, arguments: l.entrada } })) } : {}),
          };
          case 'herramienta': return { role: 'tool', content: m.resultado, tool_name: m.nombre };
        }
      });
      const r = await fetch(`${url}/api/chat`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        signal: senal,
        body: JSON.stringify({
          model: modelo,
          messages,
          tools: herramientas.map(h => ({ type: 'function', function: { name: h.nombre, description: h.descripcion, parameters: h.parametros } })),
          stream: false,
          think: false,
          keep_alive: '20m',
          options: { temperature: 0.2, num_ctx: 16384 },
        }),
      });
      if (!r.ok) throw new Error(`Ollama respondió ${r.status}: ${(await r.text()).slice(0, 300)}`);
      const j = await r.json() as {
        message?: { content?: string; tool_calls?: { function: { name: string; arguments: unknown } }[] };
        prompt_eval_count?: number; eval_count?: number;
      };
      const llamadas: Llamada[] = (j.message?.tool_calls ?? []).map(c => ({
        id: idLlamada(),
        nombre: c.function.name,
        entrada: (typeof c.function.arguments === 'string' ? JSON.parse(c.function.arguments) : c.function.arguments ?? {}) as Record<string, unknown>,
      }));
      return {
        texto: limpiar(j.message?.content ?? ''),
        llamadas,
        tokensEntrada: j.prompt_eval_count ?? 0,
        tokensSalida: j.eval_count ?? 0,
      };
    },
  };
}

/** Saca un bloque de razonamiento si el modelo lo escribió igual. */
function limpiar(texto: string) {
  return texto.replace(/<think>[\s\S]*?<\/think>/g, '').trim();
}

export type PasoGuion = { texto?: string; llamadas?: { nombre: string; entrada?: Record<string, unknown> }[] };

/**
 * Un modelo de guion: devuelve los pasos que se le dieron, en orden. Para las pruebas del motor,
 * sin red. Guarda lo que vio en cada paso para poder revisarlo.
 */
export function modeloGuion(pasos: (PasoGuion | ((historial: MensajeModelo[]) => PasoGuion))[]) {
  const vistos: MensajeModelo[][] = [];
  let i = 0;
  const modelo: Modelo & { vistos: MensajeModelo[][] } = {
    nombre: 'guion',
    vistos,
    async paso(historial) {
      vistos.push(structuredClone(historial));
      const p = pasos[i++];
      if (!p) throw new Error('El guion se quedó sin pasos.');
      const paso = typeof p === 'function' ? p(historial) : p;
      return {
        texto: paso.texto ?? '',
        llamadas: (paso.llamadas ?? []).map(l => ({ id: idLlamada(), nombre: l.nombre, entrada: l.entrada ?? {} })),
        tokensEntrada: 0,
        tokensSalida: 0,
      };
    },
  };
  return modelo;
}

/** El modelo que dice MOSTRADOR_MODELO: «ollama:qwen3.5:9b» (por defecto). */
export function modeloDelEntorno(): Modelo {
  const elegido = process.env.MOSTRADOR_MODELO ?? 'ollama:qwen3.5:9b';
  if (elegido.startsWith('ollama:')) return modeloOllama(elegido.slice('ollama:'.length));
  throw new Error(`MOSTRADOR_MODELO no reconocido: ${elegido}`);
}
