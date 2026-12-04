<script setup>
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { mdiChevronDown, mdiChevronLeft, mdiPencil, mdiTrashCan, mdiRefresh, mdiMagnify, mdiLoading, mdiRocket, mdiClipboardEditOutline } from '@mdi/js'
import TableCheckboxCell from '@/components/TableCheckboxCell.vue'
import BaseLevel from '@/components/BaseLevel.vue'
import BaseButtons from '@/components/BaseButtons.vue'
import BaseButton from '@/components/BaseButton.vue'
import BaseIcon from '@/components/BaseIcon.vue'
import AnaliticsEdit from './AnaliticsEdit.vue'
import FormAnalitica from './FormAnalitica.vue'
import CardBoxModal from './CardBoxModal.vue'
import DatosSinacPanel from './DatosSinacPanel.vue'
import { usePlantasStore } from '../stores/plantas'
import { useLoginStore } from '../stores/login'
import { usePermissions } from '@/composables/usePermissions'
import { useDatosSinacEstado } from '@/composables/useDatosSinacEstado'
import { deleteAnalitica, updateAnaliticabyId, supabase } from '@/services/supabase'
import { useServerPagination } from '@/composables/useServerPagination'
import useFormSelectData from '../composables/useFormSelectData'
import { FormKit } from '@formkit/vue'
import AutocompleteSelect from './AutocompleteSelect.vue'
import { useNotifications } from '@/composables/useNotifications'
import { getAllParametrosCalidad } from '@/services/parametrosCalidad'
import { DEFAULT_ANALITICA_RANGES, normalizeParametrosCalidad, formatRangeLabel } from '@/constants/parametrosCalidad'
import { getInfraPinSvg } from '@/helpers/maps'
import { isCloroWrong, isPhWrong, isTurbidezWrong, isOrganolepticWrong, isAluminioWrong } from '@/composables/useRangeCheck'

const checkedRows = ref([])
const fetchingAll = ref(false)
const plantaStore = usePlantasStore()
const loginStore = useLoginStore()
const { error: notifyError } = useNotifications()

const { isVisualizador, isAdmin, isGestor, canWrite, seeAllZones } = usePermissions()
const canEditAnaliticas = canWrite
const canDeleteAnaliticas = canWrite
// «Datos para SINAC»: preparación de lo que se declara al regulador.
const puedePrepararSinac = computed(() => isAdmin.value || isGestor.value)

const datosSinacAbierto = ref(false)
const analiticaSinac = ref(null)

const {
  cargar: cargarEstadoSinac,
  estadoDe: estadoSinacDe
} = useDatosSinacEstado()

const abrirDatosSinac = (analitica) => {
  if (!puedePrepararSinac.value || !analitica?.id) return
  analiticaSinac.value = analitica
  datosSinacAbierto.value = true
}

const cerrarDatosSinac = () => {
  datosSinacAbierto.value = false
  analiticaSinac.value = null
}

const alGuardarDatosSinac = async () => {
  await cargarEstadoSinac(filteredAnalitics.value.map((a) => a.id))
}

const TONOS_SINAC = {
  listo: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300',
  desfasada: 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
  borrador: 'bg-gray-200 text-gray-600 dark:bg-slate-600 dark:text-gray-300',
  anulada: 'bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300'
}

const etiquetaSinac = (estado) => {
  if (!estado) return null
  if (estado.desfasada) return 'SINAC · desfasada'
  if (estado.lista_para_exportar) return 'SINAC · listo'
  if (estado.en_borrador) return 'SINAC · borrador'
  if (estado.anulada) return 'SINAC · anulada'
  return 'SINAC'
}

const tonoSinac = (estado) => {
  if (!estado) return ''
  if (estado.desfasada) return TONOS_SINAC.desfasada
  if (estado.lista_para_exportar) return TONOS_SINAC.listo
  if (estado.en_borrador) return TONOS_SINAC.borrador
  if (estado.anulada) return TONOS_SINAC.anulada
  return TONOS_SINAC.borrador
}

const ORGANOLEPTIC_CORRECT = 1

const analiticaToDelete = ref(null)
const analiticaToEdit = ref(null)
const analiticaToUpdate = ref(null)

// Historial de un punto de muestreo (click en la celda del listado)
const historialPunto = ref(null)
const isHistorialPuntoModalActive = ref(false)

const {
  form: localFilters,
  selectZona,
  selectPuntosMuestra,
  selectInfraestructura,
  selectUO,
  selectCentroCosto,
  operarioPorZona,
  resetForm
} = useFormSelectData()

// Usar el composable de paginación server-side
const {
  loading,
  error,
  data: analitics,
  pagination,
  sorting,
  filters,
  searchText,
  paginationInfo,
  loadData,
  goToPage,
  nextPage,
  previousPage,
  changePageSize,
  toggleSort,
  applyFilters,
  clearFilters,
  search,
  refresh,
  loadAllFilteredData
} = useServerPagination()

defineProps({
  checkable: Boolean
})

// Edición directa de una analítica desde fuera de la tabla (p. ej. desde la
// pantalla de revisión previa a exportar). `onSaved` recibe la fila guardada.
let editSavedCallback = null
const abrirEdicionAnalitica = async (analitica, onSaved = null) => {
  if (!analitica?.id) return
  editSavedCallback = typeof onSaved === 'function' ? onSaved : null
  await updateAnaliticaSeleccionada(analitica)
}

defineExpose({
  resetForm: () => {
    resetForm()
    clearFilters()
  },
  checkedRows,
  filters: localFilters,
  loadAllFilteredData,
  abrirEdicionAnalitica
})

const showOnlyWrongValues = ref(false)

// El toggle "solo fuera de rango" es ahora un filtro server-side (computed column
// fuera_de_rango en Postgres), no una descarga + filtrado en cliente. Re-aplicamos
// los filtros para que loadData pagine solo las analíticas fuera de rango.
watch(showOnlyWrongValues, () => {
  if (isInitializing.value) return
  applyLocalFilters()
})
const expandedRows = ref([])
const isModalDeleteAnaliticsActive = ref(false)
const isModalActive = ref(false)

// Estados de loading específicos
const refreshing = ref(false)

const volumenCache = ref({})
const parametrosByComunidad = ref({})

const getInfraTypeFromAnalitica = (analitica) => {
  if (analitica?.infraestructura_type != null) return analitica.infraestructura_type

  const pmId = analitica?.punto_muestreo_fk
  if (!pmId) return null

  const pm = plantaStore.getPuntosMuestreo.find((p) => p.id === pmId)
  if (!pm?.infraestructura_fk) return null

  const infra = plantaStore.getInfraestructuras.find((i) => i.id === pm.infraestructura_fk)
  return infra?.type ?? null
}

