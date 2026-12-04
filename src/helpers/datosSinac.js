// Dominio puro de la capa «Datos para SINAC» (SINAQ).
// Sin DOM, sin Supabase, sin estado: todo se calcula a partir de las filas.
//
// Regla de oro: NUNCA se escribe sobre la analítica original. Estas funciones
// devuelven copias; el registro de `analiticas` no se toca.

import { toNumberOrNull } from '@/helpers/analiticaPayload'
import {
  PARAMS_EMITIBLES,
  PARAMS_NUMERICOS,
  PARAMS_SOLO_TIPO_29,
  TIPO_CON_CUALITATIVOS,
  ETIQUETAS,
  MOTIVOS,
  MOTIVO_DETALLE_MIN,
  RANGOS_FISICOS
} from '@/constants/datosSinac'

/** Números con coma decimal («0,35») -> 0.35. '' y basura -> null. El 0 se conserva. */
export const parseValor = (valor) => {
  if (typeof valor === 'string' && valor.includes(',')) {
    return toNumberOrNull(valor.replace(',', '.'))
  }
  return toNumberOrNull(valor)
}

/** ¿Está vacío el campo? (0 y '0' NO están vacíos). */
export const estaVacio = (valor) => valor === null || valor === undefined || valor === ''

/**
 * Parámetros que aplican a una analítica: los siete, salvo color/olor/sabor
 * cuando la analítica no es de tipo 29.
 */
export const paramsDe = (analitica) => {
  const tipo = Number(analitica?.type ?? analitica?.tipo)
  return tipo === TIPO_CON_CUALITATIVOS
    ? PARAMS_EMITIBLES
    : PARAMS_EMITIBLES.filter((p) => !PARAMS_SOLO_TIPO_29.includes(p))
}

/** Normaliza el valor preparado de un campo (los cualitativos se guardan tal cual, enteros). */
export const valorPreparado = (preparacion, campo) => {
  const bruto = preparacion?.[campo]
  if (estaVacio(bruto)) return null
  return PARAMS_NUMERICOS.includes(campo) ? parseValor(bruto) : bruto
}

/** ¿Los dos valores son el mismo dato? (0.32 vs '0.32' sí; 0.32 vs 0.320 sí). */
export const mismoValor = (a, b) => {
  if (estaVacio(a) && estaVacio(b)) return true
  if (estaVacio(a) || estaVacio(b)) return false
  const na = Number(a)
  const nb = Number(b)
  if (Number.isFinite(na) && Number.isFinite(nb)) return na === nb
  return String(a) === String(b)
}

/**
 * Estado de un parámetro para una preparación concreta.
 *
 * Precedencia: omitir > sustituir > heredar.
 *
 * @returns {{campo:string, origen:'heredado'|'ajustado'|'omitido', medido:any, enviado:any, delta:number|null}}
 */
export const estadoCampo = (preparacion, analitica, campo) => {
  const medido = analitica?.[campo] ?? null
  const omitido = Array.isArray(preparacion?.campos_omitidos) && preparacion.campos_omitidos.includes(campo)
  if (omitido) return { campo, origen: 'omitido', medido, enviado: null, delta: null }

  const preparado = valorPreparado(preparacion, campo)
  if (preparado === null || mismoValor(preparado, medido)) {
    return { campo, origen: 'heredado', medido, enviado: medido, delta: null }
  }

  const nMedido = Number(medido)
  const nEnviado = Number(preparado)
  const delta =
    Number.isFinite(nMedido) && Number.isFinite(nEnviado) ? nEnviado - nMedido : null

  return { campo, origen: 'ajustado', medido, enviado: preparado, delta }
}

/** Todos los parámetros de la analítica con su estado bajo una preparación. */
export const estadosDe = (preparacion, analitica) =>
  paramsDe(analitica).map((campo) => estadoCampo(preparacion, analitica, campo))

/**
 * Aplica una preparación a la lista de analíticas (para el XML, el PDF y el Excel).
 *
 * Devuelve un array NUEVO: la fila original se copia y solo se sustituyen los
 * parámetros preparados. Cada fila lleva `sinac` con lo necesario para pintar
 * la marca y la trazabilidad; `sinac = null` cuando no hay preparación.
 *
 * @param {Array<object>} analiticas filas de `analiticas`
 * @param {Object<string, object>} preparaciones mapa `id de analítica` -> preparación vigente
 */
export const aplicarDatosSinac = (analiticas = [], preparaciones = {}) =>
  (analiticas ?? []).map((analitica) => {
    const preparacion = preparaciones?.[String(analitica?.id)] ?? null
    if (!preparacion || preparacion.estado === 'anulado') {
      return { ...analitica, sinac: null }
    }

    const estados = estadosDe(preparacion, analitica)
    const fila = { ...analitica }

    for (const estado of estados) {
      if (estado.origen === 'omitido') fila[estado.campo] = null
      else if (estado.origen === 'ajustado') fila[estado.campo] = estado.enviado
    }

    const ajustados = estados.filter((e) => e.origen === 'ajustado').map((e) => e.campo)
    const omitidos = estados.filter((e) => e.origen === 'omitido').map((e) => e.campo)

    fila.sinac = {
      preparacion_id: preparacion.id ?? null,
      version: preparacion.version ?? 1,
      adaptada: ajustados.length > 0,
      motivo_codigo: preparacion.motivo_codigo ?? null,
      motivo_detalle: preparacion.motivo_detalle ?? null,
      ajustados,
      omitidos,
      valores: Object.fromEntries(estados.map((e) => [e.campo, e.enviado]))
    }

    return fila
  })

