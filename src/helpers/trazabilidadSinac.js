import { ETIQUETAS, MOTIVOS, ORIGENES } from '@/constants/datosSinac'

/**
 * Hoja «Trazabilidad SINAC» del Excel: una fila por parámetro que NO viaja
 * igual que se midió, con lo medido, lo comunicado y el motivo.
 *
 * Existe para que un tercero (calidad, inspección) pueda auditar el fichero
 * sin abrir la aplicación: qué se envió, de dónde salió y por qué.
 *
 * @param {Array<object>} filas analíticas ya fusionadas (llevan `sinac`)
 * @param {Map<string, object>|Object} medidas valor medido original por id
 * @param {{banda?: string}} opciones
 * @returns {Array<Array<string|number>>} matriz para `XLSX.utils.aoa_to_sheet`
 */

const CABECERAS = [
  'Analítica',
  'Fecha',
  'Punto de muestreo',
  'Parámetro',
  'Valor medido',
  'Valor a comunicar',
  'Origen',
  'Motivo',
  'Detalle del motivo',
  'Preparación',
  'Versión'
]

const etiquetaMotivo = (codigo) =>
  MOTIVOS.find((m) => m.codigo === codigo)?.etiqueta ?? (codigo || '—')

const textoValor = (valor) => {
  if (valor === null || valor === undefined || valor === '') return '—'
  return valor
}

export const hojaTrazabilidadSinac = (filas = [], medidasPorId = new Map(), { banda = '' } = {}) => {
  const medir = (id, campo) => {
    const fuente = medidasPorId instanceof Map ? medidasPorId.get(String(id)) : medidasPorId?.[String(id)]
    return fuente?.[campo]
  }

  const aoa = [['TRAZABILIDAD SINAC — detalle de los datos comunicados']]
  if (banda) aoa.push([banda])
  aoa.push([])
  aoa.push(CABECERAS)

  for (const fila of filas ?? []) {
    const sinac = fila?.sinac
    if (!sinac) continue

    const base = [
      fila.id,
      fila.fecha ?? '',
      fila.punto_muestreo_fk ?? '',
      null,
      null,
      null,
      null,
      etiquetaMotivo(sinac.motivo_codigo),
      sinac.motivo_detalle || '—',
      sinac.preparacion_id || '—',
      sinac.version ?? 1
    ]

    const campos = [...(sinac.ajustados ?? []), ...(sinac.omitidos ?? [])]
    if (campos.length === 0) {
      // Preparación que no cambia nada: se deja constancia de que existe
      aoa.push([...base.slice(0, 3), '—', '—', '—', 'Preparado, sin cambios', ...base.slice(7)])
      continue
    }

    for (const campo of campos) {
      const omitido = (sinac.omitidos ?? []).includes(campo)
      aoa.push([
        ...base.slice(0, 3),
        ETIQUETAS[campo] ?? campo,
        textoValor(medir(fila.id, campo)),
        omitido ? 'No comunicado' : textoValor(fila[campo]),
        omitido ? ORIGENES.omitido : ORIGENES.ajustado,
        ...base.slice(7)
      ])
    }
  }

  return aoa
}
