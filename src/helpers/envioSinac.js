import { aplicarDatosSinac, estadoEnvio } from './datosSinac'
import { PARAMS_EMITIBLES, ETIQUETAS } from '@/constants/datosSinac'

/**
 * Capa de envío a SINAC: convierte la selección de analíticas + sus
 * preparaciones en lo que realmente va al XML.
 *
 * Regla de precedencia (§3-R3 del plan):
 * - `listo` / `aprobado` y vigente → se envían los valores preparados.
 * - preparación desfasada (el medido cambió después) → la analítica se
 *   BLOQUEA: no se envía ni lo preparado ni lo medido.
 * - sin preparación, `borrador` o `anulado` → se envían los valores medidos.
 *
 * Nunca muta las filas recibidas: `aplicarDatosSinac` ya devuelve copias.
 */

const idDe = (analitica) => String(analitica?.id)

/**
 * @param {Array<object>} analiticas filas de `analiticas` (las que van al XML)
 * @param {Object<string, object>} preparaciones índice `id` -> preparación vigente
 * @returns {{filas:Array<object>, bloqueadas:Array<object>, resumen:object, hayPreparadas:boolean}}
 */
export const prepararEnvioSinac = (analiticas = [], preparaciones = {}) => {
  const seleccion = analiticas ?? []
  const bloqueadas = []

  for (const analitica of seleccion) {
    const preparacion = preparaciones?.[idDe(analitica)] ?? null
    if (estadoEnvio(preparacion) === 'bloquear') bloqueadas.push(analitica)
  }

  const bloqueadasIds = new Set(bloqueadas.map(idDe))
  const enviables = seleccion.filter((analitica) => !bloqueadasIds.has(idDe(analitica)))

  // Solo las preparaciones que de verdad se envían: `aplicarDatosSinac` no
  // filtra por estado, así que un borrador llegaría al XML si se pasara tal cual.
  const incluidas = {}
  for (const [id, preparacion] of Object.entries(preparaciones ?? {})) {
    if (estadoEnvio(preparacion) === 'incluir') incluidas[String(id)] = preparacion
  }

  // Copias con los valores sustituidos + `sinac` con la marca y la traza
  const filas = aplicarDatosSinac(enviables, incluidas)

  const resumen = {
    total: filas.length,
    preparadas: 0,
    adaptadas: 0,
    medidas: 0,
    omitidos: 0,
    bloqueadas: bloqueadas.length
  }

  for (const fila of filas) {
    if (!fila.sinac) {
      resumen.medidas += 1
      continue
    }
    resumen.preparadas += 1
    if (fila.sinac.adaptada) resumen.adaptadas += 1
    resumen.omitidos += fila.sinac.omitidos?.length ?? 0
  }

  return {
    filas,
    bloqueadas,
    resumen,
    hayPreparadas: resumen.preparadas > 0,
    // El aviso «no reflejan los valores medidos» solo es cierto si algún valor
    // cambió o se dejó de comunicar; una preparación que no toca nada no lo merece.
    hayAdaptados: resumen.adaptadas > 0 || resumen.omitidos > 0
  }
}

/**
 * Filas para `xml_sinac_analiticas`: una por analítica, con los valores tal
 * como se han escrito en el XML, el `COD_MUESTRA_LAB` congelado y la huella
 * del fichero. Es un hecho histórico: no se recalcula ni se reescribe.
 *
 * @param {Array<object>} filas salida de `prepararEnvioSinac`
 * @param {Array<{id:*, cod_muestra_lab:string, valores:object}>} detalle salida de `exportXMLDataDetallado`
 * @param {{hashXml?:string}} opciones
 */
export const registroDeEnvio = (filas = [], detalle = [], { hashXml = null } = {}) => {
  const porId = new Map((detalle ?? []).map((d) => [String(d.id), d]))

  return (filas ?? [])
    .map((fila) => {
      const escrito = porId.get(idDe(fila))
      if (!escrito || !escrito.cod_muestra_lab) return null
      const sinac = fila.sinac ?? null
      return {
        analitica_fk: fila.id,
        preparacion_id: sinac?.preparacion_id ?? null,
        cod_muestra_lab: escrito.cod_muestra_lab,
        valores_enviados: {
          valores: escrito.valores ?? {},
          ajustados: sinac?.ajustados ?? [],
          omitidos: sinac?.omitidos ?? [],
          motivo_codigo: sinac?.motivo_codigo ?? null,
          motivo_detalle: sinac?.motivo_detalle ?? null,
          version: sinac?.version ?? null
        },
        adaptada: Boolean(sinac?.adaptada),
        hash_xml: hashXml
      }
    })
    .filter(Boolean)
}

/** SHA-256 en hexadecimal del texto del XML (huella de lo que se descargó). */
export const hashSha256 = async (texto) => {
  const datos = new TextEncoder().encode(String(texto ?? ''))
  const buffer = await globalThis.crypto.subtle.digest('SHA-256', datos)
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

/** Parámetros que NO se comunican en una preparación, con su nombre legible. */
export const nombresOmitidos = (omitidos = []) =>
  (omitidos ?? []).filter((c) => PARAMS_EMITIBLES.includes(c)).map((c) => ETIQUETAS[c] ?? c)

/** Frase en llano para el diálogo previo a la descarga. */
export const textoResumenEnvio = (resumen = {}) => {
  const total = resumen.total ?? 0
  const preparadas = resumen.preparadas ?? 0
  const adaptadas = resumen.adaptadas ?? 0
  const medidas = resumen.medidas ?? 0
  const omitidos = resumen.omitidos ?? 0

  if (!preparadas && !total) return 'No hay analíticas que enviar.'

  const trozos = []
  if (adaptadas > 0) {
    trozos.push(
      `${adaptadas} de ${total} analítica(s) llevarán valores adaptados (no son los medidos)`
    )
  }
  if (preparadas > adaptadas) {
    trozos.push(
      `${preparadas - adaptadas} irán con los valores medidos porque su preparación no cambia nada`
    )
  }
  if (medidas > 0) {
    trozos.push(`${medidas} no tienen preparación y se envían tal como se midieron`)
  }
  if (omitidos > 0) {
    trozos.push(`${omitidos} parámetro(s) no se comunicarán`)
  }

  return `Se generará un XML con ${total} analítica(s): ${trozos.join('; ')}.`
}

export default {
  prepararEnvioSinac,
  registroDeEnvio,
  hashSha256,
  textoResumenEnvio,
  nombresOmitidos
}
