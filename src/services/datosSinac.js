import { supabase, assertAuthenticated } from './supabase'
import { logAudit } from './auditLog'
import { useLoginStore } from '@/stores/login'
import { toNumberOrNull } from '@/helpers/analiticaPayload'
import {
  PARAMS_EMITIBLES,
  PARAMS_CUALITATIVOS,
  MOTIVOS
} from '@/constants/datosSinac'
import { estaVacio, parseValor, validarPreparacion } from '@/helpers/datosSinac'

/**
 * Servicio de la capa de preparación de datos para SINAC.
 *
 * Reglas que aquí NO se implementan porque ya viven en la BD
 * (`sql/datos-sinac.sql`): numerar versiones, marcar la anterior como no
 * vigente, copiar `original_snapshot`, calcular/congelar `huella_original`,
 * marcar la deriva cuando cambia el medido, rechazar reescrituras (UPDATE de
 * valores), impedir DELETE e impedir `listo` con deriva.
 *
 * El servicio solo: valida con los helpers puros, arma el payload mínimo,
 * inserta (siempre INSERT: cada guardado es una versión) y traduce los errores
 * de la BD a frases para el usuario.
 */

/** Columnas de lectura de una preparación (explícitas: nunca `*`). */
export const COLUMNAS_PREPARACION = [
  'id',
  'analitica_fk',
  'version',
  'vigente',
  ...PARAMS_EMITIBLES,
  'observaciones_sinac',
  'campos_omitidos',
  'motivo_codigo',
  'motivo_detalle',
  'notas_por_campo',
  'original_snapshot',
  'huella_original',
  'estado',
  'autor_email',
  'autor_nombre',
  'creado_en',
  'actualizado_en',
  'obsoleto_desde',
  'obsoleto_motivo',
  'reconfirmado_en'
].join(', ')

/** Columnas de la vista de estado (badge del listado y del panel). */
const COLUMNAS_ESTADO =
  'analitica_id, preparacion_id, version, estado, autor_email, creado_en, ' +
  'obsoleto_desde, obsoleto_motivo, reconfirmado_en, desfasada, ' +
  'lista_para_exportar, en_borrador, anulada, num_omitidos'

/** Estados que un guardado normal puede fijar. `anulado` va por `anularPreparacion`. */
const ESTADOS_GUARDABLES = ['borrador', 'listo']

const ESTADOS_QUE_ADMITE_LA_BD = ['borrador', 'listo', 'aprobado', 'anulado']

/** Datos de la analítica que hacen falta para validar y para el snapshot. */
const COLUMNAS_ANALITICA = ['id', 'type', ...PARAMS_EMITIBLES].join(', ')

/** Usuario de la sesión, con el mismo origen que usa `auditLog`. */
const autorDeSesion = () => {
  try {
    const loginStore = useLoginStore()
    return {
      email: loginStore.userEmail || '',
      nombre: loginStore.userName || null
    }
  } catch {
    return { email: '', nombre: null }
  }
}

/** Error con la lista de errores de validación adjunta, para pintarlos por campo. */
const errorDeValidacion = (errores) => {
  const error = new Error('Faltan datos para guardar la preparación.')
  error.name = 'ValidacionSinacError'
  error.codigo = 'validacion'
  error.errores = errores
  return error
}

/**
 * Traduce un error de PostgREST/Postgres a una frase accionable.
 * El texto de la BD ya es específico (p. ej. la deriva); se conserva.
 */
export const mensajeDeError = (error) => {
  if (!error) return 'Error desconocido.'
  const delMotor = String(error.message ?? '').trim()

  switch (error.code) {
    case '42501':
      if (/inmutable/i.test(delMotor)) {
        return `${delMotor} Guarda como versión nueva en lugar de modificar la existente.`
      }
      if (/no admite DELETE/i.test(delMotor)) {
        return `${delMotor} Anula la preparación en lugar de borrarla.`
      }
      return delMotor || 'Permiso denegado: solo gestores y administradores pueden preparar datos para SINAC.'
    case '23514':
      return delMotor || 'La preparación no cumple una regla de la base de datos.'
    case '23505':
      return 'Otra preparación se guardó al mismo tiempo. Recarga y vuelve a intentarlo.'
    case '23503':
      return 'La analítica ya no existe: no se puede preparar.'
    case 'PGRST116':
      return 'No se encontró la preparación: puede que se haya anulado o sustituido por otra versión.'
    default:
      return delMotor || 'No se pudo completar la operación.'
  }
}

