// Tipos del motor del asistente. Nada acá depende de Next ni de un proveedor de IA: el motor
// habla con un Modelo (Claude Haiku por el AI Gateway en producción, Ollama en la PC, el modo
// sin IA como respaldo, un guion en las pruebas) y con la base, que es la que sabe precios,
// stock y totales.

export type Llamada = { id: string; nombre: string; entrada: Record<string, unknown> };

export type MensajeModelo =
  /** Las instrucciones fijas: quién es, qué negocio atiende y las reglas. No cambian entre turnos. */
  | { rol: 'sistema'; texto: string }
  /** El estado de ahora (horario, pedido en curso, cliente), recién leído de la base. Va después de la historia. */
  | { rol: 'estado'; texto: string }
  | { rol: 'cliente'; texto: string }
  /** `crudo` es lo que devolvió el proveedor tal cual (con sus bloques de razonamiento), para devolvérselo igual. */
  | { rol: 'asistente'; texto: string; llamadas?: Llamada[]; crudo?: unknown }
  | { rol: 'herramienta'; id: string; nombre: string; resultado: string; error?: boolean }
  /** Un aviso del motor después de una respuesta que no pasó los controles: hay que escribirla de nuevo. */
  | { rol: 'control'; texto: string; descartada: string };

/** Lo que el modelo ve de una herramienta: nombre, para qué sirve y sus parámetros (JSON Schema). */
export type DefHerramienta = { nombre: string; descripcion: string; parametros: Record<string, unknown> };

export type Uso = { entrada: number; salida: number; cacheLectura: number; cacheEscritura: number; costoUsd: number };

/** Una vuelta del modelo: o pide herramientas, o contesta (o las dos cosas). */
export type Paso = {
  texto: string;
  llamadas: Llamada[];
  tokensEntrada: number;
  tokensSalida: number;
  /** Uso detallado, cuando el proveedor lo informa (caché y costo). */
  uso?: Uso;
  /** Lo que devolvió el proveedor tal cual, para el próximo paso del mismo turno. */
  crudo?: unknown;
  /** El modelo que respondió este paso, si no es el pedido (por ejemplo, el respaldo sin IA). */
  modelo?: string;
};

export interface Modelo {
  /** Cómo queda anotado en cada turno: «gateway:anthropic/claude-haiku-5.5», «ollama:qwen3.5:9b», «sin-ia», «guion». */
  nombre: string;
  /** `sesion` identifica la conversación (el gateway la usa para mantener el mismo proveedor y su caché). */
  paso(historial: MensajeModelo[], herramientas: DefHerramienta[], senal?: AbortSignal, sesion?: string): Promise<Paso>;
}

/** El proveedor de IA no está disponible (sin créditos, tope, límite, caída): el motor sigue sin IA. */
export class ModeloNoDisponible extends Error {
  motivo: string;
  constructor(motivo: string, mensaje: string) {
    super(mensaje);
    this.motivo = motivo;
  }
}

/** El modelo se negó a responder (clasificadores de seguridad): pasa a una persona. */
export class ModeloSeNego extends Error {}

/** El pedido como lo devuelve la base (public.pedido_json). */
export type PedidoBase = {
  id: string;
  numero: number | null;
  estado: string;
  entrega: 'envio' | 'retiro' | null;
  zona: string | null;
  lugar: string | null;
  direccion: string | null;
  forma_pago: 'efectivo' | 'pos' | 'transferencia' | null;
  nota: string | null;
  subtotal: number;
  costo_envio: number;
  total: number;
  programado_para: string | null;
  items: {
    id: string; codigo: string; nombre: string; unidad: string; cantidad: number;
    precio_unitario: number; importe: number; nota: string | null;
  }[];
  faltantes: string[];
  resumen: string;
};

export type ResultadoTurno = {
  turno: string;
  resultado: 'respondio' | 'derivo' | 'sin_respuesta' | 'error' | 'interrumpido';
  texto: string | null;
  pasos: number;
  corregido: boolean;
  /** El modelo que terminó respondiendo (puede ser el respaldo sin IA). */
  modelo: string;
  costoUsd: number;
};
