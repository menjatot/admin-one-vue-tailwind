<script setup>
import { computed, reactive, ref, watch } from 'vue'
import { mdiAlertOutline, mdiCheckCircleOutline, mdiHistory, mdiLockReset, mdiUndoVariant, mdiTrashCanOutline } from '@mdi/js'
import BaseButton from '@/components/BaseButton.vue'
import BaseButtons from '@/components/BaseButtons.vue'
import BaseIcon from '@/components/BaseIcon.vue'
import CardBoxModal from '@/components/CardBoxModal.vue'
import { useNotifications } from '@/composables/useNotifications'
import {
  ETIQUETAS,
  UNIDADES,
  MOTIVOS,
  MOTIVO_DETALLE_MIN,
  ORIGENES,
  PARAMS_NUMERICOS
} from '@/constants/datosSinac'
import { diffDatosSinac, paramsDe, validarPreparacion } from '@/helpers/datosSinac'
import {
  anularPreparacion,
  getEstadoDeriva,
  getHistorialPreparaciones,
  getPreparacionVigente,
  guardarPreparacion,
  marcarListo,
  mensajeDeError,
  reconfirmarPreparacion,
  volverABorrador
} from '@/services/datosSinac'

const props = defineProps({
  modelValue: {
    type: Boolean,
    default: false
  },
  analitica: {
    type: Object,
    default: null
  }
})

const emit = defineEmits(['update:modelValue', 'saved'])

const notificaciones = useNotifications()

const cargando = ref(false)
const guardando = ref(false)
const preparacion = ref(null)
const estadoFila = ref(null)
const historial = ref([])
const verHistorial = ref(false)
const pidiendoAnular = ref(false)
const errores = ref([])

const borrador = reactive({
  motivo_codigo: '',
  motivo_detalle: '',
  observaciones_sinac: '',
  campos_omitidos: [],
  notas_por_campo: {}
})

const valores = reactive({})
const omitidos = reactive({})

const campos = computed(() => (props.analitica ? paramsDe(props.analitica) : []))

const etiquetaEstado = (estado) =>
  ({
    borrador: 'Borrador',
    listo: 'Listo para enviar',
    aprobado: 'Aprobado',
    anulado: 'Anulado'
  })[estado] ?? estado

const colorEstado = computed(() => {
  if (!preparacion.value) return 'bg-gray-100 text-gray-600 dark:bg-slate-700 dark:text-gray-300'
  if (estadoFila.value?.desfasada) return 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300'
  if (preparacion.value.estado === 'listo')
    return 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300'
  if (preparacion.value.estado === 'anulado')
    return 'bg-gray-200 text-gray-500 dark:bg-slate-700 dark:text-gray-400'
  return 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300'
})

const motivoElegido = computed(() => MOTIVOS.find((m) => m.codigo === borrador.motivo_codigo) ?? null)

const exigeDetalle = computed(() => {
  const cambios = campos.value.filter((campo) => {
    if (omitidos[campo]) return false
    const texto = String(valores[campo] ?? '').trim()
    if (!texto) return false
    const medido = props.analitica?.[campo]
    return String(medido ?? '').trim() !== texto
  })
  return motivoElegido.value?.exigeDetalle === true || cambios.length > 1
})

/** Objeto con la forma que esperan `validarPreparacion` y `diffDatosSinac`. */
const borradorParaValidar = () => {
  const datos = {
    motivo_codigo: borrador.motivo_codigo || null,
    motivo_detalle: borrador.motivo_detalle || null,
    observaciones_sinac: borrador.observaciones_sinac || null,
    campos_omitidos: [...campos.value.filter((campo) => omitidos[campo])]
  }
  for (const campo of campos.value) {
    const texto = String(valores[campo] ?? '').trim()
    datos[campo] = omitidos[campo] ? null : texto === '' ? null : texto
  }
  return datos
}

const diff = computed(() => {
  if (!props.analitica) return { total: 0, ajustados: [], omitidos: [], porCampo: {} }
  return diffDatosSinac(borradorParaValidar(), props.analitica)
})

const errorDe = (campo) => errores.value.find((e) => e.campo === campo)?.mensaje ?? null

const numero = (valor) => {
  if (valor === null || valor === undefined || valor === '') return '—'
  const n = Number(valor)
  if (!Number.isFinite(n)) return String(valor)
  return n.toLocaleString('es-ES', { maximumFractionDigits: 6 })
}

const deltaTexto = (delta) => {
  if (delta === null || delta === undefined) return ''
  const signo = delta > 0 ? '+' : '−'
  return `${signo}${Math.abs(delta).toLocaleString('es-ES', { maximumFractionDigits: 6 })}`
}

const limpiar = () => {
  errores.value = []
  pidiendoAnular.value = false
  verHistorial.value = false
  borrador.motivo_codigo = ''
  borrador.motivo_detalle = ''
  borrador.observaciones_sinac = ''
  borrador.campos_omitidos = []
  borrador.notas_por_campo = {}
  for (const campo of Object.keys(valores)) delete valores[campo]
  for (const campo of Object.keys(omitidos)) delete omitidos[campo]
}

const volcarEnFormulario = (fila) => {
  limpiar()
  if (!fila) {
    // Preparación nueva: se parte de lo medido (heredado) y motivo vacío.
    for (const campo of campos.value) valores[campo] = ''
    return
  }
  borrador.motivo_codigo = fila.motivo_codigo ?? ''
  borrador.motivo_detalle = fila.motivo_detalle ?? ''
  borrador.observaciones_sinac = fila.observaciones_sinac ?? ''
  borrador.campos_omitidos = Array.isArray(fila.campos_omitidos) ? [...fila.campos_omitidos] : []
  borrador.notas_por_campo = { ...(fila.notas_por_campo ?? {}) }
  for (const campo of campos.value) {
    omitidos[campo] = borrador.campos_omitidos.includes(campo)
    valores[campo] = fila[campo] ?? ''
  }
}

const cargar = async () => {
  if (!props.analitica?.id) return
  cargando.value = true
  try {
    const [vigente, estados] = await Promise.all([
      getPreparacionVigente(props.analitica.id),
      getEstadoDeriva([props.analitica.id])
    ])
    preparacion.value = vigente
    estadoFila.value = estados[String(props.analitica.id)] ?? null
    volcarEnFormulario(vigente)
  } catch (e) {
    notificaciones.error(mensajeDeError(e), { title: 'No se pudo cargar la preparación' })
  } finally {
    cargando.value = false
  }
}

const refrescarHistorial = async () => {
  if (!props.analitica?.id) return
  try {
    historial.value = await getHistorialPreparaciones(props.analitica.id)
  } catch (e) {
    notificaciones.error(mensajeDeError(e))
  }
}

watch(
  () => [props.modelValue, props.analitica?.id],
  ([abierto]) => {
    if (abierto) {
      volcarEnFormulario(null)
      cargar()
      refrescarHistorial()
    } else {
      limpiar()
      preparacion.value = null
      estadoFila.value = null
      historial.value = []
    }
  },
  { immediate: true }
)

const cerrar = (valor) => emit('update:modelValue', valor)

const datosDelFormulario = () => {
  const datos = borradorParaValidar()
  const notas = {}
  for (const campo of campos.value) {
    const nota = String(borrador.notas_por_campo[campo] ?? '').trim()
    if (nota) notas[campo] = nota
  }
  datos.notas_por_campo = notas
  return datos
}

const guardar = async (estado) => {
  if (!props.analitica?.id) return
  const datos = datosDelFormulario()
  const revision = validarPreparacion(datos, props.analitica)
  if (!revision.ok) {
    errores.value = revision.errores
    notificaciones.warning('Revisa los campos marcados antes de guardar.')
    return
  }
  errores.value = []
  guardando.value = true
  try {
    const fila = await guardarPreparacion({
      analiticaId: props.analitica.id,
      analitica: props.analitica,
      datos,
      estado
    })
    preparacion.value = fila ?? (await getPreparacionVigente(props.analitica.id))
    volcarEnFormulario(preparacion.value)
    await refrescarHistorial()
    await recargarEstado()
    notificaciones.success(
      estado === 'listo'
        ? `Versión ${preparacion.value?.version ?? ''} marcada lista para enviar.`
        : `Versión ${preparacion.value?.version ?? ''} guardada como borrador.`
    )
    emit('saved', preparacion.value)
  } catch (e) {
    errores.value = e?.errores ?? []
    notificaciones.error(mensajeDeError(e), { title: 'No se pudo guardar' })
  } finally {
    guardando.value = false
  }
}

const recargarEstado = async () => {
  if (!props.analitica?.id) return
  const estados = await getEstadoDeriva([props.analitica.id])
  estadoFila.value = estados[String(props.analitica.id)] ?? null
}

const cambiarEstado = async (accion, mensaje) => {
  if (!preparacion.value?.id) return
  guardando.value = true
  try {
    const fila = await accion(preparacion.value.id)
    preparacion.value = fila ?? (await getPreparacionVigente(props.analitica.id))
    await recargarEstado()
    await refrescarHistorial()
    notificaciones.success(mensaje)
    emit('saved', preparacion.value)
  } catch (e) {
    notificaciones.error(mensajeDeError(e), { title: 'No se pudo cambiar el estado' })
  } finally {
    guardando.value = false
  }
}

const marcarComoLista = () =>
  cambiarEstado(marcarListo, 'Preparación lista: ya se puede enviar a SINAC.')

const aBorrador = () =>
  cambiarEstado(volverABorrador, 'La preparación vuelve a borrador: no se enviará hasta marcarla lista.')

const reanudar = async () => {
  if (!preparacion.value?.id) return
  guardando.value = true
  try {
    const fila = await reconfirmarPreparacion(preparacion.value.id)
    preparacion.value = fila ?? (await getPreparacionVigente(props.analitica.id))
    volcarEnFormulario(preparacion.value)
    await recargarEstado()
    await refrescarHistorial()
    notificaciones.success('Preparación reconfirmada con el valor medido actual.')
    emit('saved', preparacion.value)
  } catch (e) {
    notificaciones.error(mensajeDeError(e), { title: 'No se pudo reconfirmar' })
  } finally {
    guardando.value = false
  }
}

const anular = async () => {
  if (!preparacion.value?.id) return
  if (!pidiendoAnular.value) {
    pidiendoAnular.value = true
    return
  }
  guardando.value = true
  try {
    await anularPreparacion(preparacion.value.id, {
      detalle: 'Anulada desde el panel de analíticas'
    })
    preparacion.value = null
    volcarEnFormulario(null)
    await recargarEstado()
    await refrescarHistorial()
    notificaciones.success('Preparación anulada. El original no se ha tocado.')
    emit('saved', null)
  } catch (e) {
    notificaciones.error(mensajeDeError(e), { title: 'No se pudo anular' })
  } finally {
    guardando.value = false
    pidiendoAnular.value = false
  }
}
</script>

<template>
  <CardBoxModal
    :model-value="modelValue"
    title="Datos para SINAC"
    modal-size="xl"
    has-cancel
    no-button
    @update:model-value="cerrar"
  >
    <div v-if="!analitica" class="py-8 text-center text-sm text-gray-500">Sin analítica seleccionada.</div>

    <div v-else class="space-y-4">
      <!-- Marca obligatoria: estos datos no son el resultado real -->
      <div class="flex gap-3 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2.5 dark:border-amber-500/40 dark:bg-amber-500/10">
        <BaseIcon :path="mdiAlertOutline" class="h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
        <div class="text-xs leading-relaxed text-amber-900 dark:text-amber-200">
          <p class="font-semibold uppercase tracking-wide">Datos no reales</p>
          <p>
            Esta capa decide qué se comunica a SINAC, no lo que se midió. El resultado original
            <strong>no se modifica</strong>: se guarda una copia congelada y cada cambio queda
            atribuido a su autor. El PDF y el Excel saldrán marcados como adaptados.
          </p>
        </div>
      </div>

      <!-- Cabecera de estado -->
      <div class="flex flex-wrap items-center gap-2">
        <span class="rounded-full px-2.5 py-1 text-xs font-semibold" :class="colorEstado">
          {{ preparacion ? etiquetaEstado(preparacion.estado) : 'Sin preparar' }}
        </span>
        <span v-if="preparacion" class="text-xs text-gray-500 dark:text-gray-400">
          v{{ preparacion.version }} · {{ preparacion.autor_nombre || preparacion.autor_email || 'sin autor' }}
          · {{ new Date(preparacion.creado_en).toLocaleString('es-ES') }}
        </span>
        <span v-if="estadoFila?.num_omitidos" class="text-xs text-gray-500 dark:text-gray-400">
          · {{ estadoFila.num_omitidos }} no comunicado(s)
        </span>
        <button
          v-if="historial.length"
          type="button"
          class="ml-auto inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:underline dark:text-blue-400"
          @click="verHistorial = !verHistorial"
        >
          <BaseIcon :path="mdiHistory" class="h-4 w-4" />
          Historial ({{ historial.length }})
        </button>
      </div>

      <!-- Deriva: el original cambió después de preparar -->
      <div
        v-if="estadoFila?.desfasada"
        class="flex flex-wrap items-center gap-3 rounded-xl border border-red-300 bg-red-50 px-3 py-2.5 text-xs text-red-800 dark:border-red-500/40 dark:bg-red-500/10 dark:text-red-200"
      >
        <BaseIcon :path="mdiLockReset" class="h-5 w-5 shrink-0" />
        <p class="min-w-0 flex-1">
          <strong>Desfasada:</strong> el resultado original cambió después de preparar
          ({{ estadoFila.obsoleto_motivo || 'el medido cambió' }}). No se envía así.
        </p>
        <BaseButton
          v-if="preparacion && preparacion.estado !== 'anulado'"
          label="Reconfirmar"
          color="danger"
          small
          :disabled="guardando"
          @click="reanudar"
        />
      </div>

      <!-- Historial -->
      <div v-if="verHistorial" class="rounded-xl border border-gray-200 dark:border-slate-600">
        <ul class="divide-y divide-gray-200 dark:divide-slate-600">
          <li
            v-for="fila in historial"
            :key="fila.id"
            class="flex flex-wrap items-center gap-2 px-3 py-2 text-xs text-gray-600 dark:text-gray-300"
          >
            <span class="font-semibold">v{{ fila.version }}</span>
            <span class="rounded px-1.5 py-0.5 text-[11px]" :class="fila.vigente ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300' : 'bg-gray-100 dark:bg-slate-700'">
              {{ fila.vigente ? 'vigente' : 'sustituida' }}
            </span>
            <span>{{ etiquetaEstado(fila.estado) }}</span>
            <span class="truncate">{{ fila.autor_email }}</span>
            <span class="ml-auto whitespace-nowrap">{{ new Date(fila.creado_en).toLocaleString('es-ES') }}</span>
          </li>
        </ul>
      </div>

      <div v-if="cargando" class="py-6 text-center text-sm text-gray-500">
        <BaseIcon :path="mdiHistory" class="mx-auto h-5 w-5 animate-spin" />
      </div>

      <template v-else>
        <!-- Tabla de parámetros -->
        <div class="overflow-x-auto">
          <table class="w-full text-sm">
            <thead>
              <tr class="text-[11px] uppercase tracking-wider text-gray-400 dark:text-gray-500">
                <th class="py-1 pr-2 text-left font-semibold">Parámetro</th>
                <th class="px-2 py-1 text-right font-semibold">Medido</th>
                <th class="px-2 py-1 text-left font-semibold">A enviar</th>
                <th class="px-2 py-1 text-right font-semibold">Δ</th>
                <th class="px-2 py-1 text-center font-semibold">No comunicar</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-100 dark:divide-slate-700">
              <tr v-for="campo in campos" :key="campo" class="align-top">
                <td class="py-2 pr-2">
                  <span class="font-medium text-gray-800 dark:text-white">{{ ETIQUETAS[campo] }}</span>
                  <span v-if="UNIDADES[campo]" class="ml-1 text-xs text-gray-400">{{ UNIDADES[campo] }}</span>
                  <input
                    v-model="borrador.notas_por_campo[campo]"
                    type="text"
                    maxlength="200"
                    placeholder="Nota del ajuste (opcional)"
                    class="mt-1 w-full rounded border border-gray-200 bg-transparent px-2 py-1 text-xs dark:border-slate-600 dark:text-gray-200"
                  />
                </td>
                <td class="whitespace-nowrap px-2 py-2 text-right tabular-nums text-gray-500 dark:text-gray-400">
                  {{ numero(analitica[campo]) }}
                </td>
                <td class="px-2 py-2">
                  <input
                    v-model="valores[campo]"
                    type="text"
                    :inputmode="PARAMS_NUMERICOS.includes(campo) ? 'decimal' : 'numeric'"
                    :placeholder="numero(analitica[campo])"
                    :disabled="omitidos[campo]"
                    :class="[
                      'w-24 rounded border px-2 py-1 text-right tabular-nums dark:bg-slate-800 dark:text-white',
                      errorDe(campo)
                        ? 'border-red-500'
                        : omitidos[campo]
                          ? 'border-gray-200 bg-gray-100 text-gray-400 dark:border-slate-600 dark:bg-slate-700'
                          : 'border-gray-300 dark:border-slate-600'
                    ]"
                  />
                  <p v-if="errorDe(campo)" class="mt-1 text-[11px] text-red-600 dark:text-red-400">
                    {{ errorDe(campo) }}
                  </p>
                </td>
                <td class="whitespace-nowrap px-2 py-2 text-right text-xs tabular-nums">
                  <span
                    v-if="diff.porCampo[campo]"
                    class="rounded bg-amber-100 px-1.5 py-0.5 font-semibold text-amber-800 dark:bg-amber-900/40 dark:text-amber-300"
                  >
                    {{ deltaTexto(diff.porCampo[campo].delta) }}
                  </span>
                  <span v-else-if="omitidos[campo]" class="text-gray-400">—</span>
                  <span v-else class="text-gray-300 dark:text-gray-600">=</span>
                </td>
                <td class="px-2 py-2 text-center">
                  <input
                    v-model="omitidos[campo]"
                    type="checkbox"
                    class="h-4 w-4 rounded border-gray-300 text-amber-600 focus:ring-amber-500"
                    @change="omitidos[campo] ? (valores[campo] = '') : null"
                  />
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <!-- Motivo y observaciones -->
        <div class="grid gap-3 sm:grid-cols-2">
          <label class="block">
            <span class="text-xs font-semibold text-gray-600 dark:text-gray-300">Motivo del ajuste *</span>
            <select
              v-model="borrador.motivo_codigo"
              :class="[
                'mt-1 w-full rounded border px-2 py-1.5 text-sm dark:bg-slate-800 dark:text-white',
                errorDe('motivo_codigo') ? 'border-red-500' : 'border-gray-300 dark:border-slate-600'
              ]"
            >
              <option value="">— Elegir motivo —</option>
              <option v-for="motivo in MOTIVOS" :key="motivo.codigo" :value="motivo.codigo">
                {{ motivo.etiqueta }}
              </option>
            </select>
            <p v-if="errorDe('motivo_codigo')" class="mt-1 text-[11px] text-red-600 dark:text-red-400">
              {{ errorDe('motivo_codigo') }}
            </p>
          </label>

          <label class="block">
            <span class="text-xs font-semibold text-gray-600 dark:text-gray-300">
              Nota interna del ajuste
              <span class="font-normal text-gray-400">(no se envía a SINAC)</span>
            </span>
            <textarea
              v-model="borrador.observaciones_sinac"
              rows="2"
              maxlength="500"
              placeholder="Para quien revise la versión después; no viaja en el XML"
              class="mt-1 w-full rounded border border-gray-300 px-2 py-1.5 text-sm dark:border-slate-600 dark:bg-slate-800 dark:text-white"
            />
          </label>

          <label class="block sm:col-span-2">
            <span class="text-xs font-semibold text-gray-600 dark:text-gray-300">
              Detalle del motivo
              <span v-if="exigeDetalle" class="font-normal text-gray-400">
                (obligatorio, mínimo {{ MOTIVO_DETALLE_MIN }} caracteres)
              </span>
            </span>
            <textarea
              v-model="borrador.motivo_detalle"
              rows="2"
              maxlength="500"
              :class="[
                'mt-1 w-full rounded border px-2 py-1.5 text-sm dark:bg-slate-800 dark:text-white',
                errorDe('motivo_detalle') ? 'border-red-500' : 'border-gray-300 dark:border-slate-600'
              ]"
            />
            <p v-if="errorDe('motivo_detalle')" class="mt-1 text-[11px] text-red-600 dark:text-red-400">
              {{ errorDe('motivo_detalle') }}
            </p>
          </label>
        </div>

        <!-- Resumen -->
        <div class="flex flex-wrap items-center gap-3 rounded-xl bg-gray-50 px-3 py-2 text-xs text-gray-600 dark:bg-slate-800/60 dark:text-gray-300">
          <span class="font-semibold text-gray-700 dark:text-gray-200">Resumen</span>
          <span v-if="diff.total === 0">Se comunicará lo medido, sin cambios.</span>
          <template v-else>
            <span v-if="diff.ajustados.length">
              <strong class="text-amber-700 dark:text-amber-400">{{ diff.ajustados.length }}</strong>
              adaptado(s): {{ diff.ajustados.map((e) => ETIQUETAS[e.campo]).join(', ') }}
            </span>
            <span v-if="diff.omitidos.length">
              <strong class="text-gray-700 dark:text-gray-200">{{ diff.omitidos.length }}</strong>
              no comunicado(s): {{ diff.omitidos.map((c) => ETIQUETAS[c]).join(', ') }}
            </span>
          </template>
        </div>

        <p v-if="errorDe('general')" class="text-xs text-red-600 dark:text-red-400">{{ errorDe('general') }}</p>

        <!-- Acciones -->
        <div class="flex flex-wrap items-center gap-2 border-t border-gray-200 pt-3 dark:border-slate-600">
          <BaseButton
            :label="preparacion && preparacion.estado !== 'anulado' ? 'Guardar nueva versión' : 'Guardar borrador'"
            color="info"
            :disabled="guardando"
            @click="guardar('borrador')"
          />
          <BaseButton
            label="Guardar y marcar listo"
            color="success"
            :icon="mdiCheckCircleOutline"
            :disabled="guardando"
            @click="guardar('listo')"
          />

          <span class="mx-1 hidden h-6 w-px bg-gray-200 dark:bg-slate-600 sm:block" />

          <BaseButton
            v-if="preparacion?.estado === 'borrador'"
            label="Marcar listo"
            color="success"
            outline
            :icon="mdiCheckCircleOutline"
            :disabled="guardando"
            @click="marcarComoLista"
          />
          <BaseButton
            v-if="preparacion?.estado === 'listo'"
            label="Volver a borrador"
            color="whiteDark"
            :icon="mdiUndoVariant"
            :disabled="guardando"
            @click="aBorrador"
          />
          <BaseButton
            v-if="preparacion && preparacion.estado !== 'anulado'"
            :label="pidiendoAnular ? 'Confirmar anulación' : 'Anular'"
            color="danger"
            :icon="mdiTrashCanOutline"
            :disabled="guardando"
            outline
            @click="anular"
          />
          <button
            v-if="pidiendoAnular"
            type="button"
            class="text-xs text-gray-500 underline dark:text-gray-400"
            @click="pidiendoAnular = false"
          >
            Cancelar
          </button>

          <span v-if="pidiendoAnular" class="text-xs text-red-600 dark:text-red-400">
            Se conserva en el historial pero deja de enviarse.
          </span>
        </div>
      </template>
    </div>
  </CardBoxModal>
</template>
