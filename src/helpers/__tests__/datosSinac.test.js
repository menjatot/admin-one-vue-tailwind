import { describe, expect, it } from 'vitest'
import {
  parseValor,
  estaVacio,
  paramsDe,
  mismoValor,
  estadoCampo,
  aplicarDatosSinac,
  diffDatosSinac,
  validarPreparacion,
  estadoEnvio,
  resumenEnvio
} from '@/helpers/datosSinac'

// Analítica de referencia: la 21124 real (tipo 29, cloro 0,96).
const analitica = () => ({
  id: 21124,
  type: 29,
  cloro: 0.96,
  cloro_combinado: null,
  ph: 7.4,
  turbidez: 0.43,
  color: 1,
  olor: 1,
  sabor: 1,
  cloro_total: null,
  observaciones: 'original'
})

const preparacion = (extra = {}) => ({
  id: '11111111-1111-1111-1111-111111111111',
  analitica_fk: 21124,
  version: 1,
  estado: 'borrador',
  motivo_codigo: 'error_medicion',
  motivo_detalle: null,
  campos_omitidos: [],
  obsoleto_desde: null,
  ...extra
})

describe('parseValor / estaVacio', () => {
  it('conserva el 0 como valor y acepta coma decimal', () => {
    expect(parseValor(0)).toBe(0)
    expect(parseValor('0')).toBe(0)
    expect(parseValor('0,00')).toBe(0)
    expect(parseValor('0,35')).toBe(0.35)
    expect(estaVacio(0)).toBe(false)
  })

  it('devuelve null para vacío y para basura', () => {
    expect(parseValor('')).toBeNull()
    expect(parseValor(null)).toBeNull()
    expect(parseValor(undefined)).toBeNull()
    expect(parseValor('abc')).toBeNull()
    expect(estaVacio('')).toBe(true)
  })
})

describe('paramsDe', () => {
  it('incluye los siete en tipo 29 y solo cuatro en el resto', () => {
    expect(paramsDe({ type: 29 })).toHaveLength(7)
    expect(paramsDe({ type: 28 })).toEqual(['cloro', 'cloro_combinado', 'ph', 'turbidez'])
  })
})

describe('mismoValor', () => {
  it('no considera cambio un cero a la derecha ni el tipo', () => {
    expect(mismoValor(0.32, '0.32')).toBe(true)
    expect(mismoValor('0.320', 0.32)).toBe(true)
    expect(mismoValor(1, 'Correcto')).toBe(false)
    expect(mismoValor(null, null)).toBe(true)
    expect(mismoValor(null, 0)).toBe(false)
  })
})

