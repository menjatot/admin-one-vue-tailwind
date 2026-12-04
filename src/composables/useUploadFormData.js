import { formatDatos, codMuestraLab } from "../helpers/index";
import { formatDate } from "@/helpers"

/**
 * Catálogo de determinaciones del boletín. El orden importa: es el que sale en
 * el XML. `soloTipo29` replica la regla de las organolépticas.
 */
const DETERMINACIONES = [
  { campo: "cloro", codParametro: "045", idMetAnalisis: "50680" },
  { campo: "ph", codParametro: "051", idMetAnalisis: "50678" },
  { campo: "turbidez", codParametro: "054", idMetAnalisis: "50679" },
  { campo: "cloro_combinado", codParametro: "044", idMetAnalisis: "50680" },
  { campo: "olor", codParametro: "057", idMetAnalisis: "50960", cualitativo: true, soloTipo29: true },
  { campo: "color", codParametro: "056", idMetAnalisis: "50962", cualitativo: true, soloTipo29: true },
  { campo: "sabor", codParametro: "058", idMetAnalisis: "50961", cualitativo: true, soloTipo29: true }
]

const COD_ANALISTA = "ANAL001"
const ID_LABORATORIO = '4053'

const sinValor = (valor) => valor === null || valor === undefined || valor === ''

export default function useExtractdata() {
  /**
   * Genera el XML y, a la vez, el detalle de lo que se ha escrito en cada
   * boletín. El COD_MUESTRA_LAB es aleatorio, así que el único momento en que
   * se puede congelar para la trazabilidad es este.
   *
   * @returns {{xml:string, detalle:Array<{id:*, cod_muestra_lab:string, valores:object}>}}
   */
  const construirXml = (analiticas = []) => {
    const detalle = []

    const xmlBoletines = (analiticas ?? []).map(analitica => {
      const determinaciones = []
      const valores = {}
      const fechaFormateada = formatDate(analitica.fecha)
      const codMuestra = codMuestraLab(
        analitica.punto_muestreo_fk,
        analitica.fecha.slice(8, 10)
      )

      for (const det of DETERMINACIONES) {
        const valor = analitica[det.campo]
        if (sinValor(valor)) continue
        if (det.soloTipo29 && analitica.type !== 29) continue
        // Paridad con el generador histórico: las organolépticas con 0 no se
        // emiten (el 0 se usa como "sin dato"). No se cambia sin el visto
        // bueno de calidad: cambia el contenido del boletín.
        if (det.cualitativo && !valor) continue

        if (det.cualitativo) {
          const texto = String(valor)
          determinaciones.push(`
            <DETERMINACION_BOLETIN>
              <COD_PARAMETRO>${det.codParametro}</COD_PARAMETRO>
              <ID_MET_ANALISIS>${det.idMetAnalisis}</ID_MET_ANALISIS>
              <VALOR_CUALIF>${texto}</VALOR_CUALIF>
              <COD_ANALISTA>${COD_ANALISTA}</COD_ANALISTA>
            </DETERMINACION_BOLETIN>
          `)
          const numero = Number(texto)
          valores[det.campo] = Number.isFinite(numero) ? numero : texto
        } else {
          const texto = formatDatos(valor)
          determinaciones.push(`
            <DETERMINACION_BOLETIN>
              <COD_PARAMETRO>${det.codParametro}</COD_PARAMETRO>
              <ID_MET_ANALISIS>${det.idMetAnalisis}</ID_MET_ANALISIS>
              <VALOR_CUANTIF>${texto}</VALOR_CUANTIF>
              <COD_ANALISTA>${COD_ANALISTA}</COD_ANALISTA>
            </DETERMINACION_BOLETIN>
          `)
          const numero = Number(texto)
          valores[det.campo] = Number.isFinite(numero) ? numero : texto
        }
      }

      detalle.push({ id: analitica.id, cod_muestra_lab: codMuestra, valores })

      return `<!-- BOLETIN_GENERAL para el ${analitica.fecha} -->
          <BOLETIN_GENERAL>
            <ID_TIPO_ANALISIS>${analitica.type}</ID_TIPO_ANALISIS>
            <ID_PM>${analitica.punto_muestreo_fk}</ID_PM>
            <FECHA_TOMA>${fechaFormateada}</FECHA_TOMA>          
            <BOLETINES>
              <BOLETIN>
                <FECHA_LLEGADA_LAB>${fechaFormateada}</FECHA_LLEGADA_LAB>
                <ID_LABORATORIO>${ID_LABORATORIO}</ID_LABORATORIO>
                <COD_MUESTRA_LAB>${codMuestra}</COD_MUESTRA_LAB>
                <FECHA_INFORME>${fechaFormateada}</FECHA_INFORME>
                <DETERMINACIONES>
                  ${determinaciones.join('\n')}
                </DETERMINACIONES>
              </BOLETIN>
            </BOLETINES>
          </BOLETIN_GENERAL>
        `
    }).join('\n')

    return {
      xml: `<?xml version="1.0" encoding="UTF-8"?>\n<BOLETINES_GENERAL xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="Boletines.xsd">\n${xmlBoletines}\n</BOLETINES_GENERAL>`,
      detalle
    }
  }

  /** XML como texto (contrato histórico: `exportXMLData(analiticas)` → string). */
  const exportXMLData = (analiticas) => construirXml(analiticas).xml

  /** XML + detalle de lo enviado por boletín (para `xml_sinac_analiticas`). */
  const exportXMLDataDetallado = (analiticas) => construirXml(analiticas)

  return {
    exportXMLData,
    exportXMLDataDetallado
  };
}