const falla = (error) => {
  const traducido = new Error(mensajeDeError(error))
  traducido.codigo = error?.code ?? 'desconocido'
  traducido.original = error
  throw traducido
}

/**
 * Preparación vigente de una analítica (o `null` si no tiene ninguna).
 * `maybeSingle` evita el error de PostgREST cuando no hay fila.
 */
export const getPreparacionVigente = async (analiticaFk) => {
  if (analiticaFk === null || analiticaFk === undefined) return null

  const { data, error } = await supabase
    .from('analiticas_sinac')
    .select(COLUMNAS_PREPARACION)
    .eq('analitica_fk', analiticaFk)
    .eq('vigente', true)
    .maybeSingle()

  if (error) falla(error)
  return data ?? null
}

/**
 * Preparaciones vigentes de un lote de analíticas, indexadas por `analitica_fk`
 * en texto (es lo que esperan `aplicarDatosSinac` y `resumenEnvio`).
 *
 * Se trocea la lista para no pasarse del límite de longitud de la URL.
 */
export const getPreparacionesPorAnalitica = async (analiticaIds = [], { trozo = 150 } = {}) => {
  const ids = [...new Set((analiticaIds ?? []).filter((id) => id !== null && id !== undefined))]
  const indice = {}
  if (ids.length === 0) return indice

  for (let i = 0; i < ids.length; i += trozo) {
    const bloque = ids.slice(i, i + trozo)
    const { data, error } = await supabase
      .from('analiticas_sinac')
      .select(COLUMNAS_PREPARACION)
      .in('analitica_fk', bloque)
      .eq('vigente', true)

    if (error) falla(error)
    for (const fila of data ?? []) indice[String(fila.analitica_fk)] = fila
  }

  return indice
}

/** Todas las versiones de una analítica, la más reciente primero (trazabilidad). */
export const getHistorialPreparaciones = async (analiticaFk) => {
  if (analiticaFk === null || analiticaFk === undefined) return []

  const { data, error } = await supabase
    .from('analiticas_sinac')
    .select(COLUMNAS_PREPARACION)
    .eq('analitica_fk', analiticaFk)
    .order('version', { ascending: false })

  if (error) falla(error)
  return data ?? []
}

/**
 * Estado de deriva de un lote, leído de `v_analiticas_sinac_deriva`:
 * `desfasada`, `lista_para_exportar`, `en_borrador`, `anulada`, `num_omitidos`.
 * Es la consulta barata del listado (no trae snapshot ni notas).
 */
export const getEstadoDeriva = async (analiticaIds = [], { trozo = 150 } = {}) => {
  const ids = [...new Set((analiticaIds ?? []).filter((id) => id !== null && id !== undefined))]
  const indice = {}
  if (ids.length === 0) return indice

  for (let i = 0; i < ids.length; i += trozo) {
    const bloque = ids.slice(i, i + trozo)
    const { data, error } = await supabase
      .from('v_analiticas_sinac_deriva')
      .select(COLUMNAS_ESTADO)
      .in('analitica_id', bloque)

    if (error) falla(error)
    for (const fila of data ?? []) indice[String(fila.analitica_id)] = fila
  }

  return indice
}

/**
 * Huella del original tal como la calcula la BD (misma función que usa el
 * trigger), útil para comprobar a mano si una preparación está desfasada.
 */
export const getHuellaActual = async (analiticaFk) => {
  const { data, error } = await supabase.rpc('sinac_huella_analitica', {
    p_analitica: analiticaFk
  })
  if (error) falla(error)
  return data ?? null
}

/** Analítica mínima (tipo + siete parámetros) para validar y comparar. */
const leerAnalitica = async (analiticaFk) => {
  const { data, error } = await supabase
    .from('analiticas')
    .select(COLUMNAS_ANALITICA)
    .eq('id', analiticaFk)
    .maybeSingle()

  if (error) falla(error)
  if (!data) {
    const error2 = new Error('La analítica ya no existe: no se puede preparar.')
    error2.codigo = '23503'
    throw error2
  }
  return data
}