describe('aplicarDatosSinac', () => {
  it('sin preparación no añade valores y deja sinac en null', () => {
    const [fila] = aplicarDatosSinac([analitica()], {})
    expect(fila.cloro).toBe(0.96)
    expect(fila.sinac).toBeNull()
  })

  it('sustituye solo lo preparado y no muta la fila original', () => {
    const original = analitica()
    const [fila] = aplicarDatosSinac([original], {
      21124: preparacion({ cloro: '0,35' })
    })

    expect(fila.cloro).toBe(0.35)
    expect(fila.turbidez).toBe(0.43) // heredado
    expect(fila.sinac.adaptada).toBe(true)
    expect(fila.sinac.ajustados).toEqual(['cloro'])
    expect(fila.sinac.valores.cloro).toBe(0.35)

    // el original sigue intacto
    expect(original.cloro).toBe(0.96)
    expect(original.sinac).toBeUndefined()
  })

  it('el 0 preparado se comunica como 0, no como heredado', () => {
    const [fila] = aplicarDatosSinac([analitica()], { 21124: preparacion({ cloro: 0 }) })
    expect(fila.cloro).toBe(0)
    expect(fila.sinac.ajustados).toContain('cloro')
    expect(fila.sinac.valores.cloro).toBe(0)
  })

  it('omitir deja el valor a null y lo registra', () => {
    const [fila] = aplicarDatosSinac([analitica()], {
      21124: preparacion({ campos_omitidos: ['turbidez'] })
    })
    expect(fila.turbidez).toBeNull()
    expect(fila.sinac.omitidos).toEqual(['turbidez'])
    expect(fila.sinac.adaptada).toBe(false)
  })

  it('omitir gana a sustituir si llegasen los dos', () => {
    const [fila] = aplicarDatosSinac([analitica()], {
      21124: preparacion({ cloro: 0.2, campos_omitidos: ['cloro'] })
    })
    expect(fila.cloro).toBeNull()
    expect(fila.sinac.omitidos).toEqual(['cloro'])
  })

  it('una preparación anulada no se aplica', () => {
    const [fila] = aplicarDatosSinac([analitica()], {
      21124: preparacion({ estado: 'anulado', cloro: 0.2 })
    })
    expect(fila.cloro).toBe(0.96)
    expect(fila.sinac).toBeNull()
  })

  it('en tipo 28 no se tocan color/olor/sabor aunque vengan en la preparación', () => {
    const a = { ...analitica(), type: 28 }
    const [fila] = aplicarDatosSinac([a], { 21124: preparacion({ sabor: 3, cloro: 0.5 }) })
    expect(fila.sabor).toBe(1)
    expect(fila.cloro).toBe(0.5)
  })

  it('la nota interna no viaja en los datos de exportación', () => {
    const [fila] = aplicarDatosSinac(
      [analitica()],
      {
        [String(analitica().id)]: preparacion({
          estado: 'listo',
          cloro: '0.75',
          observaciones_sinac: 'Texto para revisión interna'
        })
      }
    )
    const serializado = JSON.stringify(fila.sinac)
    expect(serializado).not.toContain('observaciones')
    expect(serializado).not.toContain('revisión interna')
  })

  it('es determinista y no comparte referencias entre llamadas', () => {
    const preps = { 21124: preparacion({ cloro: 0.35 }) }
    const a = aplicarDatosSinac([analitica()], preps)
    const b = aplicarDatosSinac([analitica()], preps)
    expect(a).toEqual(b)
    expect(a[0]).not.toBe(b[0])
  })
})

describe('estadoCampo', () => {
  it('marca origen y delta con signo', () => {
    const e = estadoCampo(preparacion({ cloro: 0.35 }), analitica(), 'cloro')
    expect(e.origen).toBe('ajustado')
    expect(e.delta).toBeCloseTo(-0.61, 10)

    const h = estadoCampo(preparacion({ cloro: 0.96 }), analitica(), 'cloro')
    expect(h.origen).toBe('heredado')
    expect(h.delta).toBeNull()
  })
})

describe('diffDatosSinac', () => {
  it('cuenta solo cambios reales', () => {
    const d = diffDatosSinac(preparacion({ cloro: 0.35, turbidez: '0,430' }), analitica())
    expect(d.total).toBe(1)
    expect(Object.keys(d.porCampo)).toEqual(['cloro'])
    expect(d.porCampo.cloro).toEqual({ etiqueta: 'Cloro libre', medido: 0.96, enviado: 0.35, delta: -0.61 })
  })

  it('cuenta las omisiones y deja porCampo sin ellas', () => {
    const d = diffDatosSinac(preparacion({ campos_omitidos: ['olor'] }), analitica())
    expect(d.total).toBe(1)
    expect(d.omitidos).toEqual(['olor'])
    expect(d.porCampo).toEqual({})
  })
})

