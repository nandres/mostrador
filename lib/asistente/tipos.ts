// Tipos del motor del asistente. Nada acá depende de Next ni de un proveedor de IA: el motor
// habla con un Modelo (Ollama en la PC, el AI Gateway en producción, un guion en las pruebas)
// y con la base, que es la que sabe precios, stock y totales.

export type Llamada = { id: string; nombre: string; entrada: Record<string, unknown> };

export type MensajeModelo =
  | { rol: 'sistema'; texto: string }
  | { rol: 'cliente'; texto: string }
  | { rol: 'asistente'; texto: string; llamadas?: Llamada[] }
  | { rol: 'herramienta'; id: string; nombre: string; resultado: string };

/** Lo que el modelo ve de una herramienta: nombre, para qué sirve y sus parámetros (JSON Schema). */
export type DefHerramienta = { nombre: string; descripcion: string; parametros: Record<string, unknown> };

/** Una vuelta del modelo: o pide herramientas, o contesta (o las dos cosas). */
export type Paso = { texto: string; llamadas: Llamada[]; tokensEntrada: number; tokensSalida: number };

export interface Modelo {
  /** Cómo queda anotado en cada turno: «ollama:qwen3.5:9b», «guion». */
  nombre: string;
  paso(historial: MensajeModelo[], herramientas: DefHerramienta[], senal?: AbortSignal): Promise<Paso>;
}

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
};
