import { describe, it, expect } from 'vitest'
import {
  prepararEnvioSinac,
  registroDeEnvio,
  hashSha256,
  textoResumenEnvio,
  nombresOmitidos
} from '@/helpers/envioSinac'

const ANALITICA = {
  id: 21124,
  type: 29,
  fecha: '2026-12-12',
  punto_muestreo_fk: 4920,
  cloro: 0.96,
  cloro_combinado: 0.1,
  ph: 7.4,
  turbidez: 0.43,
  color: 3,
  olor: 1,
  sabor: 1
}

const OTRA = { ...ANALITICA, id: 30001, cloro: 0.5, punto_muestreo_fk: 5000 }

const PREPARACION = {
  id: 'p-1',
  analitica_fk: 21124,
  version: 2,
  estado: 'listo',
  vigente: true,
  cloro: 0.45,
  ph: 7.45,
  campos_omitidos: ['turbidez'],
  motivo_codigo: 'redondeo',
  motivo_detalle: null
}

describe('prepararEnvioSinac', () => {
  it('sin preparaciones envía los valores medidos y no marca nada', () => {
    const { filas, bloqueadas, resumen, hayPreparadas } = prepararEnvioSinac(
      [ANALITICA, OTRA],
      {}
    )

    expect(bloqueadas).toHaveLength(0)
    expect(hayPreparadas).toBe(false)
    expect(resumen).toMatchObject({ total: 2, preparadas: 0, adaptadas: 0, medidas: 2, omitidos: 0 })
    expect(filas[0].cloro).toBe(0.96)
    expect(filas[0].sinac).toBeNull()
  })

  it('con una preparación lista sustituye solo los valores ajustados y omite los marcados', () => {
    const { filas, resumen, hayPreparadas } = prepararEnvioSinac([ANALITICA], {
      '21124': PREPARACION
    })

    expect(hayPreparadas).toBe(true)
    expect(filas[0].cloro).toBe(0.45)
    expect(filas[0].ph).toBe(7.45)
    expect(filas[0].turbidez).toBeNull()
    expect(filas[0].color).toBe(3)
    expect(filas[0].sinac).toMatchObject({
      preparacion_id: 'p-1',
      version: 2,
      adaptada: true,
      motivo_codigo: 'redondeo',
      ajustados: expect.arrayContaining(['cloro', 'ph']),
      omitidos: ['turbidez']
    })
    expect(resumen).toMatchObject({ total: 1, preparadas: 1, adaptadas: 1, medidas: 0, omitidos: 1 })
  })

  it('no muta la analítica original', () => {
    prepararEnvioSinac([ANALITICA], { '21124': PREPARACION })

    expect(ANALITICA.cloro).toBe(0.96)
    expect(ANALITICA.ph).toBe(7.4)
    expect(ANALITICA.turbidez).toBe(0.43)
  })

  it('una preparación en borrador no se usa: van los valores medidos', () => {
    const { filas, resumen, hayPreparadas } = prepararEnvioSinac([ANALITICA], {
      '21124': { ...PREPARACION, estado: 'borrador' }
    })

    expect(hayPreparadas).toBe(false)
    expect(filas[0].cloro).toBe(0.96)
    expect(filas[0].sinac).toBeNull()
    expect(resumen.medidas).toBe(1)
  })

  it('una preparación anulada tampoco se usa', () => {
    const { filas } = prepararEnvioSinac([ANALITICA], {
      '21124': { ...PREPARACION, estado: 'anulado' }
    })

    expect(filas[0].cloro).toBe(0.96)
    expect(filas[0].sinac).toBeNull()
  })

  it('una preparación desfasada bloquea la analítica y la saca del envío', () => {
    const { filas, bloqueadas, resumen } = prepararEnvioSinac([ANALITICA, OTRA], {
      '21124': { ...PREPARACION, obsoleto_desde: '2026-12-03T10:00:00Z' }
    })

    expect(bloqueadas.map((a) => a.id)).toEqual([21124])
    expect(filas.map((f) => f.id)).toEqual([30001])
    expect(resumen).toMatchObject({ total: 1, bloqueadas: 1, medidas: 1 })
  })

  it('aplica la preparación aunque el id llegue como texto', () => {
    const { filas } = prepararEnvioSinac([ANALITICA], { '21124': PREPARACION })

    expect(filas[0].cloro).toBe(0.45)
  })
})

describe('registroDeEnvio', () => {
  const DETALLE = [{ id: 21124, cod_muestra_lab: 'LAB202612124920_2026', valores: { cloro: 0.5 } }]

  it('cruza los valores escritos con la marca de preparación', () => {
    const { filas } = prepararEnvioSinac([ANALITICA], { '21124': PREPARACION })
    const registros = registroDeEnvio(filas, DETALLE, { hashXml: 'abc123' })

    expect(registros).toHaveLength(1)
    expect(registros[0]).toMatchObject({
      analitica_fk: 21124,
      preparacion_id: 'p-1',
      cod_muestra_lab: 'LAB202612124920_2026',
      adaptada: true,
      hash_xml: 'abc123'
    })
    expect(registros[0].valores_enviados.valores).toEqual({ cloro: 0.5 })
    expect(registros[0].valores_enviados.omitidos).toEqual(['turbidez'])
    expect(registros[0].valores_enviados.version).toBe(2)
  })

  it('sin preparación deja la traza con los valores medidos y adaptada en false', () => {
    const { filas } = prepararEnvioSinac([ANALITICA], {})
    const [registro] = registroDeEnvio(filas, DETALLE, { hashXml: 'abc123' })

    expect(registro).toMatchObject({ preparacion_id: null, adaptada: false })
    expect(registro.valores_enviados.ajustados).toEqual([])
    expect(registro.valores_enviados.motivo_codigo).toBeNull()
  })

  it('ignora analíticas que no llegaron a escribirse en el XML', () => {
    const { filas } = prepararEnvioSinac([ANALITICA], {})
    expect(registroDeEnvio(filas, [], { hashXml: 'x' })).toHaveLength(0)
  })
})

describe('hashSha256', () => {
  it('devuelve 64 caracteres hexadecimales y es estable', async () => {
    const a = await hashSha256('<xml/>')
    const b = await hashSha256('<xml/>')

    expect(a).toMatch(/^[0-9a-f]{64}$/)
    expect(a).toBe(b)
    expect(a).not.toBe(await hashSha256('<xml>cambiado</xml>'))
  })
})

describe('textoResumenEnvio', () => {
  it('explica en llano cuántas analíticas llevan valores adaptados', () => {
    const texto = textoResumenEnvio({ total: 3, preparadas: 1, adaptadas: 1, medidas: 2, omitidos: 1 })

    expect(texto).toContain('3 analítica(s)')
    expect(texto).toContain('valores adaptados')
    expect(texto).toContain('no se comunicarán')
  })

  it('sin nada que enviar lo dice', () => {
    expect(textoResumenEnvio({})).toBe('No hay analíticas que enviar.')
  })
})

describe('nombresOmitidos', () => {
  it('traduce los campos omitidos a etiquetas legibles', () => {
    expect(nombresOmitidos(['turbidez', 'inventado'])).toEqual(['Turbidez'])
  })
})
