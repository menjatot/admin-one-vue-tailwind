import { describe, it, expect } from 'vitest'
import { hojaTrazabilidadSinac } from '@/helpers/trazabilidadSinac'

const MEDIDA = { id: 10, fecha: '2026-12-12', punto_muestreo_fk: 4920, cloro: 0.12, ph: 7.4, turbidez: 0.4 }

const fusionada = (sinac) => ({ ...MEDIDA, cloro: 0.45, ph: 7.45, sinac })

describe('hojaTrazabilidadSinac', () => {
  it('deja una fila por parámetro ajustado con medido y comunicado', () => {
    const aoa = hojaTrazabilidadSinac(
      [fusionada({ preparacion_id: 'p-1', version: 2, adaptada: true, ajustados: ['cloro'], omitidos: [], motivo_codigo: 'redondeo' })],
      new Map([['10', MEDIDA]])
    )

    const fila = aoa.find((f) => f[3] === 'Cloro libre')
    expect(fila[4]).toBe(0.12)
    expect(fila[5]).toBe(0.45)
    expect(fila[9]).toBe('p-1')
    expect(fila[10]).toBe(2)
  })

  it('marca el parámetro omitido como no comunicado', () => {
    const aoa = hojaTrazabilidadSinac(
      [fusionada({ preparacion_id: 'p-1', version: 1, adaptada: true, ajustados: [], omitidos: ['turbidez'], motivo_codigo: 'otro', motivo_detalle: 'Dato perdido' })],
      new Map([['10', MEDIDA]])
    )

    const fila = aoa.find((f) => f[3] === 'Turbidez')
    expect(fila[4]).toBe(0.4)
    expect(fila[5]).toBe('No comunicado')
    expect(fila[8]).toBe('Dato perdido')
  })

  it('refleja una preparación que no cambia nada', () => {
    const aoa = hojaTrazabilidadSinac(
      [fusionada({ preparacion_id: 'p-2', version: 1, adaptada: false, ajustados: [], omitidos: [], motivo_codigo: 'revision' })],
      new Map([['10', MEDIDA]])
    )

    const fila = aoa.find((f) => f[6] === 'Preparado, sin cambios')
    expect(fila).toBeTruthy()
    expect(aoa.filter((f) => f[0] === 10)).toHaveLength(1)
  })

  it('no inventa filas para analíticas medidas', () => {
    const aoa = hojaTrazabilidadSinac([MEDIDA], new Map([['10', MEDIDA]]))
    expect(aoa.filter((f) => f[0] === 10)).toHaveLength(0)
  })

  it('pone la banda cuando se le pasa', () => {
    const aoa = hojaTrazabilidadSinac([], new Map(), { banda: 'DOCUMENTO CON DATOS ADAPTADOS PARA SINAC' })
    expect(aoa[1][0]).toContain('DOCUMENTO CON DATOS ADAPTADOS')
  })
})
