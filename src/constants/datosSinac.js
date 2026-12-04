// Catálogo de la preparación de datos SINAC (capa «Datos para SINAC»).
// Solo datos: la lógica vive en `src/helpers/datosSinac.js`.
//
// Los códigos de motivo deben coincidir EXACTAMENTE con el CHECK de
// `public.analiticas_sinac.motivo_codigo` (sql/datos-sinac.sql).

/** Los siete parámetros que viajan en el XML, en el mismo orden que `sinac_huella`. */
export const PARAMS_EMITIBLES = ['cloro', 'cloro_combinado', 'ph', 'turbidez', 'color', 'olor', 'sabor']

/** Parámetros con magnitud física y unidad. */
export const PARAMS_NUMERICOS = ['cloro', 'cloro_combinado', 'ph', 'turbidez']

/** Parámetros cualitativos: se guardan como entero ordinal (1 = correcto). */
export const PARAMS_CUALITATIVOS = ['color', 'olor', 'sabor']

/** Solo se ofrecen en analíticas de tipo 29 (las que llevan determinaciones organolépticas). */
export const PARAMS_SOLO_TIPO_29 = PARAMS_CUALITATIVOS

/** Tipo de analítica que admite color/olor/sabor. */
export const TIPO_CON_CUALITATIVOS = 29

export const ETIQUETAS = {
  cloro: 'Cloro libre',
  cloro_combinado: 'Cloro combinado',
  ph: 'pH',
  turbidez: 'Turbidez',
  color: 'Color',
  olor: 'Olor',
  sabor: 'Sabor'
}

export const UNIDADES = {
  cloro: 'mg/l',
  cloro_combinado: 'mg/l',
  ph: '',
  turbidez: 'UNT',
  color: '',
  olor: '',
  sabor: ''
}

/**
 * Catálogo inicial de motivos (§4.3 del plan). El responsable de calidad valida
 * la lista final; aquí solo se refleja lo acordado.
 */
export const MOTIVOS = [
  { codigo: 'error_medicion', etiqueta: 'Error de medición o del equipo', exigeDetalle: false },
  { codigo: 'muestra_no_valida', etiqueta: 'Muestra mal tomada o contaminada', exigeDetalle: false },
  { codigo: 'limite_deteccion', etiqueta: 'Por debajo del límite de detección', exigeDetalle: false },
  { codigo: 'redondeo', etiqueta: 'Ajuste de redondeo o unidades', exigeDetalle: false },
  { codigo: 'valor_estimado', etiqueta: 'Valor estimado / imputado', exigeDetalle: true },
  { codigo: 'incidencia_red', etiqueta: 'Avería, purga, obra o lavado de red', exigeDetalle: false },
  { codigo: 'otro', etiqueta: 'Otro motivo', exigeDetalle: true }
]

/** Longitud mínima del detalle cuando es obligatorio. */
export const MOTIVO_DETALLE_MIN = 20

/**
 * Límites FÍSICOS, no legales: sirven para cazar un dedazo, no para decidir si
 * el agua cumple. Los niveles paramétricos del RD 3/2023 los firma Calidad y
 * no se replican aquí. `null` = sin tope superior.
 */
export const RANGOS_FISICOS = {
  ph: [0, 14],
  turbidez: [0, null],
  cloro: [0, null],
  cloro_combinado: [0, null]
}

/** Estados posibles en BD. `aprobado` existe en el CHECK pero no se usa aún. */
export const ESTADOS = ['borrador', 'listo', 'aprobado', 'anulado']

/** Orígenes de un valor en la UI y en el PDF/Excel. */
export const ORIGENES = { heredado: 'Medido', ajustado: 'Adaptado', omitido: 'No comunicado' }
