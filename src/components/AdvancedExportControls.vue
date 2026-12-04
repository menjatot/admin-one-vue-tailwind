<script setup>
import { defineProps, toRefs, ref } from 'vue';
import BaseIcon from '@/components/BaseIcon.vue';
import { mdiPrinter, mdiFileExcel, mdiLoading } from '@mdi/js';
import { usePlantasStore } from '@/stores/plantas';
import * as XLSX from 'xlsx';
import { useNotifications } from '@/composables/useNotifications'
import { useRevisionIncorrectas } from '@/composables/useRevisionIncorrectas'
import RevisionIncorrectasModal from './RevisionIncorrectasModal.vue'
import { filtrarExcluidas } from '@/helpers/revisionExport'
import { CATALUNA_COMUNIDAD_ID } from '@/constants/comunidades'
import { getPreparacionesPorAnalitica } from '@/services/datosSinac'
import { prepararEnvioSinac } from '@/helpers/envioSinac'
import { hojaTrazabilidadSinac } from '@/helpers/trazabilidadSinac'

const props = defineProps({
  selectedRows: {
    type: Array,
    default: () => []
  },
  allAnaliticasForDateRange: {
    type: Array,
    default: () => []
  },
  fileNameBase: { // Aunque no se usa para el nombre de archivo, puede ser útil para el título del HTML
    type: String,
    default: 'Informe_Analiticas'
  },
  logoUrl: {
    type: String,
    default: 'https://www.aqlara.com/wp-content/uploads/2022/01/Logo-aclara-300x126-v2.jpg' // Ajusta esta ruta si es necesario
  },
  companyName: {
    type: String,
    default: 'AQLARA Ciclo Integral del Agua'
  },
  enableHtmlPrint: { // Prop para mantener la consistencia, aunque ahora será la única función
    type: Boolean,
    default: true
  },
  selectedZona: {
    type: [Number, null],
    default: null
  },
  onBeforeExport: {
    type: Function,
    default: null
  },
  onEditAnalitica: {
    type: Function,
    default: null
  }
});

const { selectedRows, allAnaliticasForDateRange, fileNameBase, logoUrl, companyName, selectedZona } = toRefs(props);
const plantasStore = usePlantasStore();
const exporting = ref(false)

// Revisión previa de analíticas incorrectas antes de exportar (XML/PDF/Excel)
const { getIncorrectas } = useRevisionIncorrectas()
const revisionAbierta = ref(false)
const revisionIncorrectas = ref([])
const revisionPendiente = ref(null)

const confirmarRevision = async (payload = {}) => {
  const pend = revisionPendiente.value
  revisionAbierta.value = false
  revisionIncorrectas.value = []
  revisionPendiente.value = null
  if (!pend) return
  // La ventana de impresión se abre dentro de reanudar(), de forma síncrona con
  // el click de este botón (la pestaña "Generando informe..." ya se cerró al
  // abrir la revisión).
  await pend.reanudar(payload?.excluidas ?? [])
}

const cancelarRevision = () => {
  revisionAbierta.value = false
  revisionIncorrectas.value = []
  revisionPendiente.value = null
}

// Edición directa desde la pantalla de revisión: delega en el contenedor
const editarIncorrecta = (analitica) => {
  if (props.onEditAnalitica) props.onEditAnalitica(analitica)
}

const groupByZona = ref(false)

const getZonaNombre = (zonaId) => {
  if (!zonaId) return '';
  const zona = plantasStore.getZonas.find(z => z.id === zonaId);
  return zona ? zona.name : '';
};

// Resuelve la zona de abastecimiento de una analítica (id + nombre). Usa la zona
// embebida del punto de muestreo si viene del servidor, con fallback al store.
const getZonaInfoFromAnalitica = (a) => {
  if (a.zona_name) return { id: a.zona_id ?? null, name: a.zona_name };
  const zonaFk =
    a.punto_muestreo?.zona_fk ??
    plantasStore.getPuntosMuestreo.find(p => p.id === a.punto_muestreo_fk)?.zona_fk;
  if (!zonaFk) return { id: null, name: 'Sin zona' };
  const zona = plantasStore.getZonas.find(z => z.id === zonaFk);
  return { id: zona?.id ?? null, name: zona?.name ?? 'Sin zona' };
};

// Resuelve la comunidad autónoma de una analítica (punto -> zona.com_autonoma_fk),
// con fallback al store. Usado para decidir las columnas específicas de Cataluña.
const getComunidadFromAnalitica = (a) => {
  if (a.comunidad_id) return a.comunidad_id;
  const zonaFk =
    a.punto_muestreo?.zona_fk ??
    plantasStore.getPuntosMuestreo.find(p => p.id === a.punto_muestreo_fk)?.zona_fk;
  if (!zonaFk) return null;
  const zona = plantasStore.getZonas.find(z => z.id === zonaFk);
  return zona?.com_autonoma_fk ?? null;
};