const isDepositoCabecera = (analitica) => getInfraTypeFromAnalitica(analitica) === 5

const getComunidadIdFromAnalitica = (analitica) => {
  if (analitica?.comunidad_id) return analitica.comunidad_id

  const puntoMuestreo = plantaStore.getPuntosMuestreo.find(
    (punto) => punto.id === analitica?.punto_muestreo_fk
  )

  if (!puntoMuestreo?.zona_fk) return null

  const zona = plantaStore.getZonas.find((z) => z.id === puntoMuestreo.zona_fk)
  return zona?.com_autonoma_fk ?? null
}

const getRangesForAnalitica = (analitica) => {
  const comunidadId = getComunidadIdFromAnalitica(analitica)

  if (!comunidadId) return DEFAULT_ANALITICA_RANGES

  return parametrosByComunidad.value[comunidadId] || DEFAULT_ANALITICA_RANGES
}

const getCloroRangeLabel = (analitica) => formatRangeLabel(getRangesForAnalitica(analitica).cloro)
const getPhRangeLabel = (analitica) => formatRangeLabel(getRangesForAnalitica(analitica).ph)
const getTurbidezRangeLabel = (analitica) => {
  const ranges = getRangesForAnalitica(analitica)
  const isDC = isDepositoCabecera(analitica)
  return formatRangeLabel({
    min: isDC ? ranges.turbidez.dcMin : ranges.turbidez.min,
    max: isDC ? ranges.turbidez.dcMax : ranges.turbidez.max
  })
}

const loadParametrosCalidad = async () => {
  try {
    const records = await getAllParametrosCalidad()
    const parsed = {}

    records.forEach((record) => {
      if (!record.comunidades_autonomas_fk) return
      parsed[record.comunidades_autonomas_fk] = normalizeParametrosCalidad(record)
    })

    parametrosByComunidad.value = parsed
  } catch (e) {
    console.error('No se pudieron cargar los rangos por comunidad:', e)
    parametrosByComunidad.value = {}
  }
}

