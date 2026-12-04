import { describe, it, expect, beforeEach, vi } from 'vitest'

const cola = []
const llamadas = []

const constructor = (resultado) => {
  const b = {
    select: () => b,
    insert: (valores) => {
      b.insertado = valores
      llamadas.push({ tipo: 'insert', valores })
      return b
    },
    update: (valores) => {
      b.actualizado = valores
      llamadas.push({ tipo: 'update', valores })
      return b
    },
    eq: (columna, valor) => {
      b.filtros = { ...(b.filtros ?? {}), [columna]: valor }
      return b
    },
    in: (columna, valores) => {
      b.enLista = { columna, valores }
      return b
    },
    order: (columna, opciones) => {
      b.orden = { columna, opciones }
      return b
    },
    maybeSingle: async () => resultado,
    single: async () => resultado,
    then: (resolve, reject) => Promise.resolve(resultado).then(resolve, reject)
  }
  return b
}

const encolar = (...resultados) => {
  cola.push(...resultados.map((r) => constructor(r)))
}

const rpc = vi.hoisted(() => vi.fn())

vi.mock('@/services/supabase', () => ({
  supabase: {
    from: vi.fn(() => cola.shift() ?? constructor({ data: null, error: null })),
    rpc: (...args) => rpc(...args)
  },
  assertAuthenticated: vi.fn()
}))

vi.mock('@/services/auditLog', () => ({ logAudit: vi.fn() }))

vi.mock('@/stores/login', () => ({
  useLoginStore: () => ({ userEmail: 'almines@aqlara.com', userName: 'Alejandro Minguez' })
}))

const {
  getPreparacionVigente,
  getPreparacionesPorAnalitica,
  getEstadoDeriva,
  getHuellaActual,
  guardarPreparacion,
  reconfirmarPreparacion,
  marcarListo,
  volverABorrador,
  anularPreparacion,
  mensajeDeError
} = await import('@/services/datosSinac')

const { supabase, assertAuthenticated } = await import('@/services/supabase')

const ANALITICA = {
  id: 21124,
  type: 29,
  cloro: 0.96,
  cloro_combinado: 0.1,
  ph: 7.4,
  turbidez: 0.43,
  color: 0,
  olor: 1,
  sabor: 1
}

const PREPARACION = {
  id: 'p-1',
  analitica_fk: 21124,
  version: 1,
  vigente: true,
  cloro: 0.35,
  cloro_combinado: null,
  ph: null,
  turbidez: 0.3,
  color: null,
  olor: null,
  sabor: null,
  observaciones_sinac: null,
  campos_omitidos: [],
  motivo_codigo: 'error_medicion',
  motivo_detalle: null,
  notas_por_campo: {},
  estado: 'borrador',
  autor_email: 'almines@aqlara.com',
  autor_nombre: 'Alejandro Minguez',
  obsoleto_desde: null,
  obsoleto_motivo: null,
  reconfirmado_en: null
}

beforeEach(() => {
  cola.length = 0
  llamadas.length = 0
  rpc.mockReset()
  supabase.from.mockClear()
  assertAuthenticated.mockClear()
})

describe('lectura de preparaciones', () => {
  it('no consulta nada sin analítica', async () => {
    expect(await getPreparacionVigente(null)).toBeNull()
    expect(supabase.from).not.toHaveBeenCalled()
  })

  it('devuelve la versión vigente', async () => {
    encolar({ data: PREPARACION, error: null })
    const fila = await getPreparacionVigente(21124)
    expect(fila.version).toBe(1)
    expect(cola[0]?.filtros ?? {}).toBeTruthy()
  })

  it('devuelve null cuando no hay preparación (maybeSingle sin fila)', async () => {
    encolar({ data: null, error: null })
    expect(await getPreparacionVigente(999)).toBeNull()
  })

  it('indexa por analitica_fk en texto y deduplica', async () => {
    encolar({ data: [PREPARACION], error: null })
    const indice = await getPreparacionesPorAnalitica([21124, 21124, null])
    expect(Object.keys(indice)).toEqual(['21124'])
    expect(indice['21124'].version).toBe(1)
    expect(supabase.from).toHaveBeenCalledTimes(1)
  })

  it('trocea la consulta por lotes', async () => {
    encolar({ data: [], error: null }, { data: [], error: null })
    await getPreparacionesPorAnalitica([1, 2, 3], { trozo: 2 })
    expect(supabase.from).toHaveBeenCalledTimes(2)
  })

  it('no consulta un lote vacío', async () => {
    expect(await getPreparacionesPorAnalitica([])).toEqual({})
    expect(supabase.from).not.toHaveBeenCalled()
  })

  it('indexa el estado de deriva por analitica_id', async () => {
    encolar({ data: [{ analitica_id: 21124, desfasada: true, num_omitidos: 0 }], error: null })
    const indice = await getEstadoDeriva([21124])
    expect(indice['21124'].desfasada).toBe(true)
  })

  it('pide la huella por RPC', async () => {
    rpc.mockResolvedValue({ data: 'abc123', error: null })
    expect(await getHuellaActual(21124)).toBe('abc123')
    expect(rpc).toHaveBeenCalledWith('sinac_huella_analitica', { p_analitica: 21124 })
  })

  it('propaga el error de la BD al leer', async () => {
    encolar({ data: null, error: { code: '42501', message: 'denegado' } })
    await expect(getPreparacionVigente(1)).rejects.toThrow('denegado')
  })
})

