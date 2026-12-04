import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import ControlSinacView from '../ControlSinacView.vue'

const getXmlSinac = vi.hoisted(() => vi.fn())
const cambiarEstadoXmlSinac = vi.hoisted(() => vi.fn())
const obtenerUrlXmlSinac = vi.hoisted(() => vi.fn())
const notifySuccess = vi.hoisted(() => vi.fn())
const notifyError = vi.hoisted(() => vi.fn())
const esAdmin = vi.hoisted(() => ({ value: true }))

vi.mock('@/services/xmlSinac', () => ({
  getXmlSinac,
  cambiarEstadoXmlSinac,
  obtenerUrlXmlSinac
}))

vi.mock('@/composables/usePermissions', () => ({
  usePermissions: () => ({ isAdmin: ref(esAdmin.value) })
}))

vi.mock('@/composables/useNotifications', () => ({
  useNotifications: () => ({ success: notifySuccess, error: notifyError })
}))

vi.mock('@/stores/login', () => {
  const estado = { userEmail: 'tecnico@aqlara.com', userRole: '77' }
  return { useLoginStore: () => estado, default: () => estado }
})

vi.mock('@/stores/plantas', () => ({
  usePlantasStore: () => ({
    getZonas: [],
    getCentrosCoste: [],
    loadZonas: vi.fn(),
    loadCentrosCoste: vi.fn()
  })
}))

vi.mock('@/helpers', () => ({ formatDate: (f) => (f ? String(f).slice(0, 10) : '') }))

const ModalStub = {
  props: ['modelValue', 'title', 'buttonLabel', 'button', 'hasCancel'],
  emits: ['update:modelValue', 'confirm', 'cancel'],
  // Reproduce el comportamiento real: cerrar antes de emitir 'confirm'.
  template: `
    <div v-if="modelValue" data-test="modal">
      <slot />
      <button data-test="modal-confirm" @click="$emit('update:modelValue', false); $emit('confirm')">ok</button>
      <button data-test="modal-cancel" @click="$emit('update:modelValue', false); $emit('cancel')">no</button>
    </div>
  `
}

const BaseButtonStub = {
  props: ['label', 'icon', 'color', 'small', 'outline', 'title', 'disabled'],
  emits: ['click'],
  template: `<button :title="title" :disabled="disabled" @click="$emit('click')">{{ label }}</button>`
}

const XML = {
  id: '11111111-1111-1111-1111-111111111111',
  nombre_fichero: 'SINAC_ZA_NORTE_2026-11.xml',
  tecnico_email: 'tecnico@aqlara.com',
  tecnico_nombre: 'Técnica de Guardia',
  fecha_generacion: '2026-12-01T08:30:00Z',
  fecha_desde: '2026-11-01',
  fecha_hasta: '2026-11-30',
  num_za: 1,
  num_analiticas: 12,
  estado: 'generado',
  fichero_path: '2026/12/SINAC_ZA_NORTE_2026-11.xml',
  notas: null,
  xml_sinac_zonas: [
    { id: 1, zona_nombre: 'ZA Norte', fecha_desde: '2026-11-01', fecha_hasta: '2026-11-30', num_analiticas: 12 }
  ]
}

const montar = async (xmls = [XML]) => {
  getXmlSinac.mockResolvedValue(xmls)
  const wrapper = mount(ControlSinacView, {
    global: {
      stubs: {
        LayoutAuthenticated: { template: '<div><slot /></div>' },
        SectionMain: { template: '<div><slot /></div>' },
        SectionTitleLineWithButton: { template: '<div><slot /></div>' },
        CardBox: { template: '<div><slot /></div>' },
        CardBoxModal: ModalStub,
        BaseButton: BaseButtonStub,
        BaseIcon: { template: '<span />' }
      }
    }
  })
  await flushPromises()
  return wrapper
}

const boton = (wrapper, texto) => wrapper.findAll('button').find((b) => b.text().trim() === texto)

// happy-dom de esta versión no expone localStorage: el componente ya lo trata
// como opcional, así que en test se simula en memoria.
const almacen = new Map()
const localStorageFalso = {
  getItem: (k) => (almacen.has(k) ? almacen.get(k) : null),
  setItem: (k, v) => almacen.set(k, String(v)),
  removeItem: (k) => almacen.delete(k),
  clear: () => almacen.clear()
}