const fetchVolumen = async (analitica) => {
  if (analitica.totalizador == null) return
  if (volumenCache.value[analitica.id] !== undefined) return
  const { data } = await supabase
    .from('analiticas')
    .select('totalizador, fecha')
    .eq('punto_muestreo_fk', analitica.punto_muestreo_fk)
    .not('totalizador', 'is', null)
    .neq('id', analitica.id)
    .lte('fecha', analitica.fecha)
    .order('fecha', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (!data) {
    volumenCache.value[analitica.id] = null
    return
  }

  const volumen = analitica.totalizador - data.totalizador
  const dias = Math.round((new Date(analitica.fecha) - new Date(data.fecha)) / (1000 * 60 * 60 * 24))
  const m3PerDia = dias > 0 ? Math.round((volumen / dias) * 100) / 100 : null
  volumenCache.value[analitica.id] = { volumen, m3PerDia }
}

const toggleExpand = (id) => {
  if (expandedRows.value.includes(id)) {
    expandedRows.value = expandedRows.value.filter((rowId) => rowId !== id)
  } else {
    expandedRows.value.push(id)
    const analitica = filteredAnalitics.value.find((a) => a.id === id)
    if (analitica) fetchVolumen(analitica)
  }
}

// Obtener las zonas del usuario logueado (similar a implementación original)
const userZonas = computed(() => {
  if (seeAllZones.value) {
    return null
  }

  const operario = plantaStore.getOperarios.find(
    (op) => op.email?.toLowerCase() === loginStore.userEmail?.toLowerCase()
  )
  
  if (!operario) return null
  return operario.zonas || []
})

const getZonaFromAnalitica = (analitica) => {
  const puntoMuestreo = plantaStore.getPuntosMuestreo.find(
    punto => punto.id === analitica.punto_muestreo_fk
  )
  return puntoMuestreo ? puntoMuestreo.zona_fk : null
}

// Páginas para mostrar en el paginador
const pagesList = computed(() => {
  const pages = []
  const current = pagination.page
  const total = pagination.totalPages
  
  // Siempre mostrar primera página
  if (total > 0) pages.push(1)
  
  // Mostrar páginas alrededor de la actual
  const start = Math.max(2, current - 2)
  const end = Math.min(total - 1, current + 2)
  
  if (start > 2) pages.push('...')
  
  for (let i = start; i <= end; i++) {
    if (i !== 1 && i !== total) pages.push(i)
  }
  
  if (end < total - 1) pages.push('...')
  
  // Siempre mostrar última página si hay más de 1
  if (total > 1) pages.push(total)
  
  return pages
})

const getNameOperario = (analitica) => {
  if (analitica?.personal?.name) return analitica.personal.name
  const operario = plantaStore.getOperarios.find((operario) => operario.id === analitica?.personal_fk)
  return operario ? operario.name : 'No asignado'
}

const getPuntoMuestreo = (id) => {
  const puntoMuestreo = plantaStore.getPuntosMuestreo.find(
    (puntoMuestreo) => puntoMuestreo.id === id
  )
  return puntoMuestreo ? puntoMuestreo.name : 'No asignado'
}

const abrirHistorialPunto = (puntoId) => {
  if (!puntoId) return
  const punto = plantaStore.getPuntosMuestreo.find((p) => p.id === puntoId)
  historialPunto.value = { id: puntoId, name: punto?.name ?? `Punto ${puntoId}` }
  isHistorialPuntoModalActive.value = true
}

const cerrarHistorialPunto = () => {
  isHistorialPuntoModalActive.value = false
  historialPunto.value = null
}

const getTipoAnalitica = (id) => {
  switch (id) {
    case 28:
      return 'Operacional'
    case 29:
      return 'Rutina'
    case 99:
      return 'Seguimiento'
    default:
      return 'Desconocido'
  }
}

// El filtrado "fuera de rango" ahora es server-side, así que la tabla muestra
// siempre el conjunto paginado tal cual viene del servidor.
const filteredAnalitics = computed(() => analitics.value)

// Distintivo SINAC de la página actual (consulta barata; se refresca al paginar).
watch(
  () => filteredAnalitics.value.map((a) => a.id).join(','),
  () => {
    if (!puedePrepararSinac.value) return
    cargarEstadoSinac(filteredAnalitics.value.map((a) => a.id))
  },
  { immediate: true }
)

const allRowsChecked = computed(() => {
  return filteredAnalitics.value.length > 0 &&
    filteredAnalitics.value.every((analitica) =>
      checkedRows.value.some((row) => row.id === analitica.id)
    )
})

const checkCloroWrong = (analitica) => isCloroWrong(analitica.cloro, getRangesForAnalitica(analitica).cloro)

const esCataluna = (analitica) => getComunidadIdFromAnalitica(analitica) === 10

const checkPhWrong = (analitica) => isPhWrong(analitica.ph, getRangesForAnalitica(analitica).ph)

const checkTurbidezWrong = (analitica) =>
  isTurbidezWrong(
    analitica.turbidez,
    getRangesForAnalitica(analitica).turbidez,
    isDepositoCabecera(analitica)
  )

const checkOrganolepticWrong = isOrganolepticWrong

const checkAluminioWrong = (analitica) => isAluminioWrong(analitica.aluminio)

const checkWrongValues = (analitica) => {
  return (
    checkCloroWrong(analitica) ||
    checkPhWrong(analitica) ||
    checkTurbidezWrong(analitica) ||
    checkAluminioWrong(analitica) ||
    checkOrganolepticWrong(analitica.olor) ||
    checkOrganolepticWrong(analitica.color) ||
    checkOrganolepticWrong(analitica.sabor)
  )
}

const toggleAllRows = async (isChecked) => {
  if (isChecked) {
    try {
      fetchingAll.value = true
      // Fetch all matching data from the server instead of just the current page
      // This is crucial for exports (XML, Excel, Print) to include the full dataset
      const allData = await loadAllFilteredData()
      if (allData && allData.length > 0) {
        checkedRows.value = [...allData]
        console.log(`✅ Seleccionadas ${allData.length} analíticas (conjunto completo)`)
      }
    } catch (error) {
      console.error('Error fetching all filtered data for selection:', error)
      alert('Error al seleccionar todas las analíticas. Se seleccionaron solo las de la página actual.')
      // Fallback: select only current page if total fetch fails
      checkedRows.value = [...filteredAnalitics.value]
    } finally {
      fetchingAll.value = false
    }
  } else {
    checkedRows.value = []
  }
}

const addAnalitica = (analitica, isChecked) => {
  if (isChecked) {
    if (!checkedRows.value.some((row) => row.id === analitica.id)) {
      checkedRows.value.push(analitica)
    }
  } else {
    checkedRows.value = checkedRows.value.filter((item) => item.id !== analitica.id)
  }
}

// Obtener IDs de las zonas del usuario (null = sin restricción, [] = sin acceso)
const getUserZonaIds = () => {
  if (!userZonas.value) return null
  return userZonas.value.map(z => typeof z === 'object' ? z.id : z)
}

// Aplicar filtros locales a la paginación server-side
const applyLocalFilters = () => {
  // Crear objeto de filtros sin valores null, undefined o vacíos
  const serverFilters = {}

  if (localFilters.fecha_inicio) serverFilters.fecha_inicio = localFilters.fecha_inicio
  if (localFilters.fecha_final) serverFilters.fecha_final = localFilters.fecha_final
  if (localFilters.punto_muestreo_fk) serverFilters.punto_muestreo_fk = localFilters.punto_muestreo_fk
  if (localFilters.operario) serverFilters.personal_fk = localFilters.operario
  if (localFilters.type) serverFilters.type = localFilters.type
  if (localFilters.zona) serverFilters.zona_fk = localFilters.zona
  if (localFilters.infraestructura) serverFilters.infraestructura_fk = localFilters.infraestructura
  if (localFilters.uo) serverFilters.uo_fk = localFilters.uo
  if (localFilters.centro_coste) serverFilters.centro_coste_fk = localFilters.centro_coste
  if (showOnlyWrongValues.value) serverFilters.fuera_de_rango = true

  // Siempre inyectar restricción de zonas para usuarios no admin
  const zonaIds = getUserZonaIds()
  if (zonaIds !== null) {
    serverFilters.zonas_fk = zonaIds
  }

  console.log('🔍 Aplicando filtros locales (filtrados):', serverFilters)
  applyFilters(serverFilters)
}

// Funciones de CRUD (mantenidas de la implementación original)
const handleConfirmDelete = async () => {
  try {
    if (!canDeleteAnaliticas.value) {
      throw new Error('No tienes permisos para borrar analiticas')
    }

    await deleteAnalitica(analiticaToDelete.value.id)
    await refresh() // Usar refresh del composable
    isModalDeleteAnaliticsActive.value = false
    analiticaToDelete.value = null
  } catch (error) {
    console.error('Error al eliminar:', error)
    notifyError('No se ha podido eliminar la analitica seleccionada.', {
      title: 'Error al eliminar'
    })
  }
}

const handleConfirmUpdate = async () => {
  try {
    if (!canEditAnaliticas.value) {
      throw new Error('No tienes permisos para editar analiticas')
    }

    if (!analiticaToUpdate.value) {
      throw new Error('No hay analítica para actualizar')
    }
    const updatedRows = await updateAnaliticabyId(analiticaToUpdate.value.id, analiticaToUpdate.value)
    const updated = Array.isArray(updatedRows) ? updatedRows[0] : updatedRows

    // Mantener la selección (checkboxes) al día con los valores recién guardados,
    // para que las exportaciones usen los datos corregidos.
    if (updated?.id) {
      const idx = checkedRows.value.findIndex((r) => r.id === updated.id)
      if (idx >= 0) {
        checkedRows.value[idx] = { ...checkedRows.value[idx], ...updated }
      }
    }

    await refresh() // Usar refresh del composable

    const savedCb = editSavedCallback
    editSavedCallback = null
    isModalActive.value = false
    analiticaToEdit.value = null
    analiticaToUpdate.value = null
    if (savedCb && updated?.id) savedCb(updated)
  } catch (error) {
    console.error('Error al actualizar:', error)
    notifyError('No se ha podido actualizar la analitica seleccionada.', {
      title: 'Error al actualizar'
    })
  }
}

const closeModal = () => {
  isModalActive.value = false
  analiticaToEdit.value = null
  analiticaToUpdate.value = null
  editSavedCallback = null
}

const deleteAnaliticaSeleccionada = async (analitica) => {
  if (!canDeleteAnaliticas.value) return

  analiticaToDelete.value = analitica
  isModalDeleteAnaliticsActive.value = true
}

const updateAnaliticaSeleccionada = async (analitica) => {
  if (!canEditAnaliticas.value) return

  analiticaToEdit.value = JSON.parse(JSON.stringify(analitica))
  
  const today = new Date().toLocaleDateString()
  const nuevoRegistro = `${today} - Modificado por: ${loginStore.userName}\n${analiticaToEdit.value.observaciones}`
  
  if (analiticaToEdit.value.registro) {
    analiticaToEdit.value.registro = `${nuevoRegistro}\n${analiticaToEdit.value.registro}`
  } else {
    analiticaToEdit.value.registro = nuevoRegistro
  }
  
  await nextTick()
  isModalActive.value = true
}

const handleRefresh = async () => {
  refreshing.value = true
  try {
    await refresh()
  } finally {
    refreshing.value = false
  }
}

const handleSort = (column) => {
  toggleSort(column)
}

// Flag para evitar aplicar filtros durante la inicialización
const isInitializing = ref(true)
// Flag para evitar que los resets en cascada disparen applyLocalFilters múltiples veces
const isResetting = ref(false)

// Watchers con reset en cascada para filtros dependientes
// UO → Zona → Infraestructura → Punto de Muestreo

watch(() => localFilters.uo, async () => {
  if (isInitializing.value || isResetting.value) return
  isResetting.value = true
  localFilters.centro_coste = null
  localFilters.zona = null
  localFilters.infraestructura = null
  localFilters.punto_muestreo_fk = null
  await nextTick()
  isResetting.value = false
  applyLocalFilters()
})

watch(() => localFilters.zona, async () => {
  if (isInitializing.value || isResetting.value) return
  isResetting.value = true
  localFilters.infraestructura = null
  localFilters.punto_muestreo_fk = null
  await nextTick()
  isResetting.value = false
  applyLocalFilters()
})

watch(() => localFilters.infraestructura, async () => {
  if (isInitializing.value || isResetting.value) return
  isResetting.value = true
  localFilters.punto_muestreo_fk = null
  await nextTick()
  isResetting.value = false
  applyLocalFilters()
})

// Watchers para filtros independientes (sin cascada)
;['fecha_inicio', 'fecha_final', 'punto_muestreo_fk', 'operario', 'type', 'centro_coste'].forEach(key => {
  watch(
    () => localFilters[key],
    () => {
      if (isInitializing.value || isResetting.value) return
      applyLocalFilters()
    }
  )
})

onMounted(async () => {
  resetForm()
  loadParametrosCalidad()

  // On page reload the store starts empty — ensure operarios are loaded
  // before evaluating zone restrictions, otherwise getUserZonaIds() returns
  // null (operario not found) and loadData() runs without any filter.
  if (!plantaStore.getOperarios.length) {
    await plantaStore.loadOperarios()
  }

  if (!plantaStore.getCentrosCoste.length) {
    await plantaStore.loadCentrosCoste()
  }

  const zonaIds = getUserZonaIds()
  if (zonaIds !== null) {
    applyFilters({ zonas_fk: zonaIds })
  }

  // Load initial data (applies filters if set above, or loads unfiltered)
  loadData()

  nextTick(() => {
    isInitializing.value = false
  })
})
</script>

<template>
  <CardBoxModal
    v-model="isModalDeleteAnaliticsActive"
    title="Desea Borrar la Analítica?"
    button="danger"
    has-cancel
    @confirm="handleConfirmDelete"
  >
    <p>Si confirma la analitica se borrara <b>definitivamente</b></p>
    <p>Esta seguro de ejecutar esta acción?</p>
  </CardBoxModal>

  <CardBoxModal
    v-model="isModalActive"
    title="Actualizar analítica"
    has-cancel
    @confirm="handleConfirmUpdate"
    @cancel="closeModal"
  >
    <AnaliticsEdit
      v-if="analiticaToEdit"
      :analitic="analiticaToEdit"
      @update="analiticaToUpdate = $event"
    />
    <p class="text-red-600 font-bold">ATENCIÓN:</p>
    <p>
      La modificacion de esta analítica será <b>definitiva</b> y se realizará bajo su propia
      responsabilidad
    </p>
  </CardBoxModal>

  <CardBoxModal
    v-model="isHistorialPuntoModalActive"
    :title="'Últimas 5 analíticas en ' + (historialPunto?.name ?? '')"
    no-button
    class="modal-overlay"
    :modal-size="'xl'"
    @cancel="cerrarHistorialPunto"
  >
    <FormAnalitica
      v-if="historialPunto"
      :initial-position="historialPunto.id"
      :history-only="true"
      class="h-full"
      @close-modal="cerrarHistorialPunto"
    />
  </CardBoxModal>

  <DatosSinacPanel
    v-if="puedePrepararSinac"
    v-model="datosSinacAbierto"
    :analitica="analiticaSinac"
    @saved="alGuardarDatosSinac"
  />

  <!-- Controles superiores -->
  <div class="mb-4">
    <div class="flex flex-wrap justify-between items-center gap-y-2 mb-4">
      <div class="flex items-center gap-2">
        <BaseButton
          :icon="refreshing ? mdiLoading : mdiRefresh"
          :color="refreshing ? 'info' : 'success'"
          :disabled="refreshing || loading"
          small
          @click="handleRefresh"
        />
        <span class="text-sm text-gray-600">
          {{ loading ? 'Cargando...' : `${paginationInfo.from}-${paginationInfo.to} de ${paginationInfo.total} registros` }}
        </span>
      </div>

      <div class="flex items-center gap-2">
        <label class="text-sm hidden sm:inline">Registros por página:</label>
        <select
          :value="pagination.pageSize"
          class="border rounded px-2 py-1 text-sm"
          :disabled="loading"
          @change="changePageSize(parseInt($event.target.value))"
        >
          <option value="10">10</option>
          <option value="20">20</option>
          <option value="50">50</option>
          <option value="100">100</option>
        </select>
      </div>
    </div>
  </div>

  <!-- Filtros -->
  <div class="grid grid-cols-1 md:grid-cols-4 gap-4 mb-4">
    <div class="flex flex-col">
      <label class="font-bold mb-1 text-sm text-gray-700 dark:text-gray-300">Fecha Inicio</label>
      <input
        v-model="localFilters.fecha_inicio"
        type="date"
        :max="localFilters.fecha_final || undefined"
        :disabled="loading"
        class="w-full border rounded shadow-sm px-3 py-2 text-sm transition-colors bg-white dark:bg-slate-800 text-gray-700 dark:text-gray-200 border-gray-300 dark:border-slate-700 hover:border-blue-400 dark:hover:border-blue-500 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 focus:outline-none disabled:bg-gray-100 disabled:dark:bg-slate-800 disabled:text-gray-400 disabled:cursor-not-allowed"
      />
    </div>
    <div class="flex flex-col">
      <label class="font-bold mb-1 text-sm text-gray-700 dark:text-gray-300">Fecha Final</label>
      <input
        v-model="localFilters.fecha_final"
        type="date"
        :min="localFilters.fecha_inicio || undefined"
        :disabled="loading"
        class="w-full border rounded shadow-sm px-3 py-2 text-sm transition-colors bg-white dark:bg-slate-800 text-gray-700 dark:text-gray-200 border-gray-300 dark:border-slate-700 hover:border-blue-400 dark:hover:border-blue-500 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 focus:outline-none disabled:bg-gray-100 disabled:dark:bg-slate-800 disabled:text-gray-400 disabled:cursor-not-allowed"
      />
    </div>
    <div class="flex flex-col">
      <label class="font-bold mb-1 text-sm text-gray-700 dark:text-gray-300">Unidad Operativa</label>
      <AutocompleteSelect
        v-model="localFilters.uo"
        :options="selectUO"
        placeholder="Unidad Operativa"
        class="w-full"
        :disabled="loading"
      />
    </div>
    <div class="flex flex-col">
      <label class="font-bold mb-1 text-sm text-gray-700 dark:text-gray-300">Proyecto</label>
      <AutocompleteSelect
        v-model="localFilters.centro_coste"
        :options="selectCentroCosto"
        placeholder="Proyecto"
        class="w-full"
        :disabled="loading"
      />
    </div>
  </div>
  <div class="grid grid-cols-1 md:grid-cols-4 gap-4 mb-4">
    <div class="flex flex-col">
      <label class="font-bold mb-1 text-sm text-gray-700 dark:text-gray-300">Zona de Abastecimiento</label>
      <AutocompleteSelect
        v-model="localFilters.zona"
        :options="selectZona"
        placeholder="Zona de Abastecimiento"
        class="w-full"
        :disabled="loading"
      />
    </div>
    <div class="flex flex-col">
      <label class="font-bold mb-1 text-sm text-gray-700 dark:text-gray-300">Infraestructura</label>
      <AutocompleteSelect
        v-model="localFilters.infraestructura"
        :options="selectInfraestructura"
        placeholder="Infraestructura"
        class="w-full"
        :disabled="loading"
      />
    </div>
    <div class="flex flex-col">
      <label class="font-bold mb-1 text-sm text-gray-700 dark:text-gray-300">Punto de Muestra</label>
      <AutocompleteSelect
        v-model="localFilters.punto_muestreo_fk"
        :options="selectPuntosMuestra"
        placeholder="Punto de muestra"
        class="w-full"
        :disabled="loading"
      />
    </div>
    <div class="flex flex-col">
      <label class="font-bold mb-1 text-sm text-gray-700 dark:text-gray-300">Operario</label>
      <AutocompleteSelect
        v-model="localFilters.operario"
        :options="operarioPorZona"
        placeholder="Operario"
        class="w-full"
        :disabled="loading"
      />
    </div>
  </div>

  <!-- Error state -->
  <div v-if="error" class="bg-red-100 border border-red-400 text-red-700 px-4 py-3 rounded mb-4">
    Error cargando datos: {{ error.message }}
    <BaseButton 
      label="Reintentar" 
      color="danger" 
      small 
      class="ml-2"
      @click="refresh"
    />
  </div>

  <div v-if="checkedRows.length > 0" class="mb-2 flex items-center justify-between text-sm font-medium text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-900/20 px-3 py-2 rounded-lg border border-blue-100 dark:border-blue-900/50">
    <div class="flex items-center gap-2">
      <BaseIcon :path="mdiRocket" size="18" />
      <span>Has seleccionado <strong>{{ checkedRows.length }}</strong> analíticas filtradas (en todas las páginas).</span>
    </div>
    <button class="text-xs font-bold hover:underline" @click="checkedRows = []">Deseleccionar todas</button>
  </div>
  <!-- Loading overlay para la tabla -->
  <div class="relative">
    <div v-if="loading || fetchingAll" class="absolute inset-0 bg-white bg-opacity-75 flex items-center justify-center z-10 rounded">
      <div class="flex items-center gap-2">
        <BaseIcon :path="mdiLoading" class="animate-spin" />
        <span v-if="fetchingAll">Seleccionando todas las analíticas...</span>
        <span v-else>Cargando datos...</span>
      </div>
    </div>

    <table class="w-full" :class="{ 'opacity-50': loading || fetchingAll }">
      <thead>
        <tr>
          <th v-if="checkable" class="text-center w-12" title="Seleccionar todas las analíticas de todas las páginas que cumplan los filtros actuales">
            <div v-if="fetchingAll" class="flex items-center justify-center">
              <BaseIcon :path="mdiLoading" class="animate-spin text-blue-500" w="w-5" h="h-5" />
            </div>
            <TableCheckboxCell
              v-else
              :model-value="allRowsChecked"
              :disabled="loading || filteredAnalitics.length === 0"
              @update:model-value="toggleAllRows"
            />
          </th>
          <th class="w-10 text-center">Infra</th>
          <th class="cursor-pointer" @click="!loading && handleSort('fecha')">
            Fecha 
            <span v-if="sorting.sortBy === 'fecha'">
              {{ sorting.sortOrder === 'asc' ? '↑' : '↓' }}
            </span>
          </th>
          <th class="cursor-pointer" @click="!loading && handleSort('punto_muestreo_fk')">
            Punto Muestreo 
            <span v-if="sorting.sortBy === 'punto_muestreo_fk'">
              {{ sorting.sortOrder === 'asc' ? '↑' : '↓' }}
            </span>
          </th>
          <th class="cursor-pointer" @click="!loading && handleSort('personal_fk')">
            Operario
            <span v-if="sorting.sortBy === 'personal_fk'">
              {{ sorting.sortOrder === 'asc' ? '↑' : '↓' }}
            </span>
          </th>
          <th class="cursor-pointer" @click="!loading && handleSort('type')">
            Tipo
            <span v-if="sorting.sortBy === 'type'">
              {{ sorting.sortOrder === 'asc' ? '↑' : '↓' }}
            </span>
          </th>
          <th class="text-center w-10">
            <TableCheckboxCell
              :model-value="showOnlyWrongValues"
              label="Solo valores incorrectos"
              :disabled="loading"
              @update:model-value="showOnlyWrongValues = $event"
            />
          </th>
        </tr>
      </thead>
      <tbody>
        <template v-for="analitica in filteredAnalitics" :key="analitica.id">
          <tr>
            <TableCheckboxCell
              v-if="checkable"
              :model-value="checkedRows.some((row) => row.id === analitica.id)"
              :disabled="loading"
              @update:model-value="(isChecked) => addAnalitica(analitica, isChecked)"
            />

            <td data-label="Infra" class="text-center">
              <span
                v-if="getInfraTypeFromAnalitica(analitica) != null"
                class="inline-flex items-center justify-center shrink-0"
                v-html="getInfraPinSvg(getInfraTypeFromAnalitica(analitica), 28)"
              />
            </td>

            <td data-label="Fecha">
              {{ analitica.fecha }}
            </td>
            <td data-label="Punto de Muestreo">
              <button
                type="button"
                class="text-left font-medium text-blue-600 underline-offset-2 hover:underline dark:text-blue-400"
                title="Ver historial de este punto de muestreo"
                @click="abrirHistorialPunto(analitica.punto_muestreo_fk)"
              >
                {{ getPuntoMuestreo(analitica.punto_muestreo_fk) }}
              </button>
            </td>
            <td data-label="Persona">
              {{ getNameOperario(analitica) }}
            </td>
            <td data-label="Tipo Analítica" class="lg:w-32">
              <div class="flex flex-col items-start gap-1">
                <span>{{ getTipoAnalitica(analitica.type) }}</span>
                <button
                  v-if="puedePrepararSinac && estadoSinacDe(analitica.id)"
                  type="button"
                  :class="[
                    'text-[11px] font-semibold px-2 py-0.5 rounded-full whitespace-nowrap',
                    tonoSinac(estadoSinacDe(analitica.id))
                  ]"
                  :title="'Datos preparados para SINAC (abrir panel)'"
                  @click="abrirDatosSinac(analitica)"
                >
                  {{ etiquetaSinac(estadoSinacDe(analitica.id)) }}
                </button>
              </div>
            </td>

            <td class="text-right w-10">
              <BaseButton
                :icon="expandedRows.includes(analitica.id) ? mdiChevronDown : mdiChevronLeft"
                :color="checkWrongValues(analitica) ? 'danger' : 'info'"
                :disabled="loading"
                @click="toggleExpand(analitica.id)"
              />
            </td>
          </tr>
          <tr v-if="expandedRows.includes(analitica.id)" :key="`expanded-${analitica.id}`">
            <td colspan="7" class="p-0 border-b border-gray-200 dark:border-slate-700 overflow-x-auto">
              <div class="bg-gray-50 dark:bg-slate-800/50 px-5 py-4 w-full max-w-full min-w-0">

                <!-- Header -->
                <div class="flex items-center justify-between mb-4">
                  <span class="text-xs font-semibold uppercase tracking-widest text-gray-400 dark:text-gray-500">
                    Parámetros analíticos
                  </span>
                  <BaseButtons v-if="puedePrepararSinac || canEditAnaliticas || canDeleteAnaliticas">
                    <BaseButton
                      v-if="puedePrepararSinac"
                      color="whiteDark"
                      :icon="mdiClipboardEditOutline"
                      small
                      :disabled="loading"
                      title="Datos para SINAC"
                      @click="abrirDatosSinac(analitica)"
                    />
                    <BaseButton
                      v-if="canEditAnaliticas"
                      color="info"
                      :icon="mdiPencil"
                      small
                      :disabled="loading"
                      @click="updateAnaliticaSeleccionada(analitica)"
                    />
                    <BaseButton
                      v-if="canDeleteAnaliticas"
                      color="danger"
                      :icon="mdiTrashCan"
                      small
                      :disabled="loading"
                      @click="deleteAnaliticaSeleccionada(analitica)"
                    />
                  </BaseButtons>
                </div>

                <!-- Metric cards -->
                <div class="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-3 mb-4 min-w-0" :class="{ 'lg:grid-cols-4': analitica.totalizador != null }">
                  <!-- Cloro -->
                  <div
                    :class="[
                      'rounded-xl p-2 sm:p-3 flex flex-col gap-1 border',
                      checkCloroWrong(analitica)
                        ? 'bg-red-50 border-red-200 dark:bg-red-900/20 dark:border-red-700'
                        : 'bg-white border-gray-200 dark:bg-slate-700 dark:border-slate-600'
                    ]"
                  >
                    <span class="text-xs font-medium uppercase tracking-wide text-gray-400">Cloro libre</span>
                    <span
                      :class="[
                        'text-xl sm:text-2xl font-bold',
                        checkCloroWrong(analitica) ? 'text-red-500' : 'text-gray-800 dark:text-white'
                      ]"
                    >
                      {{ analitica.cloro != null ? analitica.cloro : '—' }}
                    </span>
                    <div class="flex flex-wrap items-center gap-1">
                      <span class="text-xs text-gray-400">mg/l &nbsp;{{ getCloroRangeLabel(analitica) }}</span>
                      <span
                        :class="[
                          'text-xs font-semibold px-2 py-0.5 rounded-full',
                          analitica.cloro == null
                            ? 'bg-gray-100 text-gray-400 dark:bg-slate-600 dark:text-gray-400'
                            : checkCloroWrong(analitica)
                              ? 'bg-red-100 text-red-600 dark:bg-red-900/40 dark:text-red-400'
                              : 'bg-green-100 text-green-600 dark:bg-green-900/40 dark:text-green-400'
                        ]"
                      >
                        {{ analitica.cloro == null ? 'Sin muestra' : checkCloroWrong(analitica) ? '⚠ Fuera de rango' : '✓ Correcto' }}
                      </span>
                    </div>
                  </div>

                  <!-- pH -->
                  <div
                    :class="[
                      'rounded-xl p-2 sm:p-3 flex flex-col gap-1 border',
                      checkPhWrong(analitica)
                        ? 'bg-red-50 border-red-200 dark:bg-red-900/20 dark:border-red-700'
                        : 'bg-white border-gray-200 dark:bg-slate-700 dark:border-slate-600'
                    ]"
                  >
                    <span class="text-xs font-medium uppercase tracking-wide text-gray-400">pH</span>
                    <span
                      :class="[
                        'text-xl sm:text-2xl font-bold',
                        checkPhWrong(analitica) ? 'text-red-500' : 'text-gray-800 dark:text-white'
                      ]"
                    >
                      {{ analitica.ph != null ? analitica.ph : '—' }}
                    </span>
                    <div class="flex flex-wrap items-center gap-1">
                      <span class="text-xs text-gray-400">ud &nbsp;{{ getPhRangeLabel(analitica) }}</span>
                      <span
                        :class="[
                          'text-xs font-semibold px-2 py-0.5 rounded-full',
                          analitica.ph == null
                            ? 'bg-gray-100 text-gray-400 dark:bg-slate-600 dark:text-gray-400'
                            : checkPhWrong(analitica)
                              ? 'bg-red-100 text-red-600 dark:bg-red-900/40 dark:text-red-400'
                              : 'bg-green-100 text-green-600 dark:bg-green-900/40 dark:text-green-400'
                        ]"
                      >
                        {{ analitica.ph == null ? 'Sin muestra' : checkPhWrong(analitica) ? '⚠ Fuera de rango' : '✓ Correcto' }}
                      </span>
                    </div>
                  </div>

                  <!-- Turbidez -->
                  <div
                    :class="[
                      'rounded-xl p-2 sm:p-3 flex flex-col gap-1 border',
                      checkTurbidezWrong(analitica)
                        ? 'bg-red-50 border-red-200 dark:bg-red-900/20 dark:border-red-700'
                        : 'bg-white border-gray-200 dark:bg-slate-700 dark:border-slate-600'
                    ]"
                  >
                    <span class="text-xs font-medium uppercase tracking-wide text-gray-400">Turbidez</span>
                    <span
                      :class="[
                        'text-xl sm:text-2xl font-bold',
                        checkTurbidezWrong(analitica) ? 'text-red-500' : 'text-gray-800 dark:text-white'
                      ]"
                    >
                      {{ analitica.turbidez != null ? analitica.turbidez : '—' }}
                    </span>
                    <div class="flex flex-wrap items-center gap-1">
                      <span class="text-xs text-gray-400">UNT &nbsp;{{ getTurbidezRangeLabel(analitica) }}</span>
                      <span
                        :class="[
                          'text-xs font-semibold px-2 py-0.5 rounded-full',
                          analitica.turbidez == null
                            ? 'bg-gray-100 text-gray-400 dark:bg-slate-600 dark:text-gray-400'
                            : checkTurbidezWrong(analitica)
                              ? 'bg-red-100 text-red-600 dark:bg-red-900/40 dark:text-red-400'
                              : 'bg-green-100 text-green-600 dark:bg-green-900/40 dark:text-green-400'
                        ]"
                      >
                        {{ analitica.turbidez == null ? 'Sin muestra' : checkTurbidezWrong(analitica) ? '⚠ Fuera de rango' : '✓ Correcto' }}
                      </span>
                    </div>
                  </div>

                  <!-- Aluminio (solo analíticas de Seguimiento, tipo 99) -->
                  <div
                    v-if="analitica.type === 99"
                    :class="[
                      'rounded-xl p-2 sm:p-3 flex flex-col gap-1 border',
                      checkAluminioWrong(analitica)
                        ? 'bg-red-50 border-red-200 dark:bg-red-900/20 dark:border-red-700'
                        : 'bg-white border-gray-200 dark:bg-slate-700 dark:border-slate-600'
                    ]"
                  >
                    <span class="text-xs font-medium uppercase tracking-wide text-gray-400">Aluminio</span>
                    <span
                      :class="[
                        'text-xl sm:text-2xl font-bold',
                        checkAluminioWrong(analitica) ? 'text-red-500' : 'text-gray-800 dark:text-white'
                      ]"
                    >
                      {{ analitica.aluminio != null ? analitica.aluminio : '—' }}
                    </span>
                    <div class="flex flex-wrap items-center gap-1">
                      <span class="text-xs text-gray-400">µg/L &nbsp;≤ 200</span>
                      <span
                        :class="[
                          'text-xs font-semibold px-2 py-0.5 rounded-full',
                          analitica.aluminio == null
                            ? 'bg-gray-100 text-gray-400 dark:bg-slate-600 dark:text-gray-400'
                            : checkAluminioWrong(analitica)
                              ? 'bg-red-100 text-red-600 dark:bg-red-900/40 dark:text-red-400'
                              : 'bg-green-100 text-green-600 dark:bg-green-900/40 dark:text-green-400'
                        ]"
                      >
                        {{ analitica.aluminio == null ? 'Sin muestra' : checkAluminioWrong(analitica) ? '⚠ Fuera de rango' : '✓ Correcto' }}
                      </span>
                    </div>
                  </div>
                  <!-- Cloro Total / Cloro Combinado (solo Cataluña) -->
                  <div
                    v-if="esCataluna(analitica)"
                    class="rounded-xl p-2 sm:p-3 flex flex-col gap-1 border bg-amber-50 border-amber-200 dark:bg-amber-900/20 dark:border-amber-700"
                  >
                    <span class="text-xs font-medium uppercase tracking-wide text-amber-600 dark:text-amber-400">Cloro Total</span>
                    <span class="text-xl sm:text-2xl font-bold text-amber-700 dark:text-amber-300">
                      {{ analitica.cloro_total != null ? analitica.cloro_total : '—' }}
                    </span>
                    <span class="text-xs text-amber-500 dark:text-amber-400">mg/l</span>
                  </div>
                  <div
                    v-if="esCataluna(analitica)"
                    :class="[
                      'rounded-xl p-2 sm:p-3 flex flex-col gap-1 border',
                      analitica.cloro_combinado != null && analitica.cloro_combinado < 0
                        ? 'bg-red-50 border-red-200 dark:bg-red-900/20 dark:border-red-700'
                        : 'bg-amber-50 border-amber-200 dark:bg-amber-900/20 dark:border-amber-700'
                    ]"
                  >
                    <span
                      :class="[
                        'text-xs font-medium uppercase tracking-wide',
                        analitica.cloro_combinado != null && analitica.cloro_combinado < 0
                          ? 'text-red-600 dark:text-red-400'
                          : 'text-amber-600 dark:text-amber-400'
                      ]"
                    >Cloro Combinado</span>
                    <span
                      :class="[
                        'text-xl sm:text-2xl font-bold',
                        analitica.cloro_combinado != null && analitica.cloro_combinado < 0
                          ? 'text-red-500 dark:text-red-400'
                          : 'text-amber-700 dark:text-amber-300'
                      ]"
                    >
                      {{ analitica.cloro_combinado != null ? analitica.cloro_combinado : '—' }}
                    </span>
                    <div class="flex flex-wrap items-center gap-1">
                      <span class="text-xs text-gray-400">mg/l</span>
                      <span
                        v-if="analitica.cloro_combinado != null && analitica.cloro_combinado < 0"
                        class="text-xs font-semibold px-2 py-0.5 rounded-full bg-red-100 text-red-600 dark:bg-red-900/40 dark:text-red-400"
                      >⚠ Negativo</span>
                    </div>
                  </div>
                  <!-- Totalizador / Volumen -->
                  <div
                    v-if="analitica.totalizador != null"
                    class="rounded-xl p-3 flex flex-col gap-1 border bg-blue-50 border-blue-200 dark:bg-blue-900/20 dark:border-blue-700"
                  >
                    <span class="text-xs font-medium uppercase tracking-wide text-gray-400">Totalizador</span>
                    <span class="text-2xl font-bold text-blue-600 dark:text-blue-400">
                      {{ analitica.totalizador }} <span class="text-sm font-normal text-gray-400">m³</span>
                    </span>
                    <div v-if="volumenCache[analitica.id] != null" class="border-t border-blue-200 dark:border-blue-700 mt-1 pt-1">
                      <span class="text-xs font-medium uppercase tracking-wide text-gray-400">Volumen consumido</span>
                      <div class="flex items-baseline gap-3 flex-wrap">
                        <span class="text-xl font-bold text-blue-500 dark:text-blue-300">
                          {{ volumenCache[analitica.id].volumen }} <span class="text-sm font-normal text-gray-400">m³</span>
                        </span>
                        <span
                          v-if="volumenCache[analitica.id].m3PerDia != null"
                          class="text-sm font-semibold text-blue-400 dark:text-blue-300 whitespace-nowrap"
                        >
                          · {{ volumenCache[analitica.id].m3PerDia }} m³/día
                        </span>
                      </div>
                    </div>
                    <span v-else class="text-xs text-gray-400 italic">Sin analítica anterior para calcular volumen</span>
                  </div>
                </div>

                <!-- Organolépticos (solo Rutina tipo 29) -->
                <div v-if="analitica.type === 29" class="flex flex-wrap items-center gap-2 mb-4">
                  <span class="text-xs font-semibold uppercase tracking-wide text-gray-400 mr-1">Organolépticos:</span>
                  <span
                    v-for="({ key, label }) in [{ key: 'olor', label: 'Olor' }, { key: 'color', label: 'Color' }, { key: 'sabor', label: 'Sabor' }]"
                    :key="key"
                    :class="[
                      'inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-semibold',
                      checkOrganolepticWrong(analitica[key])
                        ? 'bg-red-100 text-red-600 dark:bg-red-900/40 dark:text-red-400'
                        : 'bg-green-100 text-green-600 dark:bg-green-900/40 dark:text-green-400'
                    ]"
                  >
                    {{ label }}: {{ analitica[key] === ORGANOLEPTIC_CORRECT ? '✓ Correcto' : '⚠ Incorrecto' }}
                  </span>
                </div>

                <!-- Datos secundarios -->
                <div
                  class="flex flex-wrap gap-x-6 gap-y-1 text-sm text-gray-600 dark:text-gray-300 border-t border-gray-200 dark:border-slate-600 pt-3"
                >
                  <span v-if="plantaStore.getPuntosMuestreo.find(p => p.id === analitica.punto_muestreo_fk)?.sn_contador">
                    <span class="font-semibold text-gray-500 dark:text-gray-400">S/N Contador:</span>
                    {{ plantaStore.getPuntosMuestreo.find(p => p.id === analitica.punto_muestreo_fk)?.sn_contador }}
                  </span>
                  <span v-if="analitica.observaciones" class="w-full">
                    <span class="font-semibold text-gray-500 dark:text-gray-400">Observaciones:</span>
                    {{ analitica.observaciones }}
                  </span>
                </div>

              </div>
            </td>
          </tr>
        </template>

        <!-- Empty state -->
        <tr v-if="!loading && filteredAnalitics.length === 0">
          <td :colspan="checkable ? 7 : 6" class="text-center py-8 text-gray-500">
            {{ showOnlyWrongValues ? 'No hay analíticas con valores incorrectos' : 'No se encontraron analíticas con los filtros aplicados' }}
          </td>
        </tr>
      </tbody>
    </table>
  </div>

  <!-- Paginación -->
  <div class="p-3 lg:px-6 border-t border-gray-100 dark:border-slate-800">
    <BaseLevel>
      <BaseButtons>
        <BaseButton
          label="Anterior"
          color="whiteDark"
          small
          :disabled="!pagination.hasPreviousPage || loading"
          @click="previousPage"
        />
        <template v-for="page in pagesList" :key="page">
          <BaseButton
            v-if="page !== '...'"
            :label="page.toString()"
            :color="page === pagination.page ? 'lightDark' : 'whiteDark'"
            small
            :disabled="loading"
            @click="goToPage(page)"
          />
          <span v-else class="px-2 py-1 text-sm">...</span>
        </template>
        <BaseButton
          label="Siguiente"
          color="whiteDark"
          small
          :disabled="!pagination.hasNextPage || loading"
          @click="nextPage"
        />
      </BaseButtons>
      
      <div class="text-sm text-gray-600">
        <div>{{ paginationInfo.from }}-{{ paginationInfo.to }} de {{ paginationInfo.total }}</div>
        <div>Página {{ paginationInfo.currentPage }} de {{ paginationInfo.totalPages }}</div>
      </div>
    </BaseLevel>
    <div v-if="showOnlyWrongValues" class="mt-2 text-sm text-amber-600 dark:text-amber-400">
      Mostrando solo analíticas con valores fuera de rango ({{ paginationInfo.total }} en total)
    </div>
  </div>
