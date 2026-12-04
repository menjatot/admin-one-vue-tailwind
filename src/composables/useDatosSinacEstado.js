import { computed, reactive, ref } from 'vue'
import { getEstadoDeriva } from '@/services/datosSinac'

/**
 * Estado SINAC de las filas visibles: sirve para pintar el distintivo del
 * listado sin pedir snapshot ni notas (consulta barata de la vista de deriva).
 */
export function useDatosSinacEstado() {
  const estados = reactive({})
  const cargando = ref(false)
  const ultimoError = ref(null)

  const cargar = async (ids = []) => {
    const limpios = [...new Set(ids.filter((id) => id !== null && id !== undefined))]
    if (limpios.length === 0) return estados
    cargando.value = true
    ultimoError.value = null
    try {
      const indice = await getEstadoDeriva(limpios)
      for (const id of limpios) {
        const fila = indice[String(id)]
        if (fila) estados[String(id)] = fila
        else delete estados[String(id)]
      }
      return indice
    } catch (e) {
      // El distintivo es información auxiliar: si falla, el listado sigue usable.
      ultimoError.value = e
      return estados
    } finally {
      cargando.value = false
    }
  }

  const estadoDe = (id) => (id === null || id === undefined ? null : estados[String(id)] ?? null)

  return {
    estados,
    cargando,
    ultimoError,
    cargar,
    estadoDe,
    hayPreparadas: computed(() => Object.keys(estados).length > 0)
  }
}