/** Campos que el panel manda en `datos` (valores, omisiones y notas). */
const camposDeDatos = (datos = {}) => {
  const valores = {}
  for (const campo of PARAMS_EMITIBLES) {
    const bruto = datos?.[campo]
    if (estaVacio(bruto)) {
      valores[campo] = null
      continue
    }
    const n = parseValor(bruto)
    // Valor no numérico: se manda tal cual para que `validarPreparacion` lo
    // señale como error; nunca se convierte en 0 por accidente.
    if (n === null) {
      valores[campo] = bruto
      continue
    }
    // Los organolépticos son smallint: se truncan a entero, nunca a texto.
    valores[campo] = PARAMS_CUALITATIVOS.includes(campo) ? Math.trunc(n) : n
  }

  const omitidos = Array.isArray(datos?.campos_omitidos) ? datos.campos_omitidos : []

  const notas = {}
  for (const campo of PARAMS_EMITIBLES) {
    const nota = String(datos?.notas_por_campo?.[campo] ?? '').trim()
    if (nota) notas[campo] = nota
  }

  return {
    ...valores,
    campos_omitidos: omitidos,
    notas_por_campo: notas,
    observaciones_sinac: String(datos?.observaciones_sinac ?? '').trim() || null,
    motivo_codigo: String(datos?.motivo_codigo ?? '').trim() || null,
    motivo_detalle: String(datos?.motivo_detalle ?? '').trim() || null,
    estado: String(datos?.estado ?? 'borrador').trim() || 'borrador'
  }
}

/**
 * Guarda una preparación como **versión nueva** (nunca actualiza la anterior:
 * la BD la deja con `vigente = false`).
 *
 * @param {object} opciones
 * @param {number|string} opciones.analiticaId
 * @param {object} [opciones.analitica] fila original si ya la tiene el panel (evita una lectura)
 * @param {object} opciones.datos valores del formulario, omitidos, motivo, notas
 * @param {{email:string, nombre?:string}} [opciones.autor] por defecto, el usuario de la sesión
 * @param {'borrador'|'listo'} [opciones.estado] atajo si no va dentro de `datos`
 */
export const guardarPreparacion = async ({
  analiticaId,
  analitica = null,
  datos = {},
  autor = null,
  estado = null
} = {}) => {
  assertAuthenticated('preparar datos para SINAC')

  const original = analitica ?? (await leerAnalitica(analiticaId))
  const fk = analiticaId ?? original?.id
  if (fk === null || fk === undefined) {
    throw new Error('Falta la analítica que se quiere preparar.')
  }

  const payload = camposDeDatos({ ...datos, ...(estado ? { estado } : {}) })

  if (!ESTADOS_GUARDABLES.includes(payload.estado)) {
    throw new Error(`Estado no válido al guardar: ${payload.estado}.`)
  }

  const { ok, errores } = validarPreparacion(payload, original)
  if (!ok) throw errorDeValidacion(errores)

  const quien = autor?.email ? autor : autorDeSesion()
  if (!quien.email) {
    throw new Error('No se pudo identificar al usuario que prepara los datos.')
  }

  const { data, error } = await supabase
    .from('analiticas_sinac')
    .insert({
      analitica_fk: fk,
      ...payload,
      autor_email: quien.email,
      autor_nombre: quien.nombre ?? null
    })
    .select(COLUMNAS_PREPARACION)
    .single()

  if (error) falla(error)

  logAudit('CREATE', 'analiticas_sinac', data.id, null, {
    analitica_fk: fk,
    version: data.version,
    motivo_codigo: data.motivo_codigo,
    campos_omitidos: data.campos_omitidos,
    estado: data.estado
  })

  return data
}

/**
 * Reconfirma una preparación desfasada: abre una versión nueva con los mismos
 * valores, la huella recalculada por la BD y sin marca de deriva.
 *
 * Solo tiene sentido si está desfasada: si no, no se crea ruido de versiones.
 */