</template>

<style scoped>
/* ===== Desktop table ===== */
table {
  @apply min-w-full divide-y divide-gray-200;
}

thead th {
  @apply px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider bg-gray-50 dark:bg-slate-700 dark:text-gray-400;
}

tbody td {
  @apply px-6 py-4 whitespace-nowrap text-sm text-gray-900 dark:text-white;
}

tbody tr:nth-child(even) {
  @apply bg-gray-50 dark:bg-slate-800/50;
}

/* ===== Mobile card layout ===== */
@media (max-width: 767px) {
  table {
    display: block;
    min-width: auto;
  }

  thead {
    display: none;
  }

  tbody {
    display: block;
  }

  tbody tr {
    display: block;
    margin-bottom: 0.5rem;
    border-radius: 0.5rem;
    overflow: hidden;
    @apply border border-gray-200 dark:border-slate-600 bg-white dark:bg-slate-800;
  }

  /* Neutralizar el rayado zebra en móvil */
  tbody tr:nth-child(even) {
    @apply bg-white dark:bg-slate-800;
  }

  tbody td {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 0.5rem 0.75rem;
    white-space: normal;
    @apply border-b border-gray-100 dark:border-slate-700 text-sm text-gray-900 dark:text-white;
  }

  tbody td:last-child {
    border-bottom: none;
  }

  /* Label automático desde el atributo data-label */
  tbody td[data-label]::before {
    content: attr(data-label);
    flex-shrink: 0;
    margin-right: 0.75rem;
    font-size: 0.65rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    @apply text-gray-400 dark:text-gray-500;
  }

  /* Celdas sin label (checkbox, botón expandir) → alinear a la derecha */
  tbody td:not([data-label]) {
    justify-content: flex-end;
    padding: 0.25rem 0.75rem;
  }

  /* Fila expandida — ocupa todo el ancho sin pseudo-label */
  tbody td[colspan] {
    display: block;
    padding: 0;
    border-bottom: none;
  }

  tbody td[colspan]::before {
    content: none;
  }
}

/* ===== Spinner ===== */
.animate-spin {
  animation: spin 1s linear infinite;
}

@keyframes spin {
  from { transform: rotate(0deg); }
  to   { transform: rotate(360deg); }
}
</style>