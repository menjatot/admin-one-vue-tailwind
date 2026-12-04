import { describe, expect, it, vi, beforeEach } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'

const api = vi.hoisted(() => ({
  guardarPreparacion: vi.fn(),
  marcarListo: vi.fn(),
  volverABorrador: vi.fn(),
  reconfirmarPreparacion: vi.fn(),
  anularPreparacion: vi.fn(),
  getPreparacionVigente: vi.fn(),
  getHistorialPreparaciones: vi.fn(),
  getEstadoDeriva: vi.fn(),
  mensajeDeError: vi.fn((e) => e?.message ?? 'error')
}))

vi.mock('@/services/datosSinac', () => api)

import DatosSinacPanel from '@/components/DatosSinacPanel.vue'

// type 29 = el único que emite también color/olor/sabor
const ANALITICA = {
  id: 21124,
  type: 29,
  cloro: 0.96,
  turbidez: 0.43,
  ph: 7.4,
  color: 3,
  olor: 1,
  sabor: 1,
  cloro_combinado: 0.1
}

const CardBoxModalStub = {
  props: ['modelValue', 'title', 'modalSize', 'hasCancel', 'noButton'],
  template: '<div class="modal"><h1>{{ title }}</h1><slot /></div>'
}

const montar = (props = {}) =>
  mount(DatosSinacPanel, {
    props: { modelValue: true, analitica: ANALITICA, ...props },
    global: { stubs: { CardBoxModal: CardBoxModalStub } }
  })

const filaDe = (wrapper, campo) => {
  const fila = wrapper.findAll('tbody tr').find((tr) => tr.text().includes(campo))
  if (!fila) throw new Error(`No hay fila para ${campo}`)
  return fila
}

// input[0] = nota del ajuste, input[1] = valor que se comunica
const escribirEnviar = async (wrapper, campo, valor) => {
  await filaDe(wrapper, campo).findAll('input[type="text"]')[1].setValue(String(valor))
}

const boton = (wrapper, texto) => wrapper.findAll('button').find((b) => b.text().includes(texto))

beforeEach(() => {
  vi.clearAllMocks()
  api.getPreparacionVigente.mockResolvedValue(null)
  api.getHistorialPreparaciones.mockResolvedValue([])
  api.getEstadoDeriva.mockResolvedValue({})
  api.guardarPreparacion.mockResolvedValue({ id: 'p-1', version: 1, estado: 'borrador' })
})

describe('DatosSinacPanel', () => {
  it('marca los datos como no reales y lista los siete parámetros del tipo 29', async () => {
    const wrapper = montar()
    await flushPromises()

    expect(wrapper.text()).toContain('Datos no reales')
    expect(wrapper.text()).toContain('Datos para SINAC')
    expect(wrapper.findAll('tbody tr')).toHaveLength(7)
    expect(wrapper.text()).toContain('Sin preparar')
  })

  it('en un tipo 28 solo ofrece los cuatro parámetros que ese tipo emite', async () => {
    const wrapper = montar({ analitica: { ...ANALITICA, type: 28 } })
    await flushPromises()

    expect(wrapper.findAll('tbody tr')).toHaveLength(4)
    expect(wrapper.text()).not.toContain('Sabor')
  })

  it('guarda el borrador con el valor adaptado y el motivo elegido', async () => {
    const wrapper = montar()
    await flushPromises()

    await escribirEnviar(wrapper, 'Cloro libre', '0.35')
    await wrapper.find('select').setValue('redondeo')
    await boton(wrapper, 'Guardar borrador').trigger('click')
    await flushPromises()

    expect(api.guardarPreparacion).toHaveBeenCalledTimes(1)
    const payload = api.guardarPreparacion.mock.calls[0][0]
    expect(payload.analiticaId).toBe(21124)
    expect(payload.estado).toBe('borrador')
    expect(payload.datos.cloro).toBe('0.35')
    expect(payload.datos.motivo_codigo).toBe('redondeo')
    // lo que no se toca no se inventa: se queda sin valor preparado
    expect(payload.datos.turbidez).toBeNull()
  })

  it('no guarda si falta el motivo del ajuste', async () => {
    const wrapper = montar()
    await flushPromises()

    await escribirEnviar(wrapper, 'Cloro libre', '0.35')
    await boton(wrapper, 'Guardar borrador').trigger('click')
    await flushPromises()

    expect(api.guardarPreparacion).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('Motivo del ajuste')
  })

  it('marcar listo cambia el estado de un borrador ya guardado sin tocar el original', async () => {
    api.getPreparacionVigente.mockResolvedValue({
      id: 'p-1',
      version: 1,
      estado: 'borrador',
      cloro: 0.35,
      motivo_codigo: 'redondeo'
    })
    api.marcarListo.mockResolvedValue({ id: 'p-1', version: 1, estado: 'listo' })

    const wrapper = montar()
    await flushPromises()

    await boton(wrapper, 'Marcar listo').trigger('click')
    await flushPromises()

    expect(api.marcarListo).toHaveBeenCalledWith('p-1')
    expect(api.guardarPreparacion).not.toHaveBeenCalled()
    expect(ANALITICA.cloro).toBe(0.96)
  })

  it('marcar listo envía solo lo preparado y deja constancia de lo no comunicado', async () => {
    const wrapper = montar()
    await flushPromises()

    await escribirEnviar(wrapper, 'Cloro libre', '0.35')
    await wrapper.find('select').setValue('redondeo')
    await boton(wrapper, 'Guardar y marcar listo').trigger('click')
    await flushPromises()

    expect(api.guardarPreparacion).toHaveBeenCalledTimes(1)
    const payload = api.guardarPreparacion.mock.calls[0][0]
    expect(payload.estado).toBe('listo')
    expect(payload.datos.cloro).toBe('0.35')
    // lo no preparado no se inventa: va vacío y queda como campo omitido
    expect(payload.datos.ph).toBeNull()
    expect(payload.datos.sabor).toBeNull()
    expect(ANALITICA.cloro).toBe(0.96)
  })

  it('avisa de la deriva y ofrece reconfirmar', async () => {
    api.getPreparacionVigente.mockResolvedValue({
      id: 'p-9',
      version: 2,
      estado: 'listo',
      autor_email: 'almines@aqlara.com',
      creado_en: new Date('2026-12-04T09:00:00Z').toISOString()
    })
    api.getEstadoDeriva.mockResolvedValue({
      21124: {
        analitica_id: 21124,
        desfasada: true,
        obsoleto_motivo: 'cloro 0,96 → 0,97',
        lista_para_exportar: false,
        num_omitidos: 0
      }
    })

    const wrapper = montar()
    await flushPromises()

    expect(wrapper.text()).toContain('Desfasada')
    api.reconfirmarPreparacion.mockResolvedValue({ id: 'p-9', version: 3 })
    await boton(wrapper, 'Reconfirmar').trigger('click')
    await flushPromises()

    expect(api.reconfirmarPreparacion).toHaveBeenCalledTimes(1)
    expect(api.reconfirmarPreparacion.mock.calls[0][0]).toBe('p-9')
  })
})
