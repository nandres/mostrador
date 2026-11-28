// Claude por el AI Gateway de Vercel, con el SDK oficial de Anthropic apuntado al gateway (que
// habla la API de Mensajes). En producción el modelo es Claude Haiku 5.5.
//
// Lo que importa de Haiku 5.5 para este uso:
//  · Piensa por su cuenta (razonamiento adaptativo, siempre encendido): no se apaga, se regula
//    con el esfuerzo. Sus bloques de razonamiento se le devuelven sin tocar dentro del turno.
//  · No acepta temperature ni top_p: el comportamiento se guía desde las instrucciones.
//  · La conversación solo crece (nunca se edita lo ya enviado): las instrucciones fijas van en el
//    primer bloque de system, con caché; el estado del turno, en un segundo bloque; y el aviso de
//    corrección, como mensaje de sistema al final, después del último mensaje del cliente.

import Anthropic from '@anthropic-ai/sdk';
import type { DefHerramienta, Llamada, MensajeModelo, Modelo, Paso, Uso } from './tipos.ts';
import { ModeloNoDisponible, ModeloSeNego } from './tipos.ts';

/** Dólares por millón de tokens (prompts de hasta 100.000 tokens). */
const PRECIOS: Record<string, { entrada: number; salida: number }> = {
  'anthropic/claude-haiku-5.5': { entrada: 0.10, salida: 0.50 },
  'anthropic/claude-sonnet-5.5': { entrada: 2, salida: 10 },
};

export function costoDe(modelo: string, u: { entrada: number; salida: number; cacheLectura: number; cacheEscritura: number }) {
  const p = PRECIOS[modelo];
  if (!p) return 0;
  return (u.entrada * p.entrada + u.cacheEscritura * p.entrada * 1.25 + u.cacheLectura * p.entrada * 0.1 + u.salida * p.salida) / 1e6;
}

export type OpcionesClaude = {
  modelo?: string;
  esfuerzo?: 'low' | 'medium' | 'high';
  cliente?: Anthropic;
};

export function clienteGateway() {
  const clave = process.env.AI_GATEWAY_API_KEY || process.env.VERCEL_OIDC_TOKEN;
  if (!clave) throw new ModeloNoDisponible('sin_clave', 'Falta AI_GATEWAY_API_KEY (o VERCEL_OIDC_TOKEN en Vercel).');
  return new Anthropic({ apiKey: clave, baseURL: 'https://ai-gateway.vercel.sh', maxRetries: 1, timeout: 60_000 });
}

/** Pasa el historial del motor al formato de la API de Mensajes. */
export function aMensajes(historial: MensajeModelo[], conSistemaEnMedio = true) {
  const system: Anthropic.TextBlockParam[] = [];
  const messages: Anthropic.MessageParam[] = [];
  const ultimo = () => messages.at(-1);

  for (const m of historial) {
    switch (m.rol) {
      case 'sistema':
        // Las instrucciones fijas: el corte del caché va acá, así se reusa entre conversaciones del negocio.
        system.push({ type: 'text', text: m.texto, cache_control: { type: 'ephemeral' } });
        break;
      case 'estado':
        system.push({ type: 'text', text: m.texto });
        break;
      case 'cliente': {
        const u = ultimo();
        if (u && u.role === 'user' && Array.isArray(u.content)) u.content.push({ type: 'text', text: m.texto });
        else messages.push({ role: 'user', content: [{ type: 'text', text: m.texto }] });
        break;
      }
      case 'asistente': {
        // La primera entrada tiene que ser del usuario: lo que haya antes del primer mensaje del cliente se omite.
        if (messages.length === 0) break;
        const contenido = (m.crudo as Anthropic.ContentBlockParam[] | undefined) ?? [
          ...(m.texto ? [{ type: 'text' as const, text: m.texto }] : []),
          ...(m.llamadas ?? []).map(l => ({ type: 'tool_use' as const, id: l.id, name: l.nombre, input: l.entrada })),
        ];
        if (contenido.length) messages.push({ role: 'assistant', content: contenido });
        break;
      }
      case 'herramienta': {
        // Todos los resultados de un paso van juntos, en un solo mensaje.
        const bloque: Anthropic.ToolResultBlockParam = { type: 'tool_result', tool_use_id: m.id, content: m.resultado, ...(m.error ? { is_error: true } : {}) };
        const u = ultimo();
        if (u && u.role === 'user' && Array.isArray(u.content) && u.content.every(b => b.type === 'tool_result')) u.content.push(bloque);
        else messages.push({ role: 'user', content: [bloque] });
        break;
      }
      case 'control':
        // La respuesta descartada no se manda: el aviso va como mensaje de sistema, el canal del
        // operador, que el cliente no puede imitar. Si el gateway no lo acepta, va como recordatorio.
        if (conSistemaEnMedio) messages.push({ role: 'system', content: m.texto });
        else messages.push({ role: 'user', content: [{ type: 'text', text: `<system-reminder>${m.texto}</system-reminder>` }] });
        break;
    }
  }
  return { system, messages };
}