export const reconfirmarPreparacion = async (
  preparacionId,
  { autor = null, motivo_codigo = null, motivo_detalle = null } = {}
) => {
  assertAuthenticated('reconfirmar datos para SINAC')

  const { data: actual, error } = await supabase
    .from('analiticas_sinac')
    .select(COLUMNAS_PREPARACION)
    .eq('id', preparacionId)
    .single()

  if (error) falla(error)
  if (!actual) throw new Error('No se encontró la preparación a reconfirmar.')
  if (actual.estado === 'anulado') {
    throw new Error('La preparación está anulada: guarda una preparación nueva.')
  }
  if (!actual.obsoleto_desde) {
    throw new Error('La preparación no está desfasada: no hace falta reconfirmarla.')
  }

  const quien = autor?.email ? autor : autorDeSesion()
  if (!quien.email) {
    throw new Error('No se pudo identificar al usuario que reconfirma.')
  }

  const motivo = motivo_codigo ?? actual.motivo_codigo
  if (!MOTIVOS.some((m) => m.codigo === motivo)) {
    throw new Error(`Motivo no válido al reconfirmar: ${motivo}.`)
  }

  const { data, error: errInsert } = await supabase
    .from('analiticas_sinac')
    .insert({
      analitica_fk: actual.analitica_fk,
      ...PARAMS_EMITIBLES.reduce((acc, campo) => {
        acc[campo] = toNumberOrNull(actual[campo])
        return acc
      }, {}),
      observaciones_sinac: actual.observaciones_sinac,
      campos_omitidos: actual.campos_omitidos ?? [],
      motivo_codigo: motivo,
      motivo_detalle: motivo_detalle ?? actual.motivo_detalle,
      notas_por_campo: actual.notas_por_campo ?? {},
      estado: 'borrador',
      reconfirmado_en: new Date().toISOString(),
      autor_email: quien.email,
      autor_nombre: quien.nombre ?? null
    })
    .select(COLUMNAS_PREPARACION)
    .single()

  if (errInsert) falla(errInsert)

  logAudit('CREATE', 'analiticas_sinac', data.id, actual, {
    analitica_fk: data.analitica_fk,
    version: data.version,
    motivo: 'reconfirmacion',
    motivo_deriva: actual.obsoleto_motivo
  })

  return data
}

/** Cambia solo el estado (el resto de columnas es inmutable en la BD). */
const cambiarEstado = async (preparacionId, estado, { desde = null } = {}) => {
  if (!ESTADOS_QUE_ADMITE_LA_BD.includes(estado)) {
    throw new Error(`Estado no válido: ${estado}.`)
  }

  const { data: previo, error } = await supabase
    .from('analiticas_sinac')
    .select(COLUMNAS_PREPARACION)
    .eq('id', preparacionId)
    .single()

  if (error) falla(error)
  if (!previo) throw new Error('No se encontró la preparación.')
  if (desde && previo.estado !== desde) {
    throw new Error(
      `La preparación está en «${previo.estado}»: no se puede pasar a «${estado}» desde aquí.`
    )
  }

  const { data, error: errUpdate } = await supabase
    .from('analiticas_sinac')
    .update({ estado })
    .eq('id', preparacionId)
    .select(COLUMNAS_PREPARACION)
    .single()

  if (errUpdate) {
    if (
      errUpdate.code === '23514' &&
      (previo.obsoleto_desde || /desfasad/i.test(String(errUpdate.message ?? '')))
    ) {
      const error2 = new Error(
        `La preparación está desfasada (${previo.obsoleto_motivo ?? 'el medido cambió'}): ` +
          'reconfírmala con el valor actual antes de marcarla lista.'
      )
      error2.codigo = 'deriva'
      error2.errores = [{ campo: 'estado', mensaje: error2.message }]
      throw error2
    }
    falla(errUpdate)
  }

  logAudit('UPDATE', 'analiticas_sinac', preparacionId, { estado: previo.estado }, { estado })
  return data
}

/** Pasa una preparación de `borrador` a `listo` (la BD rechaza si hay deriva). */
export const marcarListo = (preparacionId) => cambiarEstado(preparacionId, 'listo', { desde: 'borrador' })

/** Devuelve una preparación `listo` a `borrador` para seguir editando. */
export const volverABorrador = (preparacionId) =>
  cambiarEstado(preparacionId, 'borrador', { desde: 'listo' })

/**
 * Anula una preparación. No se borra: queda como histórico con su autor y su
 * motivo (la BD prohíbe DELETE). Si estaba lista, deja de enviarse.
 */
export const anularPreparacion = async (preparacionId, { detalle = null } = {}) => {
  assertAuthenticated('anular datos para SINAC')

  const datos = await cambiarEstado(preparacionId, 'anulado')
  if (detalle) {
    logAudit('UPDATE', 'analiticas_sinac', preparacionId, null, { anulada_motivo: detalle })
  }
  return datos
}
