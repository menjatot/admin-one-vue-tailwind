import { describe, it, expect } from 'vitest'
import useExtractdata from '@/composables/useUploadFormData'

const { exportXMLData, exportXMLDataDetallado } = useExtractdata()

describe('exportXMLData', () => {
  it('genera XML con cabecera correcta', () => {
    const xml = exportXMLData([])
    expect(xml).toContain('<?xml version="1.0"')
    expect(xml).toContain('<BOLETINES_GENERAL')
    expect(xml).toContain('</BOLETINES_GENERAL>')
  })

  it('incluye cloro (COD_PARAMETRO 045) cuando tiene valor', () => {
    const analiticas = [
      {
        id: 1,
        fecha: '2025-01-15',
        type: 29,
        punto_muestreo_fk: 42,
        cloro: 0.8,
        ph: null,
        turbidez: null,
        color: null,
        olor: null,
        sabor: null
      }
    ]
    const xml = exportXMLData(analiticas)
    expect(xml).toContain('<COD_PARAMETRO>045</COD_PARAMETRO>')
    expect(xml).toContain('<VALOR_CUANTIF>0.8</VALOR_CUANTIF>')
  })

  it('incluye pH (COD_PARAMETRO 051) cuando tiene valor', () => {
    const analiticas = [
      {
        id: 1,
        fecha: '2025-01-15',
        type: 29,
        punto_muestreo_fk: 42,
        cloro: null,
        ph: 7.2,
        turbidez: null,
        color: null,
        olor: null,
        sabor: null
      }
    ]
    const xml = exportXMLData(analiticas)
    expect(xml).toContain('<COD_PARAMETRO>051</COD_PARAMETRO>')
    expect(xml).toContain('<VALOR_CUANTIF>7.2</VALOR_CUANTIF>')
  })

  it('incluye turbidez (COD_PARAMETRO 054) cuando tiene valor', () => {
    const analiticas = [
      {
        id: 1,
        fecha: '2025-01-15',
        type: 29,
        punto_muestreo_fk: 42,
        cloro: null,
        ph: null,
        turbidez: 0.5,
        color: null,
        olor: null,
        sabor: null
      }
    ]
    const xml = exportXMLData(analiticas)
    expect(xml).toContain('<COD_PARAMETRO>054</COD_PARAMETRO>')
    expect(xml).toContain('<VALOR_CUANTIF>0.5</VALOR_CUANTIF>')
  })

  it('incluye cloro_combinado (COD_PARAMETRO 044) cuando tiene valor', () => {
    const analiticas = [
      {
        id: 1,
        fecha: '2025-01-15',
        type: 29,
        punto_muestreo_fk: 42,
        cloro: null,
        ph: null,
        turbidez: null,
        color: null,
        olor: null,
        sabor: null,
        cloro_combinado: 0.3
      }
    ]
    const xml = exportXMLData(analiticas)
    expect(xml).toContain('<COD_PARAMETRO>044</COD_PARAMETRO>')
    expect(xml).toContain('<VALOR_CUANTIF>0.3</VALOR_CUANTIF>')
  })

  it('NO incluye cloro_total en el XML', () => {
    const analiticas = [
      {
        id: 1,
        fecha: '2025-01-15',
        type: 29,
        punto_muestreo_fk: 42,
        cloro: null,
        ph: null,
        turbidez: null,
        color: null,
        olor: null,
        sabor: null,
        cloro_total: 1.5
      }
    ]
    const xml = exportXMLData(analiticas)
    expect(xml).not.toContain('cloro_total')
    expect(xml).not.toContain('<COD_PARAMETRO>046</COD_PARAMETRO>')
  })

  it('incluye organolépticos solo en tipo 29', () => {
    const analiticas = [
      {
        id: 1,
        fecha: '2025-01-15',
        type: 29,
        punto_muestreo_fk: 42,
        cloro: null,
        ph: null,
        turbidez: null,
        color: 1,
        olor: 1,
        sabor: 1
      }
    ]
    const xml = exportXMLData(analiticas)
    expect(xml).toContain('<COD_PARAMETRO>056</COD_PARAMETRO>')
    expect(xml).toContain('<COD_PARAMETRO>057</COD_PARAMETRO>')
    expect(xml).toContain('<COD_PARAMETRO>058</COD_PARAMETRO>')
  })

  it('NO incluye organolépticos en tipo 28', () => {
    const analiticas = [
      {
        id: 1,
        fecha: '2025-01-15',
        type: 28,
        punto_muestreo_fk: 42,
        cloro: null,
        ph: null,
        turbidez: null,
        color: 1,
        olor: 1,
        sabor: 1
      }
    ]
    const xml = exportXMLData(analiticas)
    expect(xml).not.toContain('<COD_PARAMETRO>056</COD_PARAMETRO>')
    expect(xml).not.toContain('<COD_PARAMETRO>057</COD_PARAMETRO>')
    expect(xml).not.toContain('<COD_PARAMETRO>058</COD_PARAMETRO>')
  })

  it('no incluye determinación si el valor es null', () => {
    const analiticas = [
      {
        id: 1,
        fecha: '2025-01-15',
        type: 29,
        punto_muestreo_fk: 42,
        cloro: null,
        ph: null,
        turbidez: null,
        color: null,
        olor: null,
        sabor: null,
        cloro_combinado: null,
        cloro_total: null
      }
    ]
    const xml = exportXMLData(analiticas)
    expect(xml).toContain('<DETERMINACIONES>')
    expect(xml).toContain('</DETERMINACIONES>')
    expect(xml).not.toContain('<COD_PARAMETRO>')
  })

  it('incluye tipo de análisis y punto de muestreo', () => {
    const analiticas = [
      {
        id: 1,
        fecha: '2025-01-15',
        type: 99,
        punto_muestreo_fk: 7,
        cloro: null,
        ph: null,
        turbidez: null,
        color: null,
        olor: null,
        sabor: null
      }
    ]
    const xml = exportXMLData(analiticas)
    expect(xml).toContain('<ID_TIPO_ANALISIS>99</ID_TIPO_ANALISIS>')
    expect(xml).toContain('<ID_PM>7</ID_PM>')
  })
})