// --- Funciones auxiliares de formato ---
const getPuntoMuestreoNombre = (id) => plantasStore.getPuntosMuestreo.find(p => p.id === id)?.name || 'N/A';
// Coordenadas del punto de muestreo (lat, lon con 6 decimales ≈ 0,1 m)
const getCoordenadas = (analitica) => {
  const punto = plantasStore.getPuntosMuestreo.find(p => p.id === analitica?.punto_muestreo_fk);
  const pos = analitica?.punto_muestreo?.posicion ?? punto?.posicion;
  if (!pos || pos.lat == null || pos.lon == null) return '';
  return `${Number(pos.lat).toFixed(6)}, ${Number(pos.lon).toFixed(6)}`;
};
const getOperarioNombre = (analitica) => {
  // Primero intentar usar los datos ya cargados desde el servidor (personal.name)
  if (analitica?.personal?.name) return analitica.personal.name;
  // Fallback: buscar en el store de operarios
  return plantasStore.getOperarios.find(o => o.id === analitica?.personal_fk)?.name || 'N/A';
};
const getTipoAnaliticaNombre = (id) => {
  if (id === 28) return 'Operacional';
  if (id === 29) return 'Rutina';
  if (id === 99) return 'Seguimiento';
  return 'N/A';
};
const formatDateForDisplay = (dateString) => {
  if (!dateString) return '';
  const date = new Date(dateString);
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const year = date.getFullYear();
  return `${day}/${month}/${year}`;
};
const formatOrganoleptico = (value) => {
  if (value === 1) return 'Conforme';
  if (value === 0) return 'No Conforme';
  return '';
};
// --- Fin de funciones auxiliares ---

// --- Cálculo de volumen y m³/día ---
const getPrevAnalitica = (analitica) => {
  if (analitica.totalizador == null) return null
  return allAnaliticasForDateRange.value
    .filter(a =>
      a.punto_muestreo_fk === analitica.punto_muestreo_fk &&
      a.totalizador != null &&
      a.id !== analitica.id &&
      new Date(a.fecha) <= new Date(analitica.fecha)
    )
    .sort((a, b) => new Date(b.fecha) - new Date(a.fecha))[0] ?? null
}
const getVolumen = (analitica) => {
  const prev = getPrevAnalitica(analitica)
  return prev != null ? analitica.totalizador - prev.totalizador : null
}
const getM3PerDia = (analitica) => {
  const prev = getPrevAnalitica(analitica)
  if (prev == null) return null
  const volumen = analitica.totalizador - prev.totalizador
  const dias = Math.round((new Date(analitica.fecha) - new Date(prev.fecha)) / (1000 * 60 * 60 * 24))
  return dias > 0 ? Math.round((volumen / dias) * 100) / 100 : null
}

const { warning: notifyWarning, error: notifyError } = useNotifications()

const getAnaliticasParaExportar = (excluidas = []) => {
  // Exclusiones marcadas en la revisión previa: no entran en el fichero exportado
  const seleccion = filtrarExcluidas(selectedRows.value, excluidas)

  if (seleccion.length === 0) {
    const hayExclusiones = (excluidas || []).length > 0
    notifyWarning(
      hayExclusiones
        ? 'Has excluido todas las analíticas de la selección: no queda ninguna para exportar.'
        : 'Selecciona al menos una analitica para exportar.',
      { title: hayExclusiones ? 'Nada que exportar' : 'Seleccion requerida' }
    )
    return null;
  }

  // Exportar solo las analíticas seleccionadas (marcadas con checkbox), no todas las filtradas
  let minDate = seleccion[0].fecha;
  let maxDate = seleccion[0].fecha;
  seleccion.forEach(row => {
    if (row.fecha < minDate) minDate = row.fecha;
    if (row.fecha > maxDate) maxDate = row.fecha;
  });

  return { analiticas: [...seleccion], minDate, maxDate };
};

// Banda obligatoria en PDF/Excel cuando el documento lleva datos preparados:
// quien lo lea tiene que saber, sin buscarlo, que no son los valores medidos.
const BANDA_SINAC = 'DOCUMENTO CON DATOS ADAPTADOS PARA SINAC — no reflejan los valores medidos';

// Sustituye los valores medidos por los preparados ANTES de pintar el informe,
// para que PDF y Excel enseñen exactamente lo mismo que se manda en el XML.
// Devuelve null si hay que abortar (preparación desfasada o error de lectura).
const conDatosPreparados = async (analiticas) => {
  let indice
  try {
    indice = await getPreparacionesPorAnalitica(analiticas.map((a) => a.id))
  } catch (e) {
    notifyError(
      'No se han podido leer los datos preparados para SINAC. Se ha cancelado la exportación para no generar un informe con valores a medias.',
      { title: 'Datos preparados no disponibles', life: 8000 }
    )
    return null
  }

  const envio = prepararEnvioSinac(analiticas, indice)
  if (envio.bloqueadas.length > 0) {
    const nombres = envio.bloqueadas.map((b) => b.nombre ?? b.id).join(', ')
    notifyError(
      `Estas analíticas tienen una preparación hecha sobre valores que ya han cambiado: ${nombres}. Revísalas en el panel de preparación antes de exportar.`,
      { title: 'Preparación desfasada', life: 10000 }
    )
    return null
  }

  return envio
};

// ...existing code...