describe('ControlSinacView', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal('localStorage', localStorageFalso)
    esAdmin.value = true
    cambiarEstadoXmlSinac.mockResolvedValue({ ...XML, estado: 'anulado', notas: 'duplicado' })
    obtenerUrlXmlSinac.mockResolvedValue('https://storage.test/xml')
    almacen.clear()
  })

  it('carga el histórico con contadores y permite pasar a la vista de zonas', async () => {
    const wrapper = await montar()

    expect(getXmlSinac).toHaveBeenCalledTimes(1)
    expect(wrapper.text()).toContain('SINAC_ZA_NORTE_2026-11.xml')
    expect(wrapper.text()).toContain('Técnica de Guardia')
    expect(wrapper.text()).toContain('Total: 1')
    expect(wrapper.text()).toContain('Pendientes: 1')

    await boton(wrapper, 'Estado por zonas de abastecimiento').trigger('click')
    await flushPromises()

    expect(wrapper.text()).toContain('ZA Norte')
    expect(wrapper.text()).toContain('Cargado correctamente hasta')
    expect(localStorage.getItem('sinaq.controlSinac.pestana')).toBe('zonas')
  })

  it('no anula sin motivo y avisa de que es obligatorio', async () => {
    const wrapper = await montar()

    await boton(wrapper, 'Anular').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-test="modal"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('Motivo de la anulación')

    await wrapper.find('[data-test="modal-confirm"]').trigger('click')
    await flushPromises()

    expect(cambiarEstadoXmlSinac).not.toHaveBeenCalled()
    expect(notifyError).toHaveBeenCalledWith(expect.stringContaining('motivo'))
    // El modal sigue abierto para no perder lo que el usuario hubiera escrito.
    expect(wrapper.find('[data-test="modal"]').exists()).toBe(true)
  })

  it('anula con motivo y lo guarda en el histórico de la fila', async () => {
    const wrapper = await montar()

    await boton(wrapper, 'Anular').trigger('click')
    await flushPromises()
    await wrapper.find('#motivo-anulacion').setValue('  XML duplicado  ')
    await wrapper.find('[data-test="modal-confirm"]').trigger('click')
    await flushPromises()

    expect(cambiarEstadoXmlSinac).toHaveBeenCalledWith(XML.id, 'anulado', { notas: 'XML duplicado' })
    expect(notifySuccess).toHaveBeenCalled()
    expect(wrapper.find('[data-test="modal"]').exists()).toBe(false)
    expect(wrapper.text()).toContain('Motivo: duplicado')
  })

  it('solo deja marcar estado a un admin o al autor del XML', async () => {
    esAdmin.value = false
    const wrapper = await montar([XML, { ...XML, id: '22222222-2222-2222-2222-222222222222', tecnico_email: 'otro@aqlara.com' }])

    expect(wrapper.findAll('button').filter((b) => b.text().trim() === 'Anular')).toHaveLength(1)
  })

  it('no ofrece acciones sobre un XML ya resuelto', async () => {
    const wrapper = await montar([{ ...XML, estado: 'correcto' }])

    expect(boton(wrapper, 'Anular')).toBeUndefined()
    expect(boton(wrapper, 'Correcto')).toBeUndefined()
    expect(wrapper.text()).toContain('Correcto (subido a SINAC)')
  })

  it('vuelve a descargar el fichero guardado', async () => {
    const click = vi.fn()
    const original = HTMLAnchorElement.prototype.click
    HTMLAnchorElement.prototype.click = click
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      blob: async () => new Blob(['<xml/>'], { type: 'application/xml' })
    })
    vi.stubGlobal('fetch', fetchMock)

    try {
      const wrapper = await montar()
      await wrapper.find('button[title="Volver a descargar el XML"]').trigger('click')
      await flushPromises()

      expect(obtenerUrlXmlSinac).toHaveBeenCalledWith(XML.fichero_path, XML.nombre_fichero)
      expect(fetchMock).toHaveBeenCalledWith('https://storage.test/xml')
      expect(click).toHaveBeenCalled()
    } finally {
      HTMLAnchorElement.prototype.click = original
      vi.unstubAllGlobals()
    }
  })
})