describe('exportXMLDataDetallado', () => {
  const base = {
    id: 21124,
    fecha: '2026-12-12',
    type: 29,
    punto_muestreo_fk: 4920,
    cloro: 0.96,
    cloro_combinado: 0.1,
    ph: 7.4,
    turbidez: 0.43,
    color: 3,
    olor: 1,
    sabor: 1
  }

  it('devuelve el mismo XML que exportXMLData más el detalle', () => {
    const { xml, detalle } = exportXMLDataDetallado([base])
    // El COD_MUESTRA_LAB lleva un sufijo aleatorio: se compara el resto
    const sinCod = (texto) => texto.replace(/LAB\d{8}\d+_\d+/g, 'COD')

    expect(sinCod(xml)).toBe(sinCod(exportXMLData([base])))
    expect(detalle).toHaveLength(1)
    expect(detalle[0].id).toBe(21124)
  })

  it('congela el COD_MUESTRA_LAB que va en el XML', () => {
    const { xml, detalle } = exportXMLDataDetallado([base])

    expect(detalle[0].cod_muestra_lab).toMatch(/^LAB\d{8}4920_12/)
    expect(xml).toContain(`<COD_MUESTRA_LAB>${detalle[0].cod_muestra_lab}</COD_MUESTRA_LAB>`)
  })

  it('recoge los valores tal como se escriben en el boletín', () => {
    const { detalle } = exportXMLDataDetallado([base])

    expect(detalle[0].valores).toMatchObject({
      cloro: 1, // 0.96 -> formatDatos -> "1.0"
      ph: 7.4,
      turbidez: 0.4,
      cloro_combinado: 0.1,
      color: 3,
      olor: 1,
      sabor: 1
    })
  })

  it('no guarda en el detalle parámetros que no se han emitido', () => {
    const { detalle } = exportXMLDataDetallado([{ ...base, turbidez: null, type: 28 }])

    expect(detalle[0].valores).not.toHaveProperty('turbidez')
    expect(detalle[0].valores).not.toHaveProperty('olor')
    expect(detalle[0].valores).toHaveProperty('cloro')
  })

  it('genera un detalle por analítica', () => {
    const { xml, detalle } = exportXMLDataDetallado([
      base,
      { ...base, id: 30001, punto_muestreo_fk: 5000 }
    ])

    expect(detalle.map((d) => d.id)).toEqual([21124, 30001])
    expect(xml.match(/<BOLETIN_GENERAL>/g)).toHaveLength(2)
  })
})