describe('guardarPreparacion', () => {
  it('inserta una versión con los valores preparados y los huecos en null', async () => {
    encolar({ data: { ...PREPARACION, id: 'p-2', version: 2 }, error: null })
    await guardarPreparacion({
      analiticaId: 21124,
      analitica: ANALITICA,
      datos: {
        cloro: '0.35',
        turbidez: '0.3',
        motivo_codigo: 'error_medicion',
        motivo_detalle: 'Sonda desviada 0,02 mg/l',
        observaciones_sinac: '  Ajustado tras recalibrar  '
      }
    })

    const insert = llamadas.find((l) => l.tipo === 'insert')
    expect(insert.valores.analitica_fk).toBe(21124)
    expect(insert.valores.cloro).toBe(0.35)
    expect(insert.valores.turbidez).toBe(0.3)
    expect(insert.valores.ph).toBeNull()
    expect(insert.valores.observaciones_sinac).toBe('Ajustado tras recalibrar')
    expect(insert.valores.estado).toBe('borrador')
    expect(insert.valores.autor_email).toBe('almines@aqlara.com')
    expect(insert.valores.notas_por_campo).toEqual({})
    // La BD pone versión, snapshot y huella: el cliente no las manda.
    expect(insert.valores.version).toBeUndefined()
    expect(insert.valores.original_snapshot).toBeUndefined()
    expect(insert.valores.huella_original).toBeUndefined()
  })

  it('conserva el 0 como medición válida', async () => {
    encolar({ data: { ...PREPARACION, id: 'p-3' }, error: null })
    await guardarPreparacion({
      analiticaId: 21124,
      analitica: ANALITICA,
      datos: { cloro: 0, motivo_codigo: 'error_medicion' }
    })
    const insert = llamadas.find((l) => l.tipo === 'insert')
    expect(insert.valores.cloro).toBe(0)
  })

  it('trunca los organolépticos a entero', async () => {
    encolar({ data: { ...PREPARACION, id: 'p-4' }, error: null })
    await guardarPreparacion({
      analiticaId: 21124,
      analitica: ANALITICA,
      datos: { sabor: '3', motivo_codigo: 'error_medicion', motivo_detalle: 'Cata repetida en el laboratorio' }
    })
    const insert = llamadas.find((l) => l.tipo === 'insert')
    expect(insert.valores.sabor).toBe(3)
    expect(Number.isInteger(insert.valores.sabor)).toBe(true)
  })

  it('rechaza sin motivo y devuelve los errores por campo', async () => {
    await expect(
      guardarPreparacion({ analiticaId: 21124, analitica: ANALITICA, datos: { cloro: 0.5 } })
    ).rejects.toMatchObject({ name: 'ValidacionSinacError' })

    expect(llamadas).toHaveLength(0)
  })

  it('rechaza un valor y la omisión del mismo campo a la vez', async () => {
    const error = await guardarPreparacion({
      analiticaId: 21124,
      analitica: ANALITICA,
      datos: {
        cloro: 0.5,
        campos_omitidos: ['cloro'],
        motivo_codigo: 'error_medicion'
      }
    }).catch((e) => e)

    expect(error.name).toBe('ValidacionSinacError')
    expect(error.errores.map((e) => e.mensaje).join(' ')).toMatch(/valor y estar marcado/)
    expect(llamadas).toHaveLength(0)
  })

  it('permite guardar solo con una omisión y su motivo', async () => {
    encolar({ data: { ...PREPARACION, id: 'p-5', campos_omitidos: ['olor'] }, error: null })
    const fila = await guardarPreparacion({
      analiticaId: 21124,
      analitica: ANALITICA,
      datos: { campos_omitidos: ['olor'], motivo_codigo: 'muestra_no_valida' }
    })
    expect(fila.campos_omitidos).toEqual(['olor'])
  })

  it('usa el estado indicado fuera de datos', async () => {
    encolar({ data: { ...PREPARACION, id: 'p-6', estado: 'listo' }, error: null })
    await guardarPreparacion({
      analiticaId: 21124,
      analitica: ANALITICA,
      datos: { cloro: 0.5, motivo_codigo: 'error_medicion' },
      estado: 'listo'
    })
    expect(llamadas.find((l) => l.tipo === 'insert').valores.estado).toBe('listo')
  })

  it('exige usuario identificado', async () => {
    const login = await import('@/stores/login')
    const original = login.useLoginStore
    login.useLoginStore = () => ({ userEmail: '', userName: '' })
    await expect(
      guardarPreparacion({
        analiticaId: 21124,
        analitica: ANALITICA,
        datos: { cloro: 0.5, motivo_codigo: 'error_medicion' }
      })
    ).rejects.toThrow(/identificar al usuario/)
    login.useLoginStore = original
  })

  it('traduce la violación de unicidad a un mensaje de reintento', async () => {
    encolar({ data: null, error: { code: '23505', message: 'duplicate key value' } })
    await expect(
      guardarPreparacion({
        analiticaId: 21124,
        analitica: ANALITICA,
        datos: { cloro: 0.5, motivo_codigo: 'error_medicion' }
      })
    ).rejects.toThrow(/al mismo tiempo/)
  })

  it('exige autenticación antes de escribir', async () => {
    await guardarPreparacion({
      analiticaId: 21124,
      analitica: ANALITICA,
      datos: { cloro: 0.5, motivo_codigo: 'error_medicion' }
    }).catch(() => {})
    expect(assertAuthenticated).toHaveBeenCalledWith('preparar datos para SINAC')
  })
})