const handlePrintHTML = async (saltarRevision = false, excluidas = []) => {
  // La selección se resuelve ANTES de abrir la ventana —es síncrono, no se pierde
  // la activación del click— para no abrir una pestaña en balde si no queda nada
  // que exportar (p. ej. se excluyeron todas las filas en la revisión).
  const exportData = getAnaliticasParaExportar(excluidas)
  if (!exportData) return

  // La ventana se abre DE FORMA SÍNCRONA dentro del click: si se hace después de
  // un await (la carga previa de datos tarda varios segundos), el navegador pierde
  // la "activación transitoria" del usuario, bloquea window.open como popup
  // emergente y no se abre nada.
  const printWindow = window.open('', '_blank')
  if (!printWindow) {
    notifyWarning(
      'El navegador ha bloqueado la ventana de impresión. Permite las ventanas emergentes (pop-ups) de esta aplicación e inténtalo de nuevo.',
      { title: 'Ventana bloqueada', life: 8000 }
    )
    return
  }
  printWindow.document.write(
    '<!doctype html><html><head><title>Generando informe...</title></head>' +
    '<body style="font-family: Arial, sans-serif; margin: 20px;">Generando informe...</body></html>'
  )
  printWindow.document.close()

  exporting.value = true
  try {
    let { analiticas, minDate, maxDate } = exportData;

    // Antes de nada: el informe se pinta con los valores que se van a comunicar,
    // no con los medidos. Así la revisión de incorrectas también juzga lo que sale.
    const envioSinac = await conDatosPreparados(analiticas)
    if (!envioSinac) {
      if (printWindow && !printWindow.closed) printWindow.close()
      return
    }
    analiticas = envioSinac.filas
    const hayDatosAdaptados = envioSinac.hayAdaptados
    exportData.analiticas = analiticas

    // Revisión previa: pantalla de incorrectas para poder corregirlas antes de exportar
    if (saltarRevision !== true) {
      const incorrectas = await getIncorrectas(exportData.analiticas)
      if (incorrectas.length > 0) {
        // La ventana se abrió para no perder la activación del click, pero el
        // modal vive en ESTA pestaña: si se deja abierta, el usuario se queda
        // mirando la pestaña "Generando informe..." y el proceso parece parado.
        // Se cierra y, al confirmar, se abrirá otra de forma síncrona con el
        // click del botón del modal.
        if (printWindow && !printWindow.closed) printWindow.close()
        window.focus()
        revisionPendiente.value = {
          tipo: 'print',
          reanudar: (idsExcluidos) => handlePrintHTML(true, idsExcluidos)
        }
        revisionIncorrectas.value = incorrectas
        revisionAbierta.value = true
        return
      }
    }

    // Cargar el rango completo (volumen/consumo) solo tras confirmar la revisión
    if (props.onBeforeExport) {
      await props.onBeforeExport()
    }

  analiticas = [...analiticas].sort((a, b) => {
    if (a.punto_muestreo_fk !== b.punto_muestreo_fk) {
      return a.punto_muestreo_fk - b.punto_muestreo_fk;
    }
    return new Date(a.fecha) - new Date(b.fecha);
  });

  let tituloInforme = `Informe de Analíticas (${formatDateForDisplay(minDate)} - ${formatDateForDisplay(maxDate)})`;
  if (selectedZona.value) {
    const nombreZona = getZonaNombre(selectedZona.value);
    if (nombreZona) {
      tituloInforme = `Informe de Analíticas - ${nombreZona} (${formatDateForDisplay(minDate)} - ${formatDateForDisplay(maxDate)})`;
    }
  }

  // Definición centralizada de columnas
  const hasCataluna = analiticas.some(a => getComunidadFromAnalitica(a) === CATALUNA_COMUNIDAD_ID)
  const hasAluminio = analiticas.some(a => a.aluminio != null)

  const columns = [
    { label: 'Fecha',              value: a => formatDateForDisplay(a.fecha) },
    { label: 'Punto de Muestreo',  value: a => getPuntoMuestreoNombre(a.punto_muestreo_fk) },
    { label: 'Zona de Abastecimiento', value: a => getZonaInfoFromAnalitica(a).name },
    { label: 'Tipo de Analítica',  value: a => getTipoAnaliticaNombre(a.type), defaultHidden: true },
    { label: 'Operario',           value: a => getOperarioNombre(a) },
    { label: 'Código SINAC',       value: a => a.punto_muestreo_fk },
    { label: 'Coordenadas',        value: a => getCoordenadas(a) },
    { label: 'Cloro (mg/l)',       value: a => a.cloro != null ? a.cloro : '' },
    { label: 'pH',                 value: a => a.ph != null ? a.ph : '' },
    { label: 'Turbidez (NTU)',     value: a => a.turbidez != null ? a.turbidez : '' },
    ...(hasAluminio ? [
      { label: 'Aluminio (µg/L)',  value: a => a.aluminio != null ? a.aluminio : '' }
    ] : []),
    { label: 'Olor',               value: a => formatOrganoleptico(a.olor) },
    { label: 'Sabor',              value: a => formatOrganoleptico(a.sabor) },
    { label: 'Color',              value: a => formatOrganoleptico(a.color) },
    ...(hasCataluna ? [
      { label: 'Cloro Total (mg/l)',     value: a => a.cloro_total != null ? a.cloro_total : '' },
      { label: 'Cloro Combinado (mg/l)', value: a => a.cloro_combinado != null ? a.cloro_combinado : '' }
    ] : []),
    { label: 'Totalizador (m³)',   value: a => a.totalizador != null ? a.totalizador : '' },
    { label: 'Volumen (m³)',       value: a => getVolumen(a) != null ? getVolumen(a) : '' },
    { label: 'Consumo (m³/día)',   value: a => getM3PerDia(a) != null ? getM3PerDia(a) : '' },
    { label: 'Observaciones',      value: a => a.observaciones ?? '' }
  ]

  // Pre-computar todos los valores de celda + metadata de zona para el JS del HTML
  const serializedData = analiticas.map(a => {
    const zona = getZonaInfoFromAnalitica(a)
    return {
      zona_id: zona.id,
      zona_name: zona.name,
      punto_muestreo_fk: a.punto_muestreo_fk,
      fecha: a.fecha,
      cells: columns.map(col => String(col.value(a) ?? ''))
    }
  })

  const columnSelectorHtml = columns.map((col, i) =>
    `<label class="col-check-label"><input type="checkbox" ${col.defaultHidden ? '' : 'checked'} onchange="toggleColumn(${i}, this.checked)" />${col.label}</label>`
  ).join('')

  // Índices de columnas visibles inicialmente (excluye las ocultas por defecto)
  const initialVisibleCols = columns.map((_, i) => i).filter(i => !columns[i].defaultHidden)

  const htmlContent = `
    <html>
      <head>
        <title>${fileNameBase.value} - ${companyName.value}</title>
        <style>
          body { font-family: Arial, sans-serif; margin: 20px; }
          .page-header { display: flex; align-items: center; justify-content: space-between; margin-bottom: 20px; padding-bottom: 10px; border-bottom: 2px solid #00447C; }
          .logo-container { flex-shrink: 0; }
          .logo { max-height: 60px; }
          .header-text { text-align: right; flex-grow: 1; }
          .company-name-html { font-size: 20px; font-weight: bold; color: #00447C; margin-bottom: 5px; }
          .report-title-html { font-size: 16px; }
          .banda-sinac { margin: 0 0 16px; padding: 10px 14px; background: #fff4e5; border: 2px solid #b45309; color: #7c2d12; font-weight: bold; font-size: 13px; text-align: center; letter-spacing: 0.02em; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
          table { width: 100%; border-collapse: collapse; margin-top: 20px; font-size: 10px; }
          th, td { border: 1px solid #ddd; padding: 6px; text-align: left; }
          th { background-color: #00447C; color: white; }
          th.sortable { cursor: pointer; user-select: none; }
          th.sortable:hover { background-color: #003060; }
          tr.grupo-nuevo td { border-top: 2px solid #00447C; }
          tr.zone-header-row td { background: #dce8f4; font-weight: bold; color: #00447C; font-size: 11px; border-top: 3px solid #00447C; border-bottom: 1px solid #9ab8d8; letter-spacing: 0.02em; }
          .controls-panel { margin: 14px 0 4px; padding: 10px 14px; background: #f0f4f8; border: 1px solid #c0cfe0; border-radius: 6px; display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; }
          .controls-panel strong { color: #00447C; font-size: 13px; }
          .controls-divider { align-self: stretch; width: 1px; background: #aac4e0; margin: 0 4px; }
          .col-check-label { display: inline-flex; align-items: center; gap: 4px; font-size: 12px; cursor: pointer; user-select: none; }
          .col-check-label input { cursor: pointer; }
          .group-check-label { display: inline-flex; align-items: center; gap: 5px; font-size: 12px; font-weight: 600; color: #00447C; cursor: pointer; user-select: none; }
          .print-btn { margin-top: 16px; padding: 8px 22px; background: #00447C; color: white; border: none; border-radius: 4px; cursor: pointer; font-size: 14px; }
          .print-btn:hover { background: #003060; }
          @page { size: A4 landscape; margin: 0.8cm; }
          @media print {
            body { margin: 0; }
            .no-print { display: none; }
            .page-header { justify-content: flex-start; }
            .header-text { text-align: center; margin-left: 20px; }
            table { font-size: 8px; }
            th, td { padding: 4px; }
          }
        </style>
      </head>
      <body>
        <div class="page-header">
          <div class="logo-container">
            ${logoUrl.value ? `<img src="${logoUrl.value}" alt="Logo" class="logo"/>` : ''}
          </div>
          <div class="header-text">
            <div class="company-name-html">${companyName.value}</div>
            <div class="report-title-html">${tituloInforme}</div>
          </div>
        </div>

        ${hayDatosAdaptados ? `<div class="banda-sinac">${BANDA_SINAC}</div>` : ''}

        <div class="no-print controls-panel">
          <label class="group-check-label">
            <input type="checkbox" ${groupByZona.value ? 'checked' : ''} onchange="toggleGroupByZona(this.checked)" />
            &#128205; Agrupar por zona de abastecimiento
          </label>
          <div class="controls-divider"></div>
          <strong>Columnas:</strong>
          ${columnSelectorHtml}
        </div>

        <table>
          <thead><tr></tr></thead>
          <tbody></tbody>
        </table>
        <button class="no-print print-btn" onclick="window.print()">Imprimir</button>

        <script>
          var REPORT_DATA = ${JSON.stringify(serializedData)};
          var COLUMN_LABELS = ${JSON.stringify(columns.map(c => c.label))};
          var visibleCols = ${JSON.stringify(initialVisibleCols)};
          var groupByZona = ${groupByZona.value};
          var sortCol = -1;
          var sortAsc = true;

          function renderHeader() {
            var tr = document.querySelector('thead tr');
            tr.innerHTML = visibleCols
              .map(function(i) {
                var arrow = '';
                if (sortCol === i) {
                  arrow = sortAsc ? ' \u2191' : ' \u2193';
                }
                return '<th class="sortable" data-col="' + i + '">' + COLUMN_LABELS[i] + arrow + '</th>';
              })
              .join('');
            document.querySelectorAll('thead th.sortable').forEach(function(th) {
              th.style.cursor = 'pointer';
              th.style.userSelect = 'none';
              th.addEventListener('click', function() { handleSort(Number(th.dataset.col)); });
            });
          }

          function handleSort(colIndex) {
            if (sortCol === colIndex) {
              sortAsc = !sortAsc;
            } else {
              sortCol = colIndex;
              sortAsc = true;
            }
            renderBody();
            renderHeader();
          }

          function sortValue(row, colIdx) {
            var v = row.cells[colIdx];
            if (v === '' || v == null) return -Infinity;
            if (colIdx === 0) return new Date(row.fecha).getTime();
            var n = parseFloat(v);
            if (!isNaN(n) && v.indexOf('/') === -1) return n;
            return v;
          }

          function renderBody() {
            var sorted = REPORT_DATA.slice().sort(function(a, b) {
              if (groupByZona) {
                var zc = (a.zona_name || '').localeCompare(b.zona_name || '', 'es');
                if (zc !== 0) return zc;
              }
              if (sortCol >= 0) {
                var av = sortValue(a, sortCol);
                var bv = sortValue(b, sortCol);
                if (av !== bv) {
                  if (typeof av === 'number' && typeof bv === 'number') return sortAsc ? av - bv : bv - av;
                  var sc = String(av).localeCompare(String(bv), 'es', { numeric: true });
                  return sortAsc ? sc : -sc;
                }
              }
              if (a.punto_muestreo_fk !== b.punto_muestreo_fk) return a.punto_muestreo_fk - b.punto_muestreo_fk;
              return new Date(a.fecha) - new Date(b.fecha);
            });

            var html = '';
            var prevZona = null;
            var prevPunto = null;

            sorted.forEach(function(row) {
              if (groupByZona && row.zona_id !== prevZona) {
                html += '<tr class="zone-header-row"><td colspan="' + visibleCols.length + '">' +
                  '&#9670; ' + (row.zona_name || 'Sin zona') +
                  '</td></tr>';
                prevZona = row.zona_id;
                prevPunto = null;
              }
              var isNewGroup = row.punto_muestreo_fk !== prevPunto;
              prevPunto = row.punto_muestreo_fk;
              var cls = isNewGroup ? ' class="grupo-nuevo"' : '';
              html += '<tr' + cls + '>' +
                visibleCols.map(function(i) { return '<td>' + (row.cells[i] || '') + '</td>'; }).join('') +
                '</tr>';
            });

            document.querySelector('tbody').innerHTML = html;
          }

          function renderAll() {
            renderHeader();
            renderBody();
          }

          function toggleColumn(colIndex, visible) {
            if (visible) {
              if (visibleCols.indexOf(colIndex) === -1) {
                visibleCols.push(colIndex);
                visibleCols.sort(function(a, b) { return a - b; });
              }
            } else {
              visibleCols = visibleCols.filter(function(i) { return i !== colIndex; });
            }
            renderAll();
          }

          function toggleGroupByZona(enabled) {
            groupByZona = enabled;
            renderBody();
          }

          window.onload = renderAll;
        <\/script>
      </body>
    </html>
  `

  if (printWindow.closed) {
    notifyWarning('La ventana de impresión se cerró antes de terminar.', { title: 'Ventana cerrada' })
    return
  }
  printWindow.document.open()
  printWindow.document.write(htmlContent)
  printWindow.document.close()
  } catch (error) {
    console.error('Error al generar el informe de impresión:', error)
    if (!printWindow.closed) printWindow.close()
    notifyError('No se ha podido generar el informe: ' + (error?.message ?? error), {
      title: 'Error al imprimir'
    })
  } finally {
    exporting.value = false
  }
};

const handleExportExcel = async (saltarRevision = false, excluidas = []) => {
  exporting.value = true
  try {
    const exportData = getAnaliticasParaExportar(excluidas);
    if (!exportData) return;

    // El Excel enseña lo mismo que el XML y el PDF: primero los preparados
    let { analiticas, minDate, maxDate } = exportData;
    // Foto de lo medido, para la hoja de trazabilidad (después se sobrescribe)
    const medidasPorId = new Map(analiticas.map((a) => [String(a.id), a]))
    const envioSinac = await conDatosPreparados(analiticas)
    if (!envioSinac) return
    analiticas = envioSinac.filas
    const hayDatosAdaptados = envioSinac.hayAdaptados
    const conOrigenSinac = envioSinac.hayPreparadas
    exportData.analiticas = analiticas

    // Revisión previa: pantalla de incorrectas para poder corregirlas antes de exportar
    if (saltarRevision !== true) {
      const incorrectas = await getIncorrectas(exportData.analiticas)
      if (incorrectas.length > 0) {
        revisionPendiente.value = {
          tipo: 'excel',
          reanudar: (idsExcluidos) => handleExportExcel(true, idsExcluidos)
        }
        revisionIncorrectas.value = incorrectas
        revisionAbierta.value = true
        return
      }
    }

    // Llamar a la función de callback antes de exportar (si existe)
    if (props.onBeforeExport) {
    await props.onBeforeExport()
  }

  // Ordenar las analíticas de la misma manera que en el PDF
  analiticas = [...analiticas].sort((a, b) => {
    if (a.punto_muestreo_fk !== b.punto_muestreo_fk) {
      return a.punto_muestreo_fk - b.punto_muestreo_fk;
    }
    const fechaA = new Date(a.fecha);
    const fechaB = new Date(b.fecha);
    return fechaA - fechaB;
  });

  // Construir el título con la zona si está seleccionada
  let tituloInforme = `Informe de Analíticas (${formatDateForDisplay(minDate)} - ${formatDateForDisplay(maxDate)})`;
  if (selectedZona.value) {
    const nombreZona = getZonaNombre(selectedZona.value);
    if (nombreZona) {
      tituloInforme = `Informe de Analíticas - ${nombreZona} (${formatDateForDisplay(minDate)} - ${formatDateForDisplay(maxDate)})`;
    }
  }

  // Preparar los datos para Excel
  const excelData = [];

  // Fila de título
  excelData.push([companyName.value]);
  excelData.push([tituloInforme]);
  excelData.push([]); // Fila vacía para separación

  // La banda va justo debajo del título y antes de la cabecera de la tabla, y
  // desplaza una fila todo lo que viene detrás (por eso HEADER_ROW, no un 3 fijo).
  if (hayDatosAdaptados) excelData.push([BANDA_SINAC]);
  const HEADER_ROW = hayDatosAdaptados ? 4 : 3;

  const hasCatalunaExcel = analiticas.some(a => getComunidadFromAnalitica(a) === CATALUNA_COMUNIDAD_ID)
  const hasAluminioExcel = analiticas.some(a => a.aluminio != null)

  // Encabezados de la tabla (incluye Zona de Abastecimiento)
  const headers = [
    'Fecha',
    'Punto de Muestreo',
    'Zona de Abastecimiento',
    'Tipo de Analítica',
    'Operario',
    'Código SINAC',
    'Coordenadas',
    'Cloro (mg/l)',
    'pH',
    'Turbidez (NTU)',
    ...(hasAluminioExcel ? ['Aluminio (µg/L)'] : []),
    'Olor',
    'Sabor',
    'Color'
  ]
  if (hasCatalunaExcel) {
    headers.push('Cloro Total (mg/l)', 'Cloro Combinado (mg/l)')
  }
  headers.push(
    'Totalizador (m³)',
    'Volumen (m³)',
    'Consumo (m³/día)',
    'Observaciones'
  )
  // «Origen» solo tiene sentido si algo de la selección tiene preparación SINAC
  if (conOrigenSinac) headers.push('Origen')
  excelData.push(headers)

  const lastColIndex = headers.length - 1
  const groupMerges = []

  // Etiqueta de la columna «Origen» de una fila
  const origenDe = (a) => {
    if (!a.sinac) return 'Medido'
    return a.sinac.adaptada ? 'Adaptado' : 'Preparado'
  }

  // Construye la fila de datos de una analítica
  const buildExcelRow = (a) => {
    const row = [
      formatDateForDisplay(a.fecha),
      getPuntoMuestreoNombre(a.punto_muestreo_fk),
      getZonaInfoFromAnalitica(a).name,
      getTipoAnaliticaNombre(a.type),
      getOperarioNombre(a),
      a.punto_muestreo_fk,
      getCoordenadas(a),
      a.cloro !== null && a.cloro !== undefined ? a.cloro : '',
      a.ph !== null && a.ph !== undefined ? a.ph : '',
      a.turbidez !== null && a.turbidez !== undefined ? a.turbidez : '',
      ...(hasAluminioExcel ? [a.aluminio != null ? a.aluminio : ''] : []),
      formatOrganoleptico(a.olor),
      formatOrganoleptico(a.sabor),
      formatOrganoleptico(a.color)
    ]
    if (hasCatalunaExcel) {
      row.push(
        a.cloro_total != null ? a.cloro_total : '',
        a.cloro_combinado != null ? a.cloro_combinado : ''
      )
    }
    row.push(
      a.totalizador != null ? a.totalizador : '',
      getVolumen(a) != null ? getVolumen(a) : '',
      getM3PerDia(a) != null ? getM3PerDia(a) : '',
      a.observaciones ?? ''
    )
    if (conOrigenSinac) row.push(origenDe(a))
    return row
  }

  if (groupByZona.value) {
    // Agrupado por zona: ordenar por zona -> punto -> fecha e insertar una fila
    // de cabecera (celda combinada) por cada zona, igual que el informe HTML agrupado.
    const ordenadas = [...analiticas].sort((a, b) => {
      const zc = (getZonaInfoFromAnalitica(a).name || '').localeCompare(
        getZonaInfoFromAnalitica(b).name || '', 'es'
      )
      if (zc !== 0) return zc
      if (a.punto_muestreo_fk !== b.punto_muestreo_fk) return a.punto_muestreo_fk - b.punto_muestreo_fk
      return new Date(a.fecha) - new Date(b.fecha)
    })

    let prevZonaId = Symbol('init')
    ordenadas.forEach(a => {
      const zona = getZonaInfoFromAnalitica(a)
      if (zona.id !== prevZonaId) {
        const headerRow = new Array(headers.length).fill('')
        headerRow[0] = `◆ ${zona.name || 'Sin zona'}`
        excelData.push(headerRow)
        groupMerges.push({
          s: { r: excelData.length - 1, c: 0 },
          e: { r: excelData.length - 1, c: lastColIndex }
        })
        prevZonaId = zona.id
      }
      excelData.push(buildExcelRow(a))
    })
  } else {
    analiticas.forEach(a => excelData.push(buildExcelRow(a)))
  }

  // Crear libro de trabajo y hoja
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(excelData);

  // Configurar anchos de columna
  const colWidths = [
    { wch: 12 },  // Fecha
    { wch: 30 },  // Punto de Muestreo
    { wch: 28 },  // Zona de Abastecimiento
    { wch: 16 },  // Tipo de Analítica
    { wch: 20 },  // Operario
    { wch: 15 },  // Código SINAC
    { wch: 24 },  // Coordenadas
    { wch: 15 },  // Cloro
    { wch: 10 },  // pH
    { wch: 15 },  // Turbidez
    ...(hasAluminioExcel ? [{ wch: 15 }] : []),  // Aluminio
    { wch: 15 },  // Olor
    { wch: 15 },  // Sabor
    { wch: 15 }   // Color
  ]
  if (hasCatalunaExcel) {
    colWidths.push({ wch: 15 }, { wch: 15 })
  }
  colWidths.push(
    { wch: 16 },  // Totalizador
    { wch: 14 },  // Volumen
    { wch: 16 },  // Consumo m³/día
    { wch: 40 }   // Observaciones
  )
  if (conOrigenSinac) colWidths.push({ wch: 14 }) // Origen
  ws['!cols'] = colWidths

  // Aplicar estilos a las celdas de título y encabezado
  const range = XLSX.utils.decode_range(ws['!ref']);

  // Estilo para el título (primera fila)
  if (ws['A1']) {
    ws['A1'].s = {
      font: { bold: true, sz: 14, color: { rgb: '00447C' } },
      alignment: { horizontal: 'center' }
    };
  }

  // Estilo para el subtítulo (segunda fila)
  if (ws['A2']) {
    ws['A2'].s = {
      font: { bold: true, sz: 12 },
      alignment: { horizontal: 'center' }
    };
  }

  // Estilo para los encabezados (fila variable si hay banda SINAC encima)
  for (let col = range.s.c; col <= range.e.c; col++) {
    const cellAddress = XLSX.utils.encode_cell({ r: HEADER_ROW, c: col });
    if (ws[cellAddress]) {
      ws[cellAddress].s = {
        font: { bold: true, color: { rgb: 'FFFFFF' } },
        fill: { fgColor: { rgb: '00447C' } },
        alignment: { horizontal: 'center' }
      };
    }
  }

  // Combinar celdas del título/subtítulo (a lo ancho de todas las columnas) y de
  // las filas de cabecera de cada zona cuando se agrupa.
  ws['!merges'] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: lastColIndex } }, // Título
    { s: { r: 1, c: 0 }, e: { r: 1, c: lastColIndex } }, // Subtítulo
    ...(hayDatosAdaptados ? [{ s: { r: 3, c: 0 }, e: { r: 3, c: lastColIndex } }] : []), // Banda SINAC
    ...groupMerges
  ];

  // La banda se pinta en rojo y negrita: en un Excel sin bordes, si no destaca,
  // el aviso pasa desapercibido y el fichero parece un informe de valores medidos.
  if (hayDatosAdaptados) {
    const celdaBanda = XLSX.utils.encode_cell({ r: 3, c: 0 });
    if (ws[celdaBanda]) {
      ws[celdaBanda].s = {
        font: { bold: true, color: { rgb: '9C0006' }, sz: 11 },
        fill: { patternType: 'solid', fgColor: { rgb: 'FFEB9C' } },
        alignment: { horizontal: 'center', vertical: 'center', wrapText: true }
      };
    }
  }

  // Agregar la hoja al libro
  XLSX.utils.book_append_sheet(wb, ws, 'Analíticas');

  // Segunda hoja: el detalle auditable de cada valor que no va igual que se midió.
  // Sin ella, el Excel enseñaría cifras adaptadas sin decir de dónde salen.
  if (conOrigenSinac) {
    const aoaTrazabilidad = hojaTrazabilidadSinac(analiticas, medidasPorId, {
      banda: hayDatosAdaptados ? BANDA_SINAC : ''
    })
    const wsTrazabilidad = XLSX.utils.aoa_to_sheet(aoaTrazabilidad)
    wsTrazabilidad['!cols'] = [
      { wch: 12 }, { wch: 12 }, { wch: 14 }, { wch: 20 }, { wch: 14 },
      { wch: 16 }, { wch: 16 }, { wch: 30 }, { wch: 40 }, { wch: 14 }, { wch: 8 }
    ]
    XLSX.utils.book_append_sheet(wb, wsTrazabilidad, 'Trazabilidad SINAC')
  }

  // Generar nombre de archivo
  const nombreZona = selectedZona.value ? `_${getZonaNombre(selectedZona.value).replace(/\s+/g, '_')}` : '';
  const fileName = `Informe_Analiticas_AQLARA${nombreZona}_${formatDateForDisplay(minDate).replace(/\//g, '-')}_${formatDateForDisplay(maxDate).replace(/\//g, '-')}.xlsx`;

  // Descargar el archivo
  XLSX.writeFile(wb, fileName);
  } finally {
    exporting.value = false
  }
};

