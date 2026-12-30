// Los modelos que puede usar el motor. Todos cumplen la misma interfaz: reciben el historial y las
// herramientas, y devuelven un paso (texto, llamadas a herramientas, o las dos cosas).
//
// Cuál se usa en cada turno lo decide modeloParaTurno(): Claude Haiku 5.5 por el AI Gateway si hay
// clave y el gasto del mes no llegó al tope; Ollama en la PC si así lo dice MOSTRADOR_MODELO; y
// siempre con el modo sin IA de respaldo, que atiende cuando el proveedor no está.

import type { SupabaseClient } from '@supabase/supabase-js';
import { modeloClaude } from './modelo-claude.ts';
import { modeloSinIA } from './sin-ia.ts';
import type { DefHerramienta, Llamada, MensajeModelo, Modelo, Paso } from './tipos.ts';
import { ModeloNoDisponible } from './tipos.ts';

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
      const messages = historial.flatMap(m => {
        switch (m.rol) {
          case 'sistema':
          case 'estado':
            return [{ role: 'system', content: m.texto }];
          case 'cliente': return [{ role: 'user', content: m.texto }];
          case 'asistente': return [{
            role: 'assistant', content: m.texto,
            ...(m.llamadas?.length ? { tool_calls: m.llamadas.map(l => ({ function: { name: l.nombre, arguments: l.entrada } })) } : {}),
          }];
          case 'herramienta': return [{ role: 'tool', content: m.resultado, tool_name: m.nombre }];
          case 'control': return [
            { role: 'assistant', content: m.descartada },
            { role: 'user', content: `[Control interno: esto no lo escribió el cliente.] ${m.texto}` },
          ];
        }
      });
      let r: Response;
      try {
        r = await fetch(`${url}/api/chat`, {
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
      } catch (e) {
        if (senal?.aborted) throw e;
        throw new ModeloNoDisponible('ollama_apagado', `No se pudo hablar con Ollama en ${url}: ${(e as Error).message}`);
      }
      if (!r.ok) throw new ModeloNoDisponible(`ollama_${r.status}`, `Ollama respondió ${r.status}: ${(await r.text()).slice(0, 300)}`);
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

/**
 * El modelo principal con el modo sin IA de respaldo: si el principal no está disponible (sin
 * créditos, tope, límite, caída), lo que queda del turno lo atiende el respaldo, y el paso queda
 * anotado con el modelo que respondió de verdad.
 */
export function conRespaldo(principal: Modelo, respaldo: Modelo = modeloSinIA()): Modelo & { motivo: () => string | null } {
  let caido: string | null = null;
  return {
    nombre: principal.nombre,
    motivo: () => caido,
    async paso(historial, herramientas, senal, sesion) {
      if (!caido) {
        try {
          return await principal.paso(historial, herramientas, senal, sesion);
        } catch (e) {
          if (!(e instanceof ModeloNoDisponible)) throw e;
          caido = e.motivo;
          console.warn(`[modelo] ${principal.nombre} no disponible (${e.motivo}): sigue el modo sin IA. ${e.message}`);
        }
      }
      return { ...(await respaldo.paso(historial, herramientas, senal, sesion)), modelo: respaldo.nombre };
    },
  };
}

export type Eleccion = { modelo: Modelo; motivo: string | null };

/**
 * El modelo de este turno. MOSTRADOR_MODELO elige el principal: «gateway:anthropic/claude-haiku-5.5»
 * (lo normal en producción), «ollama:qwen3.5:9b» (en la PC) o «sin-ia». Si no está definido, o
 * quedó vacío como en .env.example, usa el gateway cuando hay clave y Ollama cuando no.
 */
export async function modeloParaTurno(db: SupabaseClient): Promise<Eleccion> {
  const hayClave = !!(process.env.AI_GATEWAY_API_KEY || process.env.VERCEL_OIDC_TOKEN);
  const elegido = process.env.MOSTRADOR_MODELO || (hayClave ? 'gateway:anthropic/claude-haiku-5.5' : 'ollama:qwen3.5:9b');

  if (elegido === 'sin-ia') return { modelo: modeloSinIA(), motivo: 'configurado' };
  if (elegido.startsWith('ollama:')) return { modelo: conRespaldo(modeloOllama(elegido.slice('ollama:'.length))), motivo: null };
  if (!elegido.startsWith('gateway:')) throw new Error(`MOSTRADOR_MODELO no reconocido: ${elegido}`);

  // El tope del mes: al 90 % se pasa al modo sin IA, antes de que el gateway corte.
  const tope = Number(process.env.MOSTRADOR_TOPE_USD_MES ?? '2');
  const { data: gasto, error } = await db.rpc('gasto_del_mes');
  if (error) throw new Error(`gasto_del_mes: ${error.message}`);
  if (Number(gasto) >= tope * 0.9) return { modelo: modeloSinIA(), motivo: 'tope_del_mes' };

  // El tope de turnos con IA por día de la demo pública.
  const porDia = Number(process.env.MOSTRADOR_TURNOS_IA_DIA ?? '400');
  const { error: e2 } = await db.rpc('contar_uso', { p_clave: 'demo:turnos-ia', p_por: 'dia', p_tope: porDia });
  if (e2?.code === 'MOS40') return { modelo: modeloSinIA(), motivo: 'tope_del_dia' };
  if (e2) throw new Error(`contar_uso: ${e2.message}`);

  const esfuerzo = (process.env.MOSTRADOR_ESFUERZO ?? 'medium') as 'low' | 'medium' | 'high';
  return { modelo: conRespaldo(modeloClaude({ modelo: elegido.slice('gateway:'.length), esfuerzo })), motivo: null };
}

/** Para los scripts: el modelo que dice MOSTRADOR_MODELO, con el respaldo sin IA. */
export function modeloDelEntorno(): Modelo {
  const elegido = process.env.MOSTRADOR_MODELO || 'ollama:qwen3.5:9b';
  if (elegido === 'sin-ia') return modeloSinIA();
  if (elegido.startsWith('ollama:')) return conRespaldo(modeloOllama(elegido.slice('ollama:'.length)));
  if (elegido.startsWith('gateway:')) {
    return conRespaldo(modeloClaude({ modelo: elegido.slice('gateway:'.length), esfuerzo: (process.env.MOSTRADOR_ESFUERZO ?? 'medium') as 'low' | 'medium' | 'high' }));
  }
  throw new Error(`MOSTRADOR_MODELO no reconocido: ${elegido}`);
}