describe('reconfirmarPreparacion', () => {
  it('se niega si la preparación no está desfasada', async () => {
    encolar({ data: PREPARACION, error: null })
    await expect(reconfirmarPreparacion('p-1')).rejects.toThrow(/no está desfasada/)
  })

  it('se niega si está anulada', async () => {
    encolar({ data: { ...PREPARACION, estado: 'anulado', obsoleto_desde: '2026-12-04' }, error: null })
    await expect(reconfirmarPreparacion('p-1')).rejects.toThrow(/anulada/)
  })

  it('abre versión nueva con los mismos valores, motivo heredado y reconfirmado_en', async () => {
    encolar(
      { data: { ...PREPARACION, obsoleto_desde: '2026-12-04', obsoleto_motivo: 'medido cambiado: cloro 0,96 → 0,50' }, error: null },
      { data: { ...PREPARACION, id: 'p-2', version: 2 }, error: null }
    )

    await reconfirmarPreparacion('p-1')

    const insert = llamadas.find((l) => l.tipo === 'insert')
    expect(insert.valores.cloro).toBe(0.35)
    expect(insert.valores.turbidez).toBe(0.3)
    expect(insert.valores.motivo_codigo).toBe('error_medicion')
    expect(insert.valores.estado).toBe('borrador')
    expect(typeof insert.valores.reconfirmado_en).toBe('string')
    expect(insert.valores.obsoleto_desde).toBeUndefined()
  })
})

describe('cambios de estado', () => {
  it('marca listo desde borrador', async () => {
    encolar({ data: PREPARACION, error: null }, { data: { ...PREPARACION, estado: 'listo' }, error: null })
    const fila = await marcarListo('p-1')
    expect(fila.estado).toBe('listo')
    expect(llamadas.find((l) => l.tipo === 'update').valores).toEqual({ estado: 'listo' })
  })

  it('no deja volver a borrador si no está listo', async () => {
    encolar({ data: PREPARACION, error: null })
    await expect(volverABorrador('p-1')).rejects.toThrow(/no se puede pasar/)
  })

  it('explica la deriva cuando la BD rechaza marcar listo', async () => {
    encolar(
      { data: { ...PREPARACION, obsoleto_desde: '2026-12-04', obsoleto_motivo: 'medido cambiado: cloro 0,96 → 0,50' }, error: null },
      { data: null, error: { code: '23514', message: 'la preparación está desfasada' } }
    )
    const error = await marcarListo('p-1').catch((e) => e)
    expect(error.codigo).toBe('deriva')
    expect(error.message).toMatch(/reconfírmala/)
    expect(error.message).toMatch(/cloro 0,96 → 0,50/)
  })

  it('anula sin borrar y deja rastro de auditoría', async () => {
    encolar({ data: PREPARACION, error: null }, { data: { ...PREPARACION, estado: 'anulado' }, error: null })
    const fila = await anularPreparacion('p-1', { detalle: 'Valor corregido por el laboratorio' })
    expect(fila.estado).toBe('anulado')
    const { logAudit } = await import('@/services/auditLog')
    expect(logAudit).toHaveBeenCalled()
  })
})

describe('mensajeDeError', () => {
  it('traduce permisos, unicidad y ausencia', () => {
    expect(mensajeDeError({ code: '23505', message: 'dup' })).toMatch(/al mismo tiempo/)
    expect(mensajeDeError({ code: '23503', message: 'fk' })).toMatch(/ya no existe/)
    expect(mensajeDeError({ code: 'PGRST116', message: 'no rows' })).toMatch(/No se encontró/)
  })

  it('conserva el texto específico de la BD en los CHECK', () => {
    expect(
      mensajeDeError({ code: '23514', message: 'la preparación está desfasada: cloro 0,96 → 0,50' })
    ).toMatch(/desfasada/)
  })

  it('añade la salida cuando el trigger inmutable bloquea un UPDATE', () => {
    expect(
      mensajeDeError({ code: '42501', message: 'Las preparaciones son inmutables' })
    ).toMatch(/versión nueva/)
  })
})