// const handlePrintHTML = () => {
//   const exportData = getAnaliticasParaExportar();
//   if (!exportData) return;
//   const { analiticas, minDate, maxDate } = exportData;

//   let htmlContent = `
//     <html>
//       <head>
//         <title>${fileNameBase.value} - ${companyName.value}</title>
//         <style>
//           body { font-family: Arial, sans-serif; margin: 20px; }
//           .page-header { display: flex; align-items: center; justify-content: space-between; margin-bottom: 20px; padding-bottom: 10px; border-bottom: 2px solid #00447C;}
//           .logo-container { flex-shrink: 0; }
//           .logo { max-height: 60px; }
//           .header-text { text-align: right; flex-grow: 1;}
//           .company-name-html { font-size: 20px; font-weight: bold; color: #00447C; margin-bottom: 5px;}
//           .report-title-html { font-size: 16px; }
//           table { width: 100%; border-collapse: collapse; margin-top: 20px; font-size: 10px; }
//           th, td { border: 1px solid #ddd; padding: 6px; text-align: left; }
//           th { background-color: #00447C; color: white; }
//           @media print {
//             body { margin: 0.5cm; }
//             .no-print { display: none; }
//             .page-header { justify-content: flex-start; }
//             .header-text { text-align: center; margin-left: 20px; }
//           }
//         </style>
//       </head>
//       <body>
//         <div class="page-header">
//           <div class="logo-container">
//             ${logoUrl.value ? `<img src="${logoUrl.value}" alt="Logo" class="logo"/>` : ''}
//           </div>
//           <div class="header-text">
//             <div class="company-name-html">${companyName.value}</div>
//             <div class="report-title-html">Informe de Analíticas (${formatDateForDisplay(minDate)} - ${formatDateForDisplay(maxDate)})</div>
//           </div>
//         </div>
//         <table>
//           <thead>
//             <tr>
//               <th>Fecha</th>
//               <th>Punto de Muestreo</th>
//               <th>Código SINAC</th>
//               <th>Cloro (mg/l)</th>
//               <th>pH</th>
//               <th>Turbidez (NTU)</th>
//               <th>Olor</th>
//               <th>Sabor</th>
//               <th>Color</th>
//             </tr>
//           </thead>
//           <tbody>
//   `;