describe('validarPreparacion', () => {
  it('exige motivo', () => {
    const r = validarPreparacion({ cloro: 0.35 }, analitica())
    expect(r.ok).toBe(false)
    expect(r.errores.map((e) => e.campo)).toContain('motivo_codigo')
  })

  it('exige detalle en valor_estimado y lo mide en caracteres', () => {
    const corto = validarPreparacion({ cloro: 0.35, motivo_codigo: 'valor_estimado', motivo_detalle: 'corto' }, analitica())
    expect(corto.ok).toBe(false)
    expect(corto.errores.map((e) => e.campo)).toContain('motivo_detalle')

    const largo = validarPreparacion(
      { cloro: 0.35, motivo_codigo: 'valor_estimado', motivo_detalle: 'Equipo sin calibrar tras la avería' },
      analitica()
    )
    expect(largo.ok).toBe(true)
  })

  it('exige detalle cuando hay más de un parámetro tocado, aunque el motivo no lo pida', () => {
    const r = validarPreparacion(
      { cloro: 0.35, turbidez: 0.3, motivo_codigo: 'redondeo' },
      analitica()
    )
    expect(r.ok).toBe(false)
    expect(r.errores[0].campo).toBe('motivo_detalle')
  })

  it('no acepta valor y omisión a la vez', () => {
    const r = validarPreparacion(
      { cloro: 0.35, campos_omitidos: ['cloro'], motivo_codigo: 'redondeo' },
      analitica()
    )
    expect(r.ok).toBe(false)
    expect(r.errores[0].mensaje).toMatch(/no puede llevar valor/)
  })

  it('valida rangos físicos y números', () => {
    const ph = validarPreparacion({ ph: 15, motivo_codigo: 'redondeo' }, analitica())
    expect(ph.errores.map((e) => e.mensaje)).toEqual(['pH no puede pasar de 14.'])

    const negativo = validarPreparacion({ turbidez: -1, motivo_codigo: 'redondeo' }, analitica())
    expect(negativo.ok).toBe(false)

    const texto = validarPreparacion({ cloro: 'mucho', motivo_codigo: 'redondeo' }, analitica())
    expect(texto.errores[0].mensaje).toBe('Cloro libre tiene que ser un número.')
  })

  it('rechaza color/olor/sabor fuera de tipo 29', () => {
    const r = validarPreparacion({ sabor: 3, motivo_codigo: 'redondeo' }, { ...analitica(), type: 28 })
    expect(r.ok).toBe(false)
    expect(r.errores[0].campo).toBe('sabor')
  })

  it('exige que haya algo que comunicar', () => {
    const r = validarPreparacion({ motivo_codigo: 'redondeo' }, analitica())
    expect(r.ok).toBe(false)
    expect(r.errores[0].campo).toBe('general')
  })

  it('no acepta una observación interna como único contenido', () => {
    // La observación no se envía en el XML, así que sola no cambia nada del boletín.
    const r = validarPreparacion(
      { motivo_codigo: 'redondeo', observaciones_sinac: 'Se comunica el valor del equipo de reserva.' },
      analitica()
    )
    expect(r.ok).toBe(false)
    expect(r.errores[0].campo).toBe('general')
  })
})

describe('estadoEnvio', () => {
  it('incluye solo lo listo y sin deriva', () => {
    expect(estadoEnvio(preparacion({ estado: 'listo' }))).toBe('incluir')
    expect(estadoEnvio(preparacion({ estado: 'aprobado' }))).toBe('incluir')
    expect(estadoEnvio(preparacion({ estado: 'listo', obsoleto_desde: '2026-12-03T10:00:00Z' }))).toBe('bloquear')
    expect(estadoEnvio(preparacion({ estado: 'borrador' }))).toBe('excluir')
    expect(estadoEnvio(preparacion({ estado: 'anulado' }))).toBe('excluir')
    expect(estadoEnvio(null)).toBe('excluir')
  })
})

describe('resumenEnvio', () => {
  it('cuenta por estado y cuántas llevan cambios', () => {
    const lista = [analitica(), { ...analitica(), id: 2 }, { ...analitica(), id: 3 }]
    const preps = {
      21124: preparacion({ estado: 'listo', cloro: 0.35 }),
      2: preparacion({ estado: 'listo', obsoleto_desde: '2026-12-03T10:00:00Z' }),
      3: preparacion({ estado: 'borrador', turbidez: 0.3 })
    }
    expect(resumenEnvio(lista, preps)).toEqual({
      total: 3,
      incluir: 1,
      bloquear: 1,
      excluir: 1,
      adaptadas: 2
    })
  })
})