/**
 * Diferencias reales entre lo medido y lo que se comunica.
 *
 * @returns {{total:number, ajustados:Array, omitidos:Array<string>, porCampo:object}}
 */
export const diffDatosSinac = (preparacion, analitica) => {
  const estados = estadosDe(preparacion, analitica)
  const ajustados = estados.filter((e) => e.origen === 'ajustado')
  const omitidos = estados.filter((e) => e.origen === 'omitido').map((e) => e.campo)

  return {
    total: ajustados.length + omitidos.length,
    ajustados,
    omitidos,
    porCampo: Object.fromEntries(
      ajustados.map((e) => [e.campo, { etiqueta: ETIQUETAS[e.campo], medido: e.medido, enviado: e.enviado, delta: e.delta }])
    )
  }
}

const error = (campo, mensaje) => ({ campo, mensaje })

/**
 * Valida un borrador antes de guardarlo (§4.3 del plan).
 *
 * No sustituye al CHECK de la BD: da mensajes concretos y evita el viaje.
 *
 * @param {object} borrador valores del panel (pueden venir como texto del formulario)
 * @param {object} analitica fila original
 * @returns {{ok:boolean, errores:Array<{campo:string, mensaje:string}>}}
 */
export const validarPreparacion = (borrador = {}, analitica = null) => {
  const errores = []
  const motivo = MOTIVOS.find((m) => m.codigo === borrador?.motivo_codigo)
  if (!motivo) {
    errores.push(error('motivo_codigo', 'Hay que indicar el motivo del ajuste.'))
  }

  const omitidos = Array.isArray(borrador?.campos_omitidos) ? borrador.campos_omitidos : []
  const permitidos = paramsDe(analitica)
  const cambios = []

  for (const campo of PARAMS_EMITIBLES) {
    const bruto = borrador?.[campo]
    const omitido = omitidos.includes(campo)
    const tieneValor = !estaVacio(bruto)

    if (!permitidos.includes(campo) && (omitido || tieneValor)) {
      errores.push(error(campo, `${ETIQUETAS[campo]} no se comunica en este tipo de analítica.`))
      continue
    }

    if (omitido && tieneValor) {
      errores.push(error(campo, 'Un parámetro no puede llevar valor y estar marcado como «no comunicar» a la vez.'))
      continue
    }
    if (omitido) {
      cambios.push(campo)
      continue
    }
    if (!tieneValor) continue

    if (PARAMS_NUMERICOS.includes(campo)) {
      const n = parseValor(bruto)
      if (n === null) {
        errores.push(error(campo, `${ETIQUETAS[campo]} tiene que ser un número.`))
        continue
      }
      const [min, max] = RANGOS_FISICOS[campo] ?? [null, null]
      if (min !== null && n < min) errores.push(error(campo, `${ETIQUETAS[campo]} no puede ser negativo.`))
      if (max !== null && n > max) errores.push(error(campo, `${ETIQUETAS[campo]} no puede pasar de ${max}.`))
      cambios.push(campo)
    } else {
      const n = parseValor(bruto)
      if (n === null || !Number.isInteger(n) || n < 0) {
        errores.push(error(campo, `${ETIQUETAS[campo]} tiene que ser un valor entero.`))
        continue
      }
      cambios.push(campo)
    }
  }

  const detalle = String(borrador?.motivo_detalle ?? '').trim()
  const exige = motivo?.exigeDetalle === true || cambios.length > 1
  if (exige && detalle.length < MOTIVO_DETALLE_MIN) {
    errores.push(
      error(
        'motivo_detalle',
        `Explica el ajuste con al menos ${MOTIVO_DETALLE_MIN} caracteres (${detalle.length} ahora).`
      )
    )
  }

  // La nota interna NO viaja al XML: por sí sola no justifica una preparación,
  // porque el boletín no llevaría ningún dato distinto del medido.
  if (cambios.length === 0 && omitidos.length === 0) {
    errores.push(error('general', 'No hay nada que preparar: ajusta un parámetro o marca uno para no comunicarlo.'))
  }

  return { ok: errores.length === 0, errores }
}

/**
 * Qué hacer con una preparación al generar el XML.
 *
 * - `incluir`: lista para enviar.
 * - `bloquear`: lista, pero el medido ha cambiado después (§9.1.8, opción A).
 * - `excluir`: sin preparación, en borrador o anulada.
 */
export const estadoEnvio = (preparacion) => {
  if (!preparacion) return 'excluir'
  const estado = preparacion.estado
  if (estado !== 'listo' && estado !== 'aprobado') return 'excluir'
  if (preparacion.obsoleto_desde) return 'bloquear'
  return 'incluir'
}

/** Recuento para la cabecera del panel y para el diálogo de exportación. */
export const resumenEnvio = (analiticas = [], preparaciones = {}) => {
  const resumen = { total: analiticas.length, incluir: 0, bloquear: 0, excluir: 0, adaptadas: 0 }
  for (const analitica of analiticas) {
    const preparacion = preparaciones?.[String(analitica?.id)] ?? null
    resumen[estadoEnvio(preparacion)] += 1
    if (preparacion && diffDatosSinac(preparacion, analitica).total > 0) resumen.adaptadas += 1
  }
  return resumen
}