export function aHerramientas(defs: DefHerramienta[]): Anthropic.Tool[] {
  return defs.map(d => ({ name: d.nombre, description: d.descripcion, input_schema: d.parametros as Anthropic.Tool.InputSchema }));
}

/** Los errores del gateway que no son culpa del pedido: sin créditos, tope, límite, caída. */
function noDisponible(e: unknown) {
  if (e instanceof Anthropic.APIConnectionError) return new ModeloNoDisponible('conexion', e.message);
  if (e instanceof Anthropic.APIError && e.status && [401, 402, 403, 408, 429, 500, 502, 503, 504, 529].includes(e.status)) {
    return new ModeloNoDisponible(`http_${e.status}`, e.message);
  }
  return null;
}

export function modeloClaude(op: OpcionesClaude = {}): Modelo {
  const modelo = op.modelo ?? 'anthropic/claude-haiku-5.5';
  const esfuerzo = op.esfuerzo ?? 'medium';
  let cliente: Anthropic | null = op.cliente ?? null;
  let sistemaEnMedio = true;

  return {
    nombre: `gateway:${modelo}`,
    async paso(historial, herramientas, senal, sesion): Promise<Paso> {
      cliente ??= clienteGateway();
      const pedir = (enMedio: boolean) => {
        const { system, messages } = aMensajes(historial, enMedio);
        return cliente!.messages.create({
          model: modelo,
          max_tokens: 4096,
          system,
          messages,
          tools: aHerramientas(herramientas),
          tool_choice: { type: 'auto' },
          output_config: { effort: esfuerzo },
          // Caché automático: el corte avanza con la conversación y los pasos del turno lo reusan.
          cache_control: { type: 'ephemeral' },
        }, { signal: senal, ...(sesion ? { headers: { 'x-session-id': sesion } } : {}) });
      };

      let r: Anthropic.Message;
      try {
        r = await pedir(sistemaEnMedio);
      } catch (e) {
        // Si el gateway no acepta un mensaje de sistema a mitad de la conversación, el aviso va como recordatorio.
        if (sistemaEnMedio && e instanceof Anthropic.BadRequestError && /role|system/i.test(e.message) && historial.some(m => m.rol === 'control')) {
          sistemaEnMedio = false;
          try { r = await pedir(false); } catch (e2) { throw noDisponible(e2) ?? e2; }
        } else {
          throw noDisponible(e) ?? e;
        }
      }

      if (r.stop_reason === 'refusal') throw new ModeloSeNego(`El modelo no respondió (${r.stop_details?.category ?? 'sin categoría'}).`);
      if (r.stop_reason === 'max_tokens') throw new Error('La respuesta se cortó por max_tokens.');

      const texto = r.content.filter((b): b is Anthropic.TextBlock => b.type === 'text').map(b => b.text).join('\n').trim();
      const llamadas: Llamada[] = r.content
        .filter((b): b is Anthropic.ToolUseBlock => b.type === 'tool_use')
        .map(b => ({ id: b.id, nombre: b.name, entrada: (b.input ?? {}) as Record<string, unknown> }));
      const uso: Uso = {
        entrada: r.usage.input_tokens ?? 0,
        salida: r.usage.output_tokens ?? 0,
        cacheLectura: r.usage.cache_read_input_tokens ?? 0,
        cacheEscritura: r.usage.cache_creation_input_tokens ?? 0,
        costoUsd: 0,
      };
      uso.costoUsd = costoDe(modelo, uso);
      return {
        texto,
        llamadas,
        tokensEntrada: uso.entrada + uso.cacheLectura + uso.cacheEscritura,
        tokensSalida: uso.salida,
        uso,
        // Se devuelve tal cual en el próximo paso, con los bloques de razonamiento.
        crudo: r.content,
      };
    },
  };
}