//   analiticas.forEach(a => {
//     htmlContent += `
//             <tr>
//               <td>${formatDateForDisplay(a.fecha)}</td>
//               <td>${getPuntoMuestreoNombre(a.punto_muestreo_fk)}</td>
//               <td>${a.punto_muestreo_fk}</td>
//               <td>${a.cloro !== null && a.cloro !== undefined ? a.cloro : ''}</td>
//               <td>${a.ph !== null && a.ph !== undefined ? a.ph : ''}</td>
//               <td>${a.turbidez !== null && a.turbidez !== undefined ? a.turbidez : ''}</td>
//               <td>${formatOrganoleptico(a.olor)}</td>
//               <td>${formatOrganoleptico(a.sabor)}</td>
//               <td>${formatOrganoleptico(a.color)}</td>
//             </tr>
//     `;
//   });

//   htmlContent += `
//           </tbody>
//         </table>
//         <button class="no-print" onclick="window.print()" style="margin-top: 20px;">Imprimir</button>
//       </body>
//     </html>
//   `;

//   const printWindow = window.open('', '_blank');
//   printWindow.document.open();
//   printWindow.document.write(htmlContent);
//   printWindow.document.close();
// };

</script>

<template>
  <div class="flex flex-wrap items-center gap-2">
    <label
      class="inline-flex items-center gap-1.5 px-2 text-sm font-medium text-gray-600 dark:text-gray-300 cursor-pointer select-none"
      title="Agrupa las filas por zona de abastecimiento en el Excel y abre el informe de impresión ya agrupado"
    >
      <input v-model="groupByZona" type="checkbox" class="rounded border-gray-300 text-blue-600 focus:ring-blue-500" />
      Agrupar por zona
    </label>

    <button
      v-if="props.enableHtmlPrint"
      class="inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-sm font-medium text-white bg-gradient-to-r from-slate-500 to-slate-700 shadow-md shadow-slate-300/50 dark:shadow-slate-900/40 transition-all duration-200 hover:from-slate-600 hover:to-slate-800 hover:-translate-y-0.5 hover:shadow-lg active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:translate-y-0 disabled:hover:shadow-md"
      :disabled="selectedRows.length === 0 || exporting"
      @click="handlePrintHTML()"
    >
      <BaseIcon :path="exporting ? mdiLoading : mdiPrinter" size="16" :class="{ 'animate-spin': exporting }" />
      <span>{{ exporting ? 'Exportando...' : 'Imprimir' }}</span>
    </button>

    <button
      class="inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-sm font-medium text-white bg-gradient-to-r from-green-500 to-emerald-600 shadow-md shadow-green-300/50 dark:shadow-green-900/40 transition-all duration-200 hover:from-green-600 hover:to-emerald-700 hover:-translate-y-0.5 hover:shadow-lg active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:translate-y-0 disabled:hover:shadow-md"
      :disabled="selectedRows.length === 0 || exporting"
      @click="handleExportExcel()"
    >
      <BaseIcon :path="exporting ? mdiLoading : mdiFileExcel" size="16" :class="{ 'animate-spin': exporting }" />
      <span>{{ exporting ? 'Exportando...' : 'Excel' }}</span>
    </button>

    <RevisionIncorrectasModal
      v-model="revisionAbierta"
      :incorrectas="revisionIncorrectas"
      export-label="la exportación"
      @edit="editarIncorrecta"
      @confirm="confirmarRevision"
      @cancel="cancelarRevision"
    />
  </div>
</template>