<script setup>
import { computed } from 'vue'
import { mdiAlertOutline, mdiClose } from '@mdi/js'
import CardBox from '@/components/CardBox.vue'
import CardBoxComponentTitle from '@/components/CardBoxComponentTitle.vue'
import OverlayLayer from '@/components/OverlayLayer.vue'
import BaseButton from '@/components/BaseButton.vue'
import BaseButtons from '@/components/BaseButtons.vue'
import BaseIcon from '@/components/BaseIcon.vue'
import { textoResumenEnvio } from '@/helpers/envioSinac'

const props = defineProps({
  modelValue: Boolean,
  resumen: {
    type: Object,
    default: () => ({})
  }
})

const emit = defineEmits(['update:modelValue', 'confirm', 'cancel'])

const abierto = computed({
  get: () => props.modelValue,
  set: (valor) => emit('update:modelValue', valor)
})

const frase = computed(() => textoResumenEnvio(props.resumen))

const cerrar = () => {
  abierto.value = false
  emit('cancel')
}

const confirmar = () => {
  abierto.value = false
  emit('confirm')
}
</script>

<template>
  <OverlayLayer v-show="abierto" @overlay-click="cerrar">
    <CardBox
      v-show="abierto"
      class="shadow-lg max-h-modal w-11/12 md:w-3/5 lg:w-2/5 xl:w-4/12 z-50"
      is-modal
    >
      <CardBoxComponentTitle title="Qué se va a enviar a SINAC">
        <BaseButton :icon="mdiClose" color="whiteDark" small rounded-full @click.prevent="cerrar" />
      </CardBoxComponentTitle>

      <div class="space-y-4">
        <p class="text-sm text-gray-600 dark:text-gray-300">
          {{ frase }}
        </p>

        <div class="rounded-lg border border-amber-300 bg-amber-50 dark:bg-amber-900/20 dark:border-amber-700 p-3">
          <div class="flex items-start gap-2">
            <BaseIcon :path="mdiAlertOutline" size="20" class="text-amber-600 dark:text-amber-400 shrink-0" />
            <p class="text-sm text-amber-800 dark:text-amber-200">
              Los valores adaptados <strong>no son los medidos</strong>. El fichero XML no puede
              llevar esta marca (el esquema de SINAC no la admite): queda registrada en el
              control SINAC, junto con los valores enviados de cada analítica.
            </p>
          </div>
        </div>

        <dl class="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-sm">
          <div class="flex justify-between border-b border-gray-100 dark:border-gray-700 pb-1">
            <dt class="text-gray-500 dark:text-gray-400">Analíticas en el fichero</dt>
            <dd class="font-semibold text-gray-700 dark:text-gray-200">{{ resumen.total ?? 0 }}</dd>
          </div>
          <div class="flex justify-between border-b border-gray-100 dark:border-gray-700 pb-1">
            <dt class="text-gray-500 dark:text-gray-400">Con datos preparados</dt>
            <dd class="font-semibold text-gray-700 dark:text-gray-200">{{ resumen.preparadas ?? 0 }}</dd>
          </div>
          <div class="flex justify-between border-b border-gray-100 dark:border-gray-700 pb-1">
            <dt class="text-gray-500 dark:text-gray-400">Con valores adaptados</dt>
            <dd class="font-semibold text-amber-700 dark:text-amber-300">{{ resumen.adaptadas ?? 0 }}</dd>
          </div>
          <div class="flex justify-between border-b border-gray-100 dark:border-gray-700 pb-1">
            <dt class="text-gray-500 dark:text-gray-400">Parámetros no comunicados</dt>
            <dd class="font-semibold text-gray-700 dark:text-gray-200">{{ resumen.omitidos ?? 0 }}</dd>
          </div>
          <div class="flex justify-between border-b border-gray-100 dark:border-gray-700 pb-1">
            <dt class="text-gray-500 dark:text-gray-400">Con valores medidos</dt>
            <dd class="font-semibold text-gray-700 dark:text-gray-200">{{ resumen.medidas ?? 0 }}</dd>
          </div>
        </dl>
      </div>

      <template #footer>
        <BaseButtons>
          <BaseButton label="Descargar XML" color="info" @click="confirmar" />
          <BaseButton label="Cancelar" color="info" outline @click="cerrar" />
        </BaseButtons>
      </template>
    </CardBox>
  </OverlayLayer>
</template>
