const API_URL = 'api.php';
let pedidos = [];
let jornadas = [];
let jornadaActual = 'todas';
let filtroActual = 'todos';
let modoFijarCocina = false;
let cocina = { lat: 3.4516, lng: -76.5320 };

// ================= UTILIDADES =================
function mostrarErrorSistema(msg) {
  const el = document.getElementById('alertaSistema');
  if (!el) return;
  if (!msg) {
    el.classList.add('d-none');
    el.textContent = '';
  } else {
    el.textContent = msg;
    el.classList.remove('d-none');
  }
}

async function apiRequest(action, method = 'GET', bodyObj = null, queryExtra = '') {
  const url = `${API_URL}?action=${encodeURIComponent(action)}${queryExtra}`;
  const opts = { method, cache: 'no-store' };
  if (bodyObj !== null) {
    opts.headers = { 'Content-Type': 'application/json' };
    opts.body = JSON.stringify(bodyObj);
  }
  const res = await fetch(url, opts);
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch (e) {
    throw new Error(`Respuesta inválida del servidor (${res.status}): ${text.slice(0, 180)}`);
  }
  if (!res.ok || !json.ok) {
    throw new Error(json.error || `Error HTTP ${res.status}`);
  }
  mostrarErrorSistema('');
  return json;
}

function formatearPesos(valor) {
  return '$' + Number(valor || 0).toLocaleString('es-CO', { maximumFractionDigits: 0 });
}

function dobleConfirmacion(paso1, paso2) {
  if (!confirm(paso1)) return false;
  return confirm(paso2);
}

function escaparHTML(str) {
  return String(str || '').replace(/[&<>"']/g, m => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[m]));
}

// ================= MAPA (CALLES + SATÉLITE) =================
const capaCalles = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
  maxZoom: 19,
  attribution: '&copy; OpenStreetMap'
});
const capaSatelite = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
  maxZoom: 19,
  attribution: '&copy; Esri Satélite'
});

const mapa = L.map('mapaCali', {
  center: [cocina.lat, cocina.lng],
  zoom: 14,
  layers: [capaCalles]
});

L.control.layers({ 'Calles': capaCalles, 'Satélite (Casas)': capaSatelite }).addTo(mapa);

const capaMarcadores = L.layerGroup().addTo(mapa);
let marcadorTemporal = null;
let circuloMargen = null;
let marcadorCocina = null;
let lineaRuta = null;
let modoFin = 'cocina';
let finPoint = null;
let modoFijarFin = false;
let marcadorFin = null;
let finanzas = {
  precio_venta_base: 25000,
  retail_objetivo: 40,
  gasto_agua: 0,
  gasto_luz: 0,
  gasto_gas: 0,
  gasto_otros: 0
};

// ================= COCINA EN MYSQL (ARRASTRABLE + BOTÓN) =================
function setModoCocina(activo) {
  if (activo && modoFijarFin) setModoFin(false);
  modoFijarCocina = activo;
  const btn = document.getElementById('btnFijarCocina');
  const aviso = document.getElementById('avisoCocina');
  const cont = document.getElementById('contenedorMapa');
  btn.classList.toggle('btn-primary', activo);
  btn.classList.toggle('btn-outline-primary', !activo);
  btn.textContent = activo ? 'Cancelar Mover Cocina' : 'Mover Cocina';
  aviso.classList.toggle('d-none', !activo);
  cont.classList.toggle('modo-cocina-activo', activo);
}

async function cargarCocina() {
  try {
    const json = await apiRequest('get_cocina');
    if (json.data) {
      cocina = { lat: parseFloat(json.data.lat), lng: parseFloat(json.data.lng) };
      modoFin = json.data.modo_fin || 'cocina';
      if (json.data.fin_lat !== null && json.data.fin_lng !== null && json.data.fin_lat !== undefined) {
        finPoint = { lat: parseFloat(json.data.fin_lat), lng: parseFloat(json.data.fin_lng) };
      } else {
        finPoint = null;
      }
      const selFin = document.getElementById('selectModoFin');
      if (selFin) selFin.value = modoFin;
      actualizarUIModoFin();
    }
  } catch (e) {
    mostrarErrorSistema('Error al cargar cocina: ' + e.message);
  }
  dibujarCocina();
  dibujarFin();
  mapa.setView([cocina.lat, cocina.lng], 14);
}

function actualizarUIModoFin() {
  const btn = document.getElementById('btnFijarFin');
  if (!btn) return;
  btn.classList.toggle('d-none', modoFin !== 'personalizado');
  if (modoFin !== 'personalizado') setModoFin(false);
}

function setModoFin(activo) {
  if (activo && modoFijarCocina) setModoCocina(false);
  modoFijarFin = activo;
  const btn = document.getElementById('btnFijarFin');
  const aviso = document.getElementById('avisoFin');
  const cont = document.getElementById('contenedorMapa');
  if (!btn || !aviso || !cont) return;
  btn.textContent = activo ? 'Cancelar Punto Final' : 'Mover Punto Final';
  aviso.classList.toggle('d-none', !activo);
  cont.classList.toggle('modo-fin-activo', activo);
}

async function guardarFinEnBD(nuevoModo, lat = null, lng = null) {
  try {
    await apiRequest('save_fin', 'POST', { modo_fin: nuevoModo, fin_lat: lat, fin_lng: lng });
    modoFin = nuevoModo;
    if (lat !== null && lng !== null) {
      finPoint = { lat, lng };
    }
    actualizarUIModoFin();
    dibujarFin();
    if (marcadorFin && nuevoModo === 'personalizado') {
      marcadorFin.bindPopup('<strong>🏁 Punto final guardado aquí</strong><br><small>Puedes arrastrar este ícono cuando quieras.</small>').openPopup();
    }
  } catch (e) {
    alert('No se pudo guardar el punto final: ' + e.message);
  }
}

function dibujarFin() {
  if (marcadorFin) {
    mapa.removeLayer(marcadorFin);
    marcadorFin = null;
  }
  if (modoFin !== 'personalizado' || !finPoint) return;

  const iconoFin = L.divIcon({
    className: '',
    html: '<div class="pin-fin" title="Arrastra para mover el punto final">🏁</div>',
    iconSize: [34, 34],
    iconAnchor: [17, 17]
  });

  marcadorFin = L.marker([finPoint.lat, finPoint.lng], {
    icon: iconoFin,
    draggable: true,
    zIndexOffset: 950
  })
    .addTo(mapa)
    .bindPopup('<strong>Punto de Finalización</strong><br><small>Arrastra este ícono morado para mover el destino final.</small>');

  marcadorFin.on('dragend', async (ev) => {
    const pos = ev.target.getLatLng();
    await guardarFinEnBD('personalizado', pos.lat, pos.lng);
  });
}

document.getElementById('selectModoFin').addEventListener('change', async (e) => {
  const nuevoModo = e.target.value;
  if (nuevoModo === 'personalizado' && !finPoint) {
    finPoint = { lat: cocina.lat + 0.005, lng: cocina.lng + 0.005 };
    await guardarFinEnBD('personalizado', finPoint.lat, finPoint.lng);
    setModoFin(true);
  } else {
    await guardarFinEnBD(nuevoModo, finPoint ? finPoint.lat : null, finPoint ? finPoint.lng : null);
  }
});

document.getElementById('btnFijarFin').addEventListener('click', () => {
  setModoFin(!modoFijarFin);
});

async function guardarCocinaEnBD(lat, lng) {
  try {
    await apiRequest('save_cocina', 'POST', { lat, lng });
    cocina = { lat, lng };
    dibujarCocina();
    marcadorCocina.bindPopup('<strong>✅ Cocina guardada aquí</strong><br><small>Puedes arrastrar este ícono cuando quieras.</small>').openPopup();
  } catch (e) {
    alert('No se pudo guardar la cocina: ' + e.message);
    dibujarCocina();
  }
}

function dibujarCocina() {
  if (marcadorCocina) mapa.removeLayer(marcadorCocina);
  const iconoCocina = L.divIcon({
    className: '',
    html: '<div class="pin-cocina" title="Arrastra para mover la cocina">🏠</div>',
    iconSize: [34, 34],
    iconAnchor: [17, 17]
  });

  marcadorCocina = L.marker([cocina.lat, cocina.lng], {
    icon: iconoCocina,
    draggable: true,
    zIndexOffset: 1000
  })
    .addTo(mapa)
    .bindPopup('<strong>Punto de Salida (Cocina)</strong><br><small>Arrastra este ícono azul para mover la cocina.</small>');

  marcadorCocina.on('dragend', async (ev) => {
    const pos = ev.target.getLatLng();
    await guardarCocinaEnBD(pos.lat, pos.lng);
  });

  document.getElementById('infoCocina').textContent =
    `(Cocina: ${cocina.lat.toFixed(4)}, ${cocina.lng.toFixed(4)})`;
}

document.getElementById('btnFijarCocina').addEventListener('click', () => {
  setModoCocina(!modoFijarCocina);
});

// ================= DETECCIÓN EXACTA EN CALI =================
async function detectarDireccionExacta(lat, lng) {
  document.getElementById('latitud').value = lat.toFixed(6);
  document.getElementById('longitud').value = lng.toFixed(6);
  document.getElementById('estadoUbicacion').textContent = 'Detectando dirección exacta de la casa...';

  let barrioDetectado = '';
  let direccionDetectada = '';

  try {
    const resArc = await fetch(
      `https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/reverseGeocode?f=pjson&langCode=es&featureTypes=PointAddress,StreetAddress,POI&location=${lng},${lat}`
    );
    const dataArc = await resArc.json();
    if (dataArc && dataArc.address) {
      direccionDetectada = dataArc.address.Address || dataArc.address.ShortLabel || '';
      barrioDetectado = dataArc.address.Neighborhood || dataArc.address.District || '';
    }
  } catch (e) {}

  if (!direccionDetectada || !barrioDetectado) {
    try {
      const resNom = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1&accept-language=es`
      );
      const dataNom = await resNom.json();
      const addr = dataNom.address || {};
      if (!barrioDetectado) {
        barrioDetectado = addr.neighbourhood || addr.suburb || addr.quarter || addr.residential || '';
      }
      if (!direccionDetectada) {
        const calle = addr.road || '';
        const numero = addr.house_number ? ` # ${addr.house_number}` : '';
        direccionDetectada = `${calle}${numero}`.trim();
      }
    } catch (e) {}
  }

  if (barrioDetectado) document.getElementById('barrio').value = barrioDetectado;
  if (direccionDetectada) document.getElementById('direccion').value = direccionDetectada;

  marcarPuntoConMargen(lat, lng, `<strong>${escaparHTML(barrioDetectado || 'Cali')}</strong><br>${escaparHTML(direccionDetectada || 'Punto marcado')}<br><small>Arrastra para afinar la puerta</small>`);
  document.getElementById('estadoUbicacion').textContent = 'Dirección detectada. Puedes ajustar el número si hace falta.';
}

function marcarPuntoConMargen(lat, lng, textoPopup) {
  if (marcadorTemporal) mapa.removeLayer(marcadorTemporal);
  if (circuloMargen) mapa.removeLayer(circuloMargen);

  circuloMargen = L.circle([lat, lng], {
    radius: 15, color: '#0d6efd', fillColor: '#0d6efd', fillOpacity: 0.22, weight: 2
  }).addTo(mapa);

  marcadorTemporal = L.marker([lat, lng], { draggable: true })
    .addTo(mapa)
    .bindPopup(textoPopup)
    .openPopup();

  marcadorTemporal.on('dragend', (ev) => {
    const pos = ev.target.getLatLng();
    detectarDireccionExacta(pos.lat, pos.lng);
  });
}

mapa.on('click', async (e) => {
  const { lat, lng } = e.latlng;
  if (modoFijarCocina) {
    await guardarCocinaEnBD(lat, lng);
    setModoCocina(false);
    return;
  }
  if (modoFijarFin) {
    await guardarFinEnBD('personalizado', lat, lng);
    setModoFin(false);
    return;
  }
  detectarDireccionExacta(lat, lng);
});

function normalizarDireccionCali(texto) {
  return texto
    .replace(/\b(cra|kr|krr|carr)\.?/gi, 'Carrera')
    .replace(/\b(cll|cl)\.?/gi, 'Calle')
    .replace(/\b(av|avda)\.?/gi, 'Avenida')
    .replace(/\b(tv|transv)\.?/gi, 'Transversal')
    .replace(/\b(dg|diag)\.?/gi, 'Diagonal')
    .replace(/\b(no\.?|nro\.?)/gi, '#')
    .replace(/\s*#\s*/g, ' # ')
    .replace(/\s+/g, ' ')
    .trim();
}

document.getElementById('btnBuscarDir').addEventListener('click', async () => {
  const dirRaw = document.getElementById('direccion').value.trim();
  const barrio = document.getElementById('barrio').value.trim();
  if (!dirRaw && !barrio) return alert('Escribe al menos la dirección o el barrio.');

  const dirLimpia = normalizarDireccionCali(dirRaw);
  document.getElementById('estadoUbicacion').textContent = 'Buscando dirección exacta en Cali...';

  const CALI_EXTENT = '-76.60,3.33,-76.46,3.51';
  const consultaCompleta = [dirLimpia, barrio, 'Cali, Valle del Cauca, Colombia'].filter(Boolean).join(', ');
  let lat = null, lng = null, etiqueta = '';

  try {
    const urlArc = `https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/findAddressCandidates?f=json&singleLine=${encodeURIComponent(consultaCompleta)}&searchExtent=${CALI_EXTENT}&sourceCountry=COL&outFields=Match_addr,Addr_type,Neighborhood&maxLocations=1`;
    const resArc = await fetch(urlArc);
    const dataArc = await resArc.json();
    if (dataArc.candidates && dataArc.candidates.length > 0 && dataArc.candidates[0].score >= 70) {
      const cand = dataArc.candidates[0];
      lat = cand.location.y;
      lng = cand.location.x;
      etiqueta = cand.address;
      if (!barrio && cand.attributes && cand.attributes.Neighborhood) {
        document.getElementById('barrio').value = cand.attributes.Neighborhood;
      }
    }
  } catch (e) {}

  if (lat === null) {
    try {
      const urlNom = `https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=co&viewbox=-76.60,3.51,-76.46,3.33&bounded=1&q=${encodeURIComponent(consultaCompleta)}`;
      const resNom = await fetch(urlNom);
      const dataNom = await resNom.json();
      if (dataNom.length) {
        lat = parseFloat(dataNom[0].lat);
        lng = parseFloat(dataNom[0].lon);
        etiqueta = dataNom[0].display_name.split(',').slice(0, 2).join(', ');
      }
    } catch (e) {}
  }

  if (lat === null) {
    document.getElementById('estadoUbicacion').textContent = 'No se encontró exacta. Acerca el mapa y toca la casa.';
    return alert('No se encontró esa placa exacta en Cali. Prueba tocando la casa en el mapa.');
  }

  document.getElementById('latitud').value = lat.toFixed(6);
  document.getElementById('longitud').value = lng.toFixed(6);
  mapa.setView([lat, lng], 18);
  marcarPuntoConMargen(lat, lng, `<strong>${escaparHTML(etiqueta)}</strong><br><small>Arrastra el pin si falta afinar la puerta.</small>`);
  document.getElementById('estadoUbicacion').textContent = `Ubicado en: ${etiqueta}`;
});

// ================= JORNADAS (DÍA, HORARIO, ACTIVIDAD) =================
const modalJornada = new bootstrap.Modal(document.getElementById('modalJornada'));

function formatearFechaBonita(fechaISO) {
  if (!fechaISO) return '';
  const partes = fechaISO.split('-').map(Number);
  if (partes.length !== 3) return fechaISO;
  const dt = new Date(partes[0], partes[1] - 1, partes[2]);
  return dt.toLocaleDateString('es-CO', { weekday: 'short', day: 'numeric', month: 'short' });
}

async function cargarJornadas(seleccionarId = null) {
  try {
    const json = await apiRequest('list_jornadas');
    jornadas = json.data || [];

    const sel = document.getElementById('selectorJornada');
    sel.innerHTML = `<option value="todas">📋 Ver TODOS los pedidos (sin filtro)</option>` +
      jornadas.map(j => `
        <option value="${j.id}">
          📅 ${formatearFechaBonita(j.fecha)} | ${escaparHTML(j.horario)} — ${escaparHTML(j.actividad)} (${j.total_pedidos || 0})
        </option>
      `).join('');

    if (seleccionarId !== null) {
      jornadaActual = String(seleccionarId);
    } else if (jornadaActual !== 'todas' && !jornadas.some(j => String(j.id) === String(jornadaActual))) {
      jornadaActual = 'todas';
    }
    sel.value = jornadaActual;
    actualizarBannerJornada();
  } catch (e) {
    mostrarErrorSistema('Error al cargar jornadas: ' + e.message);
  }
  await cargarPedidos();
}

function actualizarBannerJornada() {
  const btnBorrar = document.getElementById('btnBorrarJornada');
  const texto = document.getElementById('textoJornadaActiva');
  if (jornadaActual === 'todas') {
    texto.textContent = '📋 Mostrando TODOS los pedidos de todas las fechas';
    btnBorrar.classList.add('d-none');
  } else {
    const j = jornadas.find(x => String(x.id) === String(jornadaActual));
    if (j) {
      texto.textContent = `📅 Jornada activa: ${formatearFechaBonita(j.fecha)} | Horario: ${j.horario} | Actividad: ${j.actividad}`;
      btnBorrar.classList.remove('d-none');
    } else {
      texto.textContent = '📋 Mostrando TODOS los pedidos de todas las fechas';
      btnBorrar.classList.add('d-none');
    }
  }
}

document.getElementById('selectorJornada').addEventListener('change', (e) => {
  jornadaActual = e.target.value;
  actualizarBannerJornada();
  cargarPedidos();
});

document.getElementById('btnNuevaJornada').addEventListener('click', () => {
  document.getElementById('jorFecha').value = new Date().toISOString().split('T')[0];
  document.getElementById('jorHorario').value = '6:30 PM - 8:30 PM';
  document.getElementById('jorActividad').value = '';
  modalJornada.show();
});

document.getElementById('btnGuardarJornada').addEventListener('click', async () => {
  const fecha = document.getElementById('jorFecha').value;
  const horario = document.getElementById('jorHorario').value.trim();
  const actividad = document.getElementById('jorActividad').value.trim();
  if (!fecha || !horario || !actividad) {
    return alert('Completa fecha, horario y qué se va a realizar.');
  }

  try {
    const json = await apiRequest('create_jornada', 'POST', { fecha, horario, actividad });
    modalJornada.hide();
    await cargarJornadas(json.id);
  } catch (e) {
    alert('Error al crear jornada: ' + e.message);
  }
});

document.getElementById('btnBorrarJornada').addEventListener('click', async () => {
  if (jornadaActual === 'todas') return;
  const ok = dobleConfirmacion(
    '¿Seguro que deseas eliminar esta jornada?',
    'Segunda confirmación: Los pedidos NO se borrarán, solo quedarán visibles en "Ver TODOS los pedidos". ¿Continuar?'
  );
  if (!ok) return;

  try {
    await apiRequest('delete_jornada', 'POST', { id: jornadaActual });
    jornadaActual = 'todas';
    await cargarJornadas('todas');
  } catch (e) {
    alert('Error al eliminar jornada: ' + e.message);
  }
});

// ================= PEDIDOS =================
function actualizarTotalPreview() {
  const cant = parseInt(document.getElementById('cantidad').value) || 0;
  const precio = parseFloat(document.getElementById('precioUnitario').value) || 0;
  document.getElementById('totalPreview').value = formatearPesos(cant * precio);
}
document.getElementById('cantidad').addEventListener('input', actualizarTotalPreview);
document.getElementById('precioUnitario').addEventListener('input', actualizarTotalPreview);

async function cargarPedidos() {
  try {
    const json = await apiRequest('list', 'GET', null, `&jornada_id=${encodeURIComponent(jornadaActual)}`);
    pedidos = json.data || [];
    renderizarTodo();
  } catch (e) {
    mostrarErrorSistema('Error al cargar pedidos: ' + e.message);
  }
}

function renderizarTodo() {
  actualizarEstadisticas();
  renderizarTabla();
  renderizarMarcadores();
}

function actualizarEstadisticas() {
  let totalBurgers = 0, totalPagado = 0, countPagado = 0, totalPendiente = 0, countPendiente = 0;
  pedidos.forEach(p => {
    totalBurgers += Number(p.cantidad);
    if (Number(p.pagado) === 1) {
      totalPagado += Number(p.total);
      countPagado++;
    } else {
      totalPendiente += Number(p.total);
      countPendiente++;
    }
  });
  document.getElementById('statClientes').textContent = pedidos.length;
  document.getElementById('statHamburguesas').textContent = totalBurgers;
  document.getElementById('statPagado').textContent = formatearPesos(totalPagado);
  document.getElementById('statPagadoCount').textContent = `${countPagado} pedidos`;
  document.getElementById('statPendiente').textContent = formatearPesos(totalPendiente);
  document.getElementById('statPendienteCount').textContent = `${countPendiente} pedidos`;
}

function renderizarTabla() {
  const tbody = document.getElementById('tablaPedidos');
  const filtrados = pedidos.filter(p => {
    if (filtroActual === 'pagados') return Number(p.pagado) === 1;
    if (filtroActual === 'pendientes') return Number(p.pagado) === 0;
    return true;
  });

  if (!filtrados.length) {
    tbody.innerHTML = '<tr><td colspan="6" class="text-center text-muted py-4">No hay pedidos registrados en esta vista.</td></tr>';
    return;
  }

  tbody.innerHTML = filtrados.map(p => {
    const pagado = Number(p.pagado) === 1;
    const entregado = Number(p.entregado) === 1;
    const tieneCoords = p.latitud !== null && p.latitud !== '' && p.longitud !== null && p.longitud !== '';
    const wazeLink = tieneCoords
      ? `<a href="https://waze.com/ul?ll=${p.latitud},${p.longitud}&navigate=yes" target="_blank" class="btn btn-outline-info btn-sm">Waze</a>`
      : '';

    return `
      <tr class="${entregado ? 'fila-entregada' : ''}">
        <td>
          ${p.orden_ruta ? `<span class="badge bg-dark rounded-pill">#${p.orden_ruta}</span>` : '<span class="text-muted">-</span>'}
        </td>
        <td>
          <div class="fw-bold">${escaparHTML(p.cliente_nombre)}</div>
          <div class="small text-muted">${escaparHTML(p.barrio)} — ${escaparHTML(p.direccion)}</div>
          ${p.telefono ? `<div class="small text-muted">Tel: ${escaparHTML(p.telefono)}</div>` : ''}
        </td>
        <td>
          <span class="fw-bold">${p.cantidad}x</span> unidad(es)<br>
          <span class="fw-bold text-dark">${formatearPesos(p.total)}</span>
        </td>
        <td>
          ${pagado
            ? `<span class="badge badge-pagado">Pagó (${escaparHTML(p.metodo_pago)})</span>`
            : `<span class="badge badge-pendiente">Sin pagar</span>`
          }
          <div class="mt-1 d-flex flex-column gap-1">
            ${pagado
              ? `<button type="button" class="btn btn-link btn-sm p-0 text-danger text-start text-decoration-none" onclick="desmarcarPago(${p.id})">Quitar pago</button>`
              : `<button type="button" class="btn btn-link btn-sm p-0 text-success text-start text-decoration-none fw-semibold" onclick="abrirPagoRapido(${p.id})">+ Registrar pago</button>`
            }
            <button type="button" class="btn btn-link btn-sm p-0 text-primary text-start text-decoration-none" onclick="abrirComprobante(${p.id})">
              ${p.comprobante ? '📷 Ver comprobante' : '📎 Subir foto'}
            </button>
          </div>
        </td>
        <td class="small">${p.observaciones ? escaparHTML(p.observaciones) : '<span class="text-muted">Ninguna</span>'}</td>
        <td class="text-end">
          <div class="btn-group btn-group-sm flex-wrap">
            ${wazeLink}
            <button type="button" class="btn btn-outline-success" onclick="abrirFactura(${p.id})">Factura</button>
            <button type="button" class="btn ${entregado ? 'btn-success' : 'btn-outline-secondary'}" onclick="toggleEntregado(${p.id}, ${entregado ? 0 : 1})">
  ${entregado ? '✓ Entregado' : 'Entregar'}
</button>
            <button type="button" class="btn btn-outline-primary" onclick="editarPedido(${p.id})">Editar</button>
            <button type="button" class="btn btn-outline-danger" onclick="eliminarPedido(${p.id})">X</button>
          </div>
        </td>
      </tr>
    `;
  }).join('');
}

// Marcadores interactivos en el mapa (mismas acciones que la tabla)
function renderizarMarcadores() {
  capaMarcadores.clearLayers();
  pedidos.forEach(p => {
    const lat = parseFloat(p.latitud);
    const lng = parseFloat(p.longitud);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

    const pagado = Number(p.pagado) === 1;
    const entregado = Number(p.entregado) === 1;
    const colorFondo = pagado ? '#ffc107' : '#dc3545';
    const colorTexto = pagado ? '#111111' : '#ffffff';

    const textoPin = p.orden_ruta ? String(p.orden_ruta) : '•';
    const icono = L.divIcon({
      className: '',
      html: `<div class="pin-numero" style="background:${colorFondo};color:${colorTexto};${entregado ? 'opacity:0.55;' : ''}">${textoPin}</div>`,
      iconSize: [28, 28],
      iconAnchor: [14, 14]
    });

    const marker = L.marker([lat, lng], { icon: icono });

    const popupHTML = `
      <div style="min-width: 230px;">
        <div class="fw-bold fs-6">${escaparHTML(p.cliente_nombre)}</div>
        <div class="small text-muted mb-1">${escaparHTML(p.barrio)} — ${escaparHTML(p.direccion)}</div>
        <div class="small mb-1">
          <strong>${p.cantidad}x</strong> (${formatearPesos(p.total)}) —
          <span class="badge ${pagado ? 'badge-pagado' : 'badge-pendiente'}">
            ${pagado ? 'Pagó (' + escaparHTML(p.metodo_pago) + ')' : 'Sin pagar'}
          </span>
        </div>
        ${p.observaciones ? `<div class="small bg-light p-1 rounded mb-2"><strong>Nota:</strong> ${escaparHTML(p.observaciones)}</div>` : ''}
        <div class="d-flex flex-wrap gap-1 mt-2">
          <button type="button" class="btn btn-primary btn-sm py-0 px-2" onclick="editarPedido(${p.id})">Editar</button>
          ${pagado
            ? `<button type="button" class="btn btn-outline-danger btn-sm py-0 px-2" onclick="desmarcarPago(${p.id})">Quitar pago</button>`
            : `<button type="button" class="btn btn-success btn-sm py-0 px-2" onclick="abrirPagoRapido(${p.id})">Pagar</button>`
          }
          <button type="button" class="btn btn-outline-primary btn-sm py-0 px-2" onclick="abrirComprobante(${p.id})">Foto</button>
          <button type="button" class="btn btn-outline-success btn-sm py-0 px-2" onclick="abrirFactura(${p.id})">Factura</button>
          <button type="button" class="btn btn-outline-secondary btn-sm py-0 px-2" onclick="toggleEntregado(${p.id}, ${entregado ? 0 : 1})">${entregado ? '✓' : 'Entregar'}</button>
          <a href="https://waze.com/ul?ll=${lat},${lng}&navigate=yes" target="_blank" class="btn btn-info btn-sm py-0 px-2 text-white">Waze</a>
          <button type="button" class="btn btn-danger btn-sm py-0 px-2" onclick="eliminarPedido(${p.id})">X</button>
        </div>
      </div>
    `;

    marker.bindPopup(popupHTML);
    marker.addTo(capaMarcadores);
  });
}

// Guardar o Editar pedido
document.getElementById('formPedido').addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = document.getElementById('pedidoId').value;

  if (id) {
    const ok = dobleConfirmacion(
      `¿Seguro que deseas guardar los cambios del pedido #${id}?`,
      `Segunda confirmación: ¿Confirmas sobrescribir los datos del pedido #${id}?`
    );
    if (!ok) return;
  }

  const jActiva = jornadas.find(x => String(x.id) === String(jornadaActual));
  const payload = {
    id: id || undefined,
    cliente_nombre: document.getElementById('clienteNombre').value,
    telefono: document.getElementById('telefono').value,
    barrio: document.getElementById('barrio').value,
    direccion: document.getElementById('direccion').value,
    latitud: document.getElementById('latitud').value,
    longitud: document.getElementById('longitud').value,
    cantidad: document.getElementById('cantidad').value,
    precio_unitario: document.getElementById('precioUnitario').value,
    observaciones: document.getElementById('observaciones').value,
    fecha_pedido: jActiva ? jActiva.fecha : new Date().toISOString().split('T')[0],
    jornada_id: jornadaActual !== 'todas' ? jornadaActual : null
  };

  try {
    await apiRequest(id ? 'update' : 'create', 'POST', payload);
    limpiarFormulario();
    await cargarJornadas(jornadaActual);
  } catch (err) {
    alert('Error al guardar el pedido: ' + err.message);
  }
});

window.editarPedido = function(id) {
  const p = pedidos.find(x => Number(x.id) === Number(id));
  if (!p) return;
  mapa.closePopup();
  document.getElementById('pedidoId').value = p.id;
  document.getElementById('clienteNombre').value = p.cliente_nombre;
  document.getElementById('telefono').value = p.telefono || '';
  document.getElementById('barrio').value = p.barrio;
  document.getElementById('direccion').value = p.direccion;
  document.getElementById('latitud').value = p.latitud || '';
  document.getElementById('longitud').value = p.longitud || '';
  document.getElementById('cantidad').value = p.cantidad;
  document.getElementById('precioUnitario').value = p.precio_unitario;
  document.getElementById('observaciones').value = p.observaciones || '';
  actualizarTotalPreview();

  document.getElementById('tituloFormulario').textContent = `Editando Pedido #${p.id}`;
  document.getElementById('btnGuardar').textContent = 'Guardar Cambios';
  document.getElementById('btnCancelarEdicion').classList.remove('d-none');
  document.getElementById('panelFormulario').scrollIntoView({ behavior: 'smooth', block: 'start' });
};

function limpiarFormulario() {
  document.getElementById('formPedido').reset();
  document.getElementById('pedidoId').value = '';
  document.getElementById('precioUnitario').value = Math.round(finanzas.precio_venta_base || 25000);
  document.getElementById('tituloFormulario').textContent = 'Nuevo Pedido';
  document.getElementById('btnGuardar').textContent = 'Guardar Pedido';
  document.getElementById('btnCancelarEdicion').classList.add('d-none');
  document.getElementById('estadoUbicacion').textContent = 'Haz clic en el mapa o escribe la dirección y dale Buscar.';
  if (marcadorTemporal) mapa.removeLayer(marcadorTemporal);
  if (circuloMargen) mapa.removeLayer(circuloMargen);
  actualizarTotalPreview();
}
document.getElementById('btnCancelarEdicion').addEventListener('click', limpiarFormulario);

window.eliminarPedido = async function(id) {
  const ok = dobleConfirmacion(
    `¿Seguro que deseas BORRAR el pedido #${id}?`,
    `Segunda confirmación: Esta acción no se puede deshacer. ¿Eliminar definitivamente el pedido #${id}?`
  );
  if (!ok) return;

  try {
    mapa.closePopup();
    await apiRequest('delete', 'POST', { id });
    await cargarJornadas(jornadaActual);
  } catch (e) {
    alert('Error al eliminar: ' + e.message);
  }
};

// ================= PAGO + COMPROBANTE =================
const modalPagoRapido = new bootstrap.Modal(document.getElementById('modalPagoRapido'));

window.abrirPagoRapido = function(id) {
  mapa.closePopup();
  document.getElementById('pagoRapidoId').value = id;
  document.getElementById('pagoRapidoFoto').value = '';
  modalPagoRapido.show();
};

async function subirFotoComprobante(id, archivo) {
  const formData = new FormData();
  formData.append('id', id);
  formData.append('foto', archivo);
  const res = await fetch(`${API_URL}?action=upload_comprobante`, {
    method: 'POST',
    body: formData
  });
  return await res.json();
}

document.getElementById('btnConfirmarPagoRapido').addEventListener('click', async () => {
  const id = document.getElementById('pagoRapidoId').value;
  const metodo_pago = document.getElementById('pagoRapidoMetodo').value;
  const archivo = document.getElementById('pagoRapidoFoto').files[0];

  const ok = dobleConfirmacion(
    `¿Confirmas que el pedido #${id} YA PAGÓ por ${metodo_pago}?`,
    `Segunda confirmación: ¿Verificaste que el dinero realmente entró por ${metodo_pago}?`
  );
  if (!ok) return;

  try {
    await apiRequest('toggle_pago', 'POST', { id, pagado: true, metodo_pago });
    if (archivo) {
      const up = await subirFotoComprobante(id, archivo);
      if (!up.ok) alert('Pago guardado, pero hubo un error con la foto: ' + up.error);
    }
    modalPagoRapido.hide();
    await cargarPedidos();
  } catch (e) {
    alert('Error al registrar pago: ' + e.message);
  }
});

window.desmarcarPago = async function(id) {
  const ok = dobleConfirmacion(
    `¿Seguro que deseas quitar el pago del pedido #${id}?`,
    `Segunda confirmación: El pedido #${id} volverá a aparecer como SIN PAGAR (rojo). ¿Continuar?`
  );
  if (!ok) return;

  try {
    mapa.closePopup();
    await apiRequest('toggle_pago', 'POST', { id, pagado: false, metodo_pago: 'Pendiente' });
    await cargarPedidos();
  } catch (e) {
    alert('Error al quitar pago: ' + e.message);
  }
};

window.toggleEntregado = async function(id, estado) {
  const texto = estado ? 'ENTREGADO' : 'PENDIENTE DE ENTREGA';
  const ok = dobleConfirmacion(
    `¿Marcar el pedido #${id} como ${texto}?`,
    `Segunda confirmación: ¿Confirmas cambiar el estado de entrega del pedido #${id} a ${texto}?`
  );
  if (!ok) return;

  try {
    mapa.closePopup();
    await apiRequest('toggle_entrega', 'POST', { id, entregado: estado });
    await cargarPedidos();
  } catch (e) {
    alert('Error al actualizar entrega: ' + e.message);
  }
};

const modalComprobante = new bootstrap.Modal(document.getElementById('modalComprobante'));

window.abrirComprobante = function(id) {
  mapa.closePopup();
  const p = pedidos.find(x => Number(x.id) === Number(id));
  if (!p) return;
  document.getElementById('compPedidoId').textContent = p.id;
  document.getElementById('compIdHidden').value = p.id;
  document.getElementById('compArchivoNuevo').value = '';

  const imgCont = document.getElementById('compImgContainer');
  const sinFoto = document.getElementById('compSinFoto');
  if (p.comprobante) {
    document.getElementById('compImg').src = p.comprobante + '?t=' + Date.now();
    imgCont.classList.remove('d-none');
    sinFoto.classList.add('d-none');
  } else {
    imgCont.classList.add('d-none');
    sinFoto.classList.remove('d-none');
  }
  modalComprobante.show();
};

document.getElementById('btnSubirCompNuevo').addEventListener('click', async () => {
  const id = document.getElementById('compIdHidden').value;
  const archivo = document.getElementById('compArchivoNuevo').files[0];
  if (!archivo) return alert('Selecciona una imagen primero.');

  try {
    const up = await subirFotoComprobante(id, archivo);
    if (!up.ok) return alert('Error al subir foto: ' + up.error);
    await cargarPedidos();
    window.abrirComprobante(id);
  } catch (e) {
    alert('Error al subir foto: ' + e.message);
  }
});

document.querySelectorAll('#filtrosPago button').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#filtrosPago button').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    filtroActual = btn.dataset.filtro;
    renderizarTabla();
  });
});

// ================= OPTIMIZACIÓN DE RUTA =================
function distanciaKm(a, b) {
  const R = 6371;
  const dLat = (b.lat - a.lat) * Math.PI / 180;
  const dLng = (b.lng - a.lng) * Math.PI / 180;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * Math.PI / 180) * Math.cos(b.lat * Math.PI / 180) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
}

function calcularKmRuta(origen, lista, destinoFinal = null) {
  let km = 0;
  let actual = origen;
  for (const p of lista) {
    const pt = { lat: Number(p.latitud), lng: Number(p.longitud) };
    km += distanciaKm(actual, pt);
    actual = pt;
  }
  if (destinoFinal) {
    km += distanciaKm(actual, destinoFinal);
  }
  return km;
}

function ordenarLocalmente(origen, puntos, destinoFinal = null) {
  const pendientes = [...puntos];
  const ruta = [];
  let actual = origen;
  while (pendientes.length) {
    let idxMin = 0, distMin = Infinity;
    pendientes.forEach((p, i) => {
      const d = distanciaKm(actual, { lat: Number(p.latitud), lng: Number(p.longitud) });
      if (d < distMin) { distMin = d; idxMin = i; }
    });
    const sig = pendientes.splice(idxMin, 1)[0];
    ruta.push(sig);
    actual = { lat: Number(sig.latitud), lng: Number(sig.longitud) };
  }

  // Optimización 2-opt considerando el regreso / punto final
  if (ruta.length > 2) {
    let mejoro = true;
    let mejorKm = calcularKmRuta(origen, ruta, destinoFinal);
    let iter = 0;
    while (mejoro && iter < 80) {
      mejoro = false;
      iter++;
      for (let i = 0; i < ruta.length - 1; i++) {
        for (let k = i + 1; k < ruta.length; k++) {
          const candidata = [
            ...ruta.slice(0, i),
            ...ruta.slice(i, k + 1).reverse(),
            ...ruta.slice(k + 1)
          ];
          const kmCand = calcularKmRuta(origen, candidata, destinoFinal);
          if (kmCand + 0.001 < mejorKm) {
            for (let m = 0; m < ruta.length; m++) ruta[m] = candidata[m];
            mejorKm = kmCand;
            mejoro = true;
          }
        }
      }
    }
  }

  return { ordenados: ruta, km: calcularKmRuta(origen, ruta, destinoFinal) };
}

document.getElementById('btnOptimizarRuta').addEventListener('click', async () => {
  const elegibles = pedidos.filter(p => Number.isFinite(parseFloat(p.latitud)) && Number.isFinite(parseFloat(p.longitud)) && Number(p.entregado) === 0);
  if (elegibles.length === 0) {
    return alert('No hay pedidos pendientes con ubicación en el mapa.');
  }

  let puntoFinal = null;
  let textoFin = 'Último cliente';
  if (modoFin === 'cocina') {
    puntoFinal = { lat: cocina.lat, lng: cocina.lng };
    textoFin = 'Regreso a Cocina 🏠';
  } else if (modoFin === 'personalizado' && finPoint) {
    puntoFinal = { lat: finPoint.lat, lng: finPoint.lng };
    textoFin = 'Punto Final Personalizado 🏁';
  }

  let ordenados = [];
  let kmTotal = 0;
  let geometriaRuta = null;

  try {
    let coordsArr = [`${cocina.lng},${cocina.lat}`].concat(
      elegibles.map(p => `${p.longitud},${p.latitud}`)
    );
    let url = '';
    if (modoFin === 'cocina') {
      url = `https://router.project-osrm.org/trip/v1/driving/${coordsArr.join(';')}?source=first&roundtrip=true&geometries=geojson&overview=full`;
    } else if (modoFin === 'personalizado' && puntoFinal) {
      coordsArr.push(`${puntoFinal.lng},${puntoFinal.lat}`);
      url = `https://router.project-osrm.org/trip/v1/driving/${coordsArr.join(';')}?source=first&destination=last&roundtrip=false&geometries=geojson&overview=full`;
    } else {
      url = `https://router.project-osrm.org/trip/v1/driving/${coordsArr.join(';')}?source=first&roundtrip=false&geometries=geojson&overview=full`;
    }

    const res = await fetch(url);
    const data = await res.json();

    if (data.code === 'Ok' && data.trips && data.trips.length) {
      kmTotal = data.trips[0].distance / 1000;
      geometriaRuta = data.trips[0].geometry.coordinates.map(c => [c[1], c[0]]);
      const lastIdx = (modoFin === 'personalizado' && puntoFinal) ? coordsArr.length - 1 : -1;
      const wpConIndex = data.waypoints
        .map((w, idx) => ({ idx, order: w.waypoint_index }))
        .filter(w => w.idx > 0 && w.idx !== lastIdx)
        .sort((a, b) => a.order - b.order);
      ordenados = wpConIndex.map(w => elegibles[w.idx - 1]);
    } else {
      throw new Error('OSRM no disponible');
    }
  } catch (e) {
    const resLocal = ordenarLocalmente(cocina, elegibles, puntoFinal);
    ordenados = resLocal.ordenados;
    kmTotal = resLocal.km;
    geometriaRuta = [[cocina.lat, cocina.lng], ...ordenados.map(p => [Number(p.latitud), Number(p.longitud)])];
    if (puntoFinal) {
      geometriaRuta.push([puntoFinal.lat, puntoFinal.lng]);
    }
  }

  const ordenesPayload = ordenados.map((p, i) => ({ id: p.id, orden: i + 1 }));
  await apiRequest('save_order', 'POST', { ordenes: ordenesPayload });

  if (lineaRuta) mapa.removeLayer(lineaRuta);
  lineaRuta = L.polyline(geometriaRuta, { color: '#0d6efd', weight: 4, opacity: 0.85 }).addTo(mapa);
  mapa.fitBounds(lineaRuta.getBounds(), { padding: [30, 30] });

  const cont = document.getElementById('contenedorBotonesMaps');
  cont.innerHTML = '';
  const paradasMaps = ordenados.map(p => `${p.latitud},${p.longitud}`);
  if (puntoFinal) {
    paradasMaps.push(`${puntoFinal.lat},${puntoFinal.lng}`);
  }

  const tamanoTanda = 10;
  let origenTanda = `${cocina.lat},${cocina.lng}`;

  for (let i = 0; i < paradasMaps.length; i += tamanoTanda) {
    const bloque = paradasMaps.slice(i, i + tamanoTanda);
    const destino = bloque[bloque.length - 1];
    const intermedios = bloque.slice(0, -1).join('|');
    const gmapsUrl = `https://www.google.com/maps/dir/?api=1&origin=${origenTanda}&destination=${destino}${intermedios ? '&waypoints=' + encodeURIComponent(intermedios) : ''}&travelmode=driving`;

    const a = document.createElement('a');
    a.href = gmapsUrl;
    a.target = '_blank';
    a.className = 'btn btn-success btn-sm fw-bold';
    a.textContent = paradasMaps.length > tamanoTanda
      ? `Google Maps (Tanda ${Math.floor(i / tamanoTanda) + 1})`
      : 'Abrir en Google Maps';
    cont.appendChild(a);
    origenTanda = destino;
  }

  const resumen = document.getElementById('resumenRuta');
  resumen.classList.remove('d-none');
  resumen.innerHTML = `<strong>Ruta optimizada:</strong> ${ordenados.length} entregas ordenadas — Finaliza en: <strong>${textoFin}</strong> — Distancia total: <strong>${kmTotal.toFixed(1)} km</strong>.`;

  await cargarPedidos();
});

// ================= MINIFACTURA PNG =================
const modalFactura = new bootstrap.Modal(document.getElementById('modalFactura'));
let facturaActualId = '';

window.abrirFactura = function(id) {
  mapa.closePopup();
  const p = pedidos.find(x => Number(x.id) === Number(id));
  if (!p) return;
  facturaActualId = p.id;
  const pagado = Number(p.pagado) === 1;

  document.getElementById('facId').textContent = `#${p.id}`;
  document.getElementById('facFecha').textContent = p.fecha_pedido;
  document.getElementById('facCliente').textContent = p.cliente_nombre;
  document.getElementById('facBarrio').textContent = p.barrio;
  document.getElementById('facDireccion').textContent = p.direccion;
  document.getElementById('facDetalle').textContent = `${p.cantidad}x unidad(es) (${formatearPesos(p.precio_unitario)})`;
  document.getElementById('facTotal').textContent = formatearPesos(p.total);

  const obsBox = document.getElementById('facObsBox');
  if (p.observaciones) {
    obsBox.classList.remove('d-none');
    document.getElementById('facObs').textContent = p.observaciones;
  } else {
    obsBox.classList.add('d-none');
  }

  const badge = document.getElementById('facEstadoBadge');
  badge.textContent = pagado ? 'PAGADO' : 'PENDIENTE DE PAGO';
  badge.className = `badge fs-6 px-3 py-2 ${pagado ? 'bg-warning text-dark' : 'bg-danger'}`;
  document.getElementById('facMetodo').textContent = pagado ? `Método: ${p.metodo_pago}` : 'Pago contraentrega / por confirmar';

  modalFactura.show();
};

document.getElementById('btnDescargarFactura').addEventListener('click', async () => {
  const nodo = document.getElementById('facturaPreview');
  const canvas = await html2canvas(nodo, { scale: 2, backgroundColor: '#ffffff' });
  const link = document.createElement('a');
  link.download = `minifactura_pedido_${facturaActualId}.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
});

// ================= INICIO =================
cargarCocina();
cargarJornadas('todas');

// ================= ESTADÍSTICAS, COSTOS, GASTOS FIJOS, RETAIL, HISTOGRAMA SEMANAL Y EXCEL =================
const modalEstadisticas = new bootstrap.Modal(document.getElementById('modalEstadisticas'));
let ingredientes = [];
let chartHistograma = null;
let pedidosEstadisticas = [];
let timerAutoSaveFin = null;

async function cargarFinanzas() {
  try {
    const json = await apiRequest('get_finanzas');
    if (json.data) {
      finanzas = {
        precio_venta_base: Number(json.data.precio_venta_base || 25000),
        retail_objetivo: Number(json.data.retail_objetivo || 40),
        gasto_agua: Number(json.data.gasto_agua || 0),
        gasto_luz: Number(json.data.gasto_luz || 0),
        gasto_gas: Number(json.data.gasto_gas || 0),
        gasto_otros: Number(json.data.gasto_otros || 0)
      };
      if (!document.getElementById('pedidoId').value) {
        document.getElementById('precioUnitario').value = Math.round(finanzas.precio_venta_base);
        actualizarTotalPreview();
      }
      sincronizarInputsFinanzas();
    }
  } catch (e) {
    mostrarErrorSistema('Error al cargar configuración financiera: ' + e.message);
  }
}

function sincronizarInputsFinanzas() {
  document.getElementById('finPrecioVenta').value = Math.round(finanzas.precio_venta_base || 0);
  document.getElementById('finRetailPct').value = Number(finanzas.retail_objetivo || 0).toFixed(1);
  document.getElementById('finAgua').value = Math.round(finanzas.gasto_agua || 0);
  document.getElementById('finLuz').value = Math.round(finanzas.gasto_luz || 0);
  document.getElementById('finGas').value = Math.round(finanzas.gasto_gas || 0);
  document.getElementById('finOtros').value = Math.round(finanzas.gasto_otros || 0);
}

function setEstadoFinanzas(texto, clase = 'bg-secondary') {
  const b = document.getElementById('badgeEstadoFinanzas');
  if (!b) return;
  b.textContent = texto;
  b.className = `badge ${clase}`;
}

async function guardarFinanzasEnBD(aplicarAlFormulario = false) {
  try {
    setEstadoFinanzas('Guardando...', 'bg-warning text-dark');
    await apiRequest('save_finanzas', 'POST', finanzas);
    setEstadoFinanzas('Guardado ✓', 'bg-success');
    if (aplicarAlFormulario && !document.getElementById('pedidoId').value) {
      document.getElementById('precioUnitario').value = Math.round(finanzas.precio_venta_base);
      actualizarTotalPreview();
    }
  } catch (e) {
    setEstadoFinanzas('Error al guardar', 'bg-danger');
    alert('Error al guardar finanzas: ' + e.message);
  }
}

function programarAutoGuardadoFinanzas() {
  setEstadoFinanzas('Cambios pendientes...', 'bg-warning text-dark');
  if (timerAutoSaveFin) clearTimeout(timerAutoSaveFin);
  timerAutoSaveFin = setTimeout(() => {
    guardarFinanzasEnBD(false);
  }, 800);
}

async function cargarIngredientes() {
  try {
    const json = await apiRequest('list_ingredientes');
    ingredientes = json.data || [];
    renderizarIngredientes();
  } catch (e) {
    mostrarErrorSistema('Error al cargar ingredientes: ' + e.message);
  }
}

function getTotalesVariables() {
  let subIng = 0, subEmp = 0;
  ingredientes.forEach(item => {
    const c = Number(item.costo_unitario || 0);
    if ((item.categoria || 'ingrediente') === 'empaque') subEmp += c;
    else subIng += c;
  });
  return { subIng, subEmp, totalVar: subIng + subEmp };
}

function getTotalGastosFijos() {
  return Number(finanzas.gasto_agua || 0)
    + Number(finanzas.gasto_luz || 0)
    + Number(finanzas.gasto_gas || 0)
    + Number(finanzas.gasto_otros || 0);
}

function renderizarIngredientes() {
  const tbody = document.getElementById('tbodyIngredientes');
  if (!tbody) return;
  if (!ingredientes.length) {
    tbody.innerHTML = '<tr><td colspan="4" class="text-center text-muted py-2">Sin insumos. Agrega ingredientes y empaques arriba o pulsa "Plantilla".</td></tr>';
  } else {
    tbody.innerHTML = ingredientes.map(ing => {
      const esEmp = (ing.categoria || 'ingrediente') === 'empaque';
      const badge = esEmp
        ? '<span class="badge bg-info text-dark">Empaque</span>'
        : '<span class="badge bg-warning text-dark">Ingred.</span>';
      return `
        <tr>
          <td>${badge}</td>
          <td>${escaparHTML(ing.nombre)}</td>
          <td class="text-end" style="width:110px;">
            <input type="number" class="form-control form-control-sm text-end py-0 px-1"
              value="${Number(ing.costo_unitario || 0)}" min="0" step="50"
              onchange="actualizarCostoIngrediente(${ing.id}, this.value)">
          </td>
          <td class="text-end">
            <button type="button" class="btn btn-outline-danger btn-sm py-0 px-1" onclick="eliminarIngrediente(${ing.id})">✕</button>
          </td>
        </tr>
      `;
    }).join('');
  }

  const { subIng, subEmp, totalVar } = getTotalesVariables();
  document.getElementById('tfootSubIng').textContent = formatearPesos(subIng);
  document.getElementById('tfootSubEmp').textContent = formatearPesos(subEmp);
  document.getElementById('tfootCostoUnit').textContent = formatearPesos(totalVar);
  recalcularEstadisticasYFinanzas('costos');
}

window.actualizarCostoIngrediente = async function(id, nuevoValor) {
  const ing = ingredientes.find(x => Number(x.id) === Number(id));
  if (!ing) return;
  const costo = Math.max(0, parseFloat(nuevoValor) || 0);
  try {
    await apiRequest('save_ingrediente', 'POST', {
      id: ing.id,
      categoria: ing.categoria || 'ingrediente',
      nombre: ing.nombre,
      costo_unitario: costo
    });
    await cargarIngredientes();
  } catch (e) {
    alert('Error al actualizar costo: ' + e.message);
  }
};

window.eliminarIngrediente = async function(id) {
  try {
    await apiRequest('delete_ingrediente', 'POST', { id });
    await cargarIngredientes();
  } catch (e) {
    alert('Error al eliminar insumo: ' + e.message);
  }
};

document.getElementById('formIngrediente').addEventListener('submit', async (e) => {
  e.preventDefault();
  const categoria = document.getElementById('ingCategoria').value;
  const nombre = document.getElementById('ingNombre').value.trim();
  const costo = parseFloat(document.getElementById('ingCosto').value);
  if (!nombre || isNaN(costo) || costo < 0) return;
  try {
    await apiRequest('save_ingrediente', 'POST', { categoria, nombre, costo_unitario: costo });
    document.getElementById('ingNombre').value = '';
    document.getElementById('ingCosto').value = '';
    await cargarIngredientes();
  } catch (err) {
    alert('Error al guardar insumo: ' + err.message);
  }
});

document.getElementById('btnPlantillaIngredientes').addEventListener('click', async () => {
  const ejemplos = [
    { categoria: 'ingrediente', nombre: 'Pan brioche', costo_unitario: 1500 },
    { categoria: 'ingrediente', nombre: 'Carne 150g', costo_unitario: 4500 },
    { categoria: 'ingrediente', nombre: 'Queso cheddar', costo_unitario: 1200 },
    { categoria: 'ingrediente', nombre: 'Tocineta, vegetales y salsas', costo_unitario: 1800 },
    { categoria: 'empaque', nombre: 'Caja / papel antigrasa', costo_unitario: 700 },
    { categoria: 'empaque', nombre: 'Bolsa, servilletas y salsas', costo_unitario: 400 }
  ];
  for (const ej of ejemplos) {
    await apiRequest('save_ingrediente', 'POST', ej);
  }
  await cargarIngredientes();
});

async function cargarPedidosParaEstadisticas() {
  const alcance = document.getElementById('estAlcance').value;
  if (alcance === 'todas') {
    const json = await apiRequest('list', 'GET', null, '&jornada_id=todas');
    pedidosEstadisticas = json.data || [];
  } else {
    pedidosEstadisticas = [...pedidos];
  }
  recalcularEstadisticasYFinanzas('datos');
}

function getMetricasBase() {
  const lista = pedidosEstadisticas || [];
  const clientesSet = new Set();
  let totalUnidades = 0;
  let totalIngresos = 0;

  lista.forEach(p => {
    const key = (p.telefono && p.telefono.trim()) ? p.telefono.trim() : (p.cliente_nombre || '').trim().toLowerCase();
    if (key) clientesSet.add(key);
    totalUnidades += Number(p.cantidad || 0);
    totalIngresos += Number(p.total || 0);
  });

  const { subIng, subEmp, totalVar } = getTotalesVariables();
  const totalFijos = getTotalGastosFijos();
  const fijoPorUnidad = totalUnidades > 0 ? totalFijos / totalUnidades : totalFijos;
  const costoTotalUnit = totalVar + fijoPorUnidad;
  const costosTotales = (totalUnidades * totalVar) + totalFijos;
  const gananciaReal = totalIngresos - costosTotales;
  const margenReal = totalIngresos > 0 ? (gananciaReal / totalIngresos) * 100 : 0;
  const precioPromReal = totalUnidades > 0 ? totalIngresos / totalUnidades : 0;

  return {
    lista,
    clientesCount: clientesSet.size,
    totalPedidos: lista.length,
    totalUnidades,
    totalIngresos,
    subIng,
    subEmp,
    costoVarUnit: totalVar,
    totalFijos,
    fijoPorUnidad,
    costoTotalUnit,
    costosTotales,
    gananciaReal,
    margenReal,
    precioPromReal
  };
}

function recalcularEstadisticasYFinanzas(origenCambio = 'datos') {
  const m = getMetricasBase();

  document.getElementById('estUnidades').textContent = m.totalUnidades;
  document.getElementById('estClientes').textContent = `${m.clientesCount} clientes / ${m.totalPedidos} ped.`;
  document.getElementById('estIngresos').textContent = formatearPesos(m.totalIngresos);
  document.getElementById('estPrecioPromReal').textContent = `Prom: ${formatearPesos(m.precioPromReal)}/u`;
  document.getElementById('estCostoVarUnit').textContent = formatearPesos(m.costoVarUnit);
  document.getElementById('estCostoTotalUnit').textContent = formatearPesos(m.costoTotalUnit);
  document.getElementById('estGastoFijoUnit').textContent = `Fijos: ${formatearPesos(m.fijoPorUnidad)}/u`;
  document.getElementById('estCostosTotales').textContent = formatearPesos(m.costosTotales);
  document.getElementById('estDesgloseCostos').textContent = `Var ${formatearPesos(m.totalUnidades * m.costoVarUnit)} + Fijos ${formatearPesos(m.totalFijos)}`;
  document.getElementById('estGananciaReal').textContent = formatearPesos(m.gananciaReal);
  document.getElementById('estMargenReal').textContent = `Retail real: ${m.margenReal.toFixed(1)}%`;
  document.getElementById('finTotalGastosFijos').textContent = `Total: ${formatearPesos(m.totalFijos)}`;

  const inpPrecio = document.getElementById('finPrecioVenta');
  const inpRetail = document.getElementById('finRetailPct');

  if (origenCambio === 'retail') {
    const retail = Math.max(0, Math.min(95, parseFloat(inpRetail.value) || 0));
    finanzas.retail_objetivo = retail;
    if (m.costoTotalUnit > 0) {
      const precioCalc = m.costoTotalUnit / (1 - (retail / 100));
      finanzas.precio_venta_base = Math.round(precioCalc / 100) * 100;
      inpPrecio.value = finanzas.precio_venta_base;
    }
  } else if (origenCambio === 'precio' || origenCambio === 'costos' || origenCambio === 'fijos') {
    const precio = Math.max(0, parseFloat(inpPrecio.value) || 0);
    finanzas.precio_venta_base = precio;
    if (precio > 0) {
      const retailCalc = ((precio - m.costoTotalUnit) / precio) * 100;
      finanzas.retail_objetivo = Math.max(0, Math.min(95, Number(retailCalc.toFixed(1))));
      inpRetail.value = retailCalc.toFixed(1);
    } else {
      finanzas.retail_objetivo = 0;
      inpRetail.value = '0.0';
    }
  } else {
    if (finanzas.precio_venta_base > 0 && m.costoTotalUnit > 0) {
      const retailCalc = ((finanzas.precio_venta_base - m.costoTotalUnit) / finanzas.precio_venta_base) * 100;
      inpRetail.value = retailCalc.toFixed(1);
    }
  }

  const precioSim = Number(finanzas.precio_venta_base || 0);
  const ganUnitSim = precioSim - m.costoTotalUnit;
  const markupSim = m.costoTotalUnit > 0 ? ((precioSim - m.costoTotalUnit) / m.costoTotalUnit) * 100 : 0;
  const utilidadProy = (precioSim * m.totalUnidades) - m.costosTotales;

  document.getElementById('simGananciaUnit').textContent = formatearPesos(ganUnitSim);
  document.getElementById('simGananciaUnit').className = `fw-bold fs-6 ${ganUnitSim >= 0 ? 'text-success' : 'text-danger'}`;
  document.getElementById('simMarkupPct').textContent = `${markupSim.toFixed(1)}%`;
  document.getElementById('simUtilidadProy').textContent = formatearPesos(utilidadProy);
  document.getElementById('simUtilidadProy').className = `fw-bold fs-6 ${utilidadProy >= 0 ? 'text-primary' : 'text-danger'}`;

  renderizarHistograma(m.lista);
}

document.getElementById('finRetailPct').addEventListener('input', () => {
  recalcularEstadisticasYFinanzas('retail');
  programarAutoGuardadoFinanzas();
});

document.getElementById('finPrecioVenta').addEventListener('input', () => {
  recalcularEstadisticasYFinanzas('precio');
  programarAutoGuardadoFinanzas();
});

document.querySelectorAll('.input-gasto-fijo').forEach(el => {
  el.addEventListener('input', () => {
    finanzas.gasto_agua = Math.max(0, parseFloat(document.getElementById('finAgua').value) || 0);
    finanzas.gasto_luz = Math.max(0, parseFloat(document.getElementById('finLuz').value) || 0);
    finanzas.gasto_gas = Math.max(0, parseFloat(document.getElementById('finGas').value) || 0);
    finanzas.gasto_otros = Math.max(0, parseFloat(document.getElementById('finOtros').value) || 0);
    recalcularEstadisticasYFinanzas('fijos');
    programarAutoGuardadoFinanzas();
  });
});

document.getElementById('btnGuardarYAplicarPrecio').addEventListener('click', async () => {
  finanzas.precio_venta_base = Math.max(0, parseFloat(document.getElementById('finPrecioVenta').value) || 0);
  finanzas.retail_objetivo = Math.max(0, Math.min(95, parseFloat(document.getElementById('finRetailPct').value) || 0));
  finanzas.gasto_agua = Math.max(0, parseFloat(document.getElementById('finAgua').value) || 0);
  finanzas.gasto_luz = Math.max(0, parseFloat(document.getElementById('finLuz').value) || 0);
  finanzas.gasto_gas = Math.max(0, parseFloat(document.getElementById('finGas').value) || 0);
  finanzas.gasto_otros = Math.max(0, parseFloat(document.getElementById('finOtros').value) || 0);
  await guardarFinanzasEnBD(true);
});

// ================= AGRUPACIÓN POR SEMANA Y HISTOGRAMA =================
function obtenerInfoSemana(fechaISO) {
  if (!fechaISO || !/^\d{4}-\d{2}-\d{2}$/.test(fechaISO)) {
    return { key: '0000-S00', label: 'Sin fecha', inicio: '', fin: '' };
  }
  const [y, m, d] = fechaISO.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dayNum = dt.getUTCDay() || 7;
  const lunes = new Date(dt);
  lunes.setUTCDate(dt.getUTCDate() - (dayNum - 1));
  const domingo = new Date(lunes);
  domingo.setUTCDate(lunes.getUTCDate() + 6);

  const jueves = new Date(dt);
  jueves.setUTCDate(dt.getUTCDate() + 4 - dayNum);
  const inicioAnio = new Date(Date.UTC(jueves.getUTCFullYear(), 0, 1));
  const semana = Math.ceil((((jueves - inicioAnio) / 86400000) + 1) / 7);
  const anioISO = jueves.getUTCFullYear();
  const semStr = String(semana).padStart(2, '0');

  const meses = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
  const fmtCorta = (f) => `${String(f.getUTCDate()).padStart(2, '0')} ${meses[f.getUTCMonth()]}`;
  const fmtISO = (f) => f.toISOString().slice(0, 10);

  return {
    key: `${anioISO}-S${semStr}`,
    label: `S${semStr} (${fmtCorta(lunes)} - ${fmtCorta(domingo)})`,
    inicio: fmtISO(lunes),
    fin: fmtISO(domingo)
  };
}

function agruparVentasPorSemana(lista) {
  const mapaSem = {};
  lista.forEach(p => {
    const info = obtenerInfoSemana(p.fecha_pedido);
    if (!mapaSem[info.key]) {
      mapaSem[info.key] = {
        key: info.key,
        label: info.label,
        rango: info.inicio ? `${info.inicio} a ${info.fin}` : 'Sin fecha',
        pedidos: 0,
        unidades: 0,
        ingresos: 0
      };
    }
    mapaSem[info.key].pedidos += 1;
    mapaSem[info.key].unidades += Number(p.cantidad || 0);
    mapaSem[info.key].ingresos += Number(p.total || 0);
  });
  return Object.values(mapaSem).sort((a, b) => a.key.localeCompare(b.key));
}

function renderizarHistograma(lista) {
  const canvas = document.getElementById('canvasHistograma');
  if (!canvas || typeof Chart === 'undefined') return;
  const tipo = document.getElementById('estTipoGrafico').value;
  const titulo = document.getElementById('tituloHistograma');

  let labels = [];
  let valores = [];
  let metaExtra = [];
  let labelSerie = 'Hamburguesas vendidas';

  if (tipo === 'semana') {
    titulo.textContent = 'Histograma de Ventas por Semana';
    const semanas = agruparVentasPorSemana(lista);
    labels = semanas.map(s => s.label);
    valores = semanas.map(s => s.unidades);
    metaExtra = semanas.map(s => `${s.pedidos} ped. | Ventas: ${formatearPesos(s.ingresos)}`);
    labelSerie = 'Hamburguesas vendidas / semana';
  } else if (tipo === 'fecha') {
    titulo.textContent = 'Histograma de Ventas por Día / Fecha';
    const mapaDia = {};
    lista.forEach(p => {
      const f = p.fecha_pedido || 'Sin fecha';
      if (!mapaDia[f]) mapaDia[f] = { u: 0, ing: 0, ped: 0 };
      mapaDia[f].u += Number(p.cantidad || 0);
      mapaDia[f].ing += Number(p.total || 0);
      mapaDia[f].ped += 1;
    });
    const entradas = Object.entries(mapaDia).sort((a, b) => a[0].localeCompare(b[0]));
    labels = entradas.map(e => e[0]);
    valores = entradas.map(e => e[1].u);
    metaExtra = entradas.map(e => `${e[1].ped} ped. | Ventas: ${formatearPesos(e[1].ing)}`);
    labelSerie = 'Hamburguesas vendidas / día';
  } else {
    titulo.textContent = 'Top 10 Barrios con Más Pedidos';
    const mapaBarrio = {};
    lista.forEach(p => {
      const b = (p.barrio || 'Sin barrio').trim();
      if (!mapaBarrio[b]) mapaBarrio[b] = { ped: 0, u: 0, ing: 0 };
      mapaBarrio[b].ped += 1;
      mapaBarrio[b].u += Number(p.cantidad || 0);
      mapaBarrio[b].ing += Number(p.total || 0);
    });
    const entradas = Object.entries(mapaBarrio).sort((a, b) => b[1].u - a[1].u).slice(0, 10);
    labels = entradas.map(e => e[0]);
    valores = entradas.map(e => e[1].u);
    metaExtra = entradas.map(e => `${e[1].ped} ped. | Ventas: ${formatearPesos(e[1].ing)}`);
    labelSerie = 'Hamburguesas vendidas / barrio';
  }

  if (chartHistograma) chartHistograma.destroy();
  chartHistograma = new Chart(canvas, {
    type: 'bar',
    data: {
      labels,
      datasets: [{
        label: labelSerie,
        data: valores,
        backgroundColor: 'rgba(13, 110, 253, 0.78)',
        borderColor: 'rgba(13, 110, 253, 1)',
        borderWidth: 1,
        borderRadius: 6
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        tooltip: {
          callbacks: {
            afterLabel: (ctx) => metaExtra[ctx.dataIndex] || ''
          }
        }
      },
      scales: {
        y: { beginAtZero: true, ticks: { precision: 0 } }
      }
    }
  });
}

document.getElementById('btnAbrirEstadisticas').addEventListener('click', async () => {
  await cargarFinanzas();
  await cargarIngredientes();
  await cargarPedidosParaEstadisticas();
  modalEstadisticas.show();
});

document.getElementById('estAlcance').addEventListener('change', cargarPedidosParaEstadisticas);
document.getElementById('estTipoGrafico').addEventListener('change', () => renderizarHistograma(pedidosEstadisticas));

// ================= EXPORTAR EXCEL (.xlsx) =================
document.getElementById('btnExportarExcel').addEventListener('click', () => {
  if (typeof XLSX === 'undefined') {
    return alert('La librería de Excel aún está cargando. Intenta en un segundo.');
  }
  const m = getMetricasBase();
  const semanas = agruparVentasPorSemana(m.lista);
  const precioSim = Number(finanzas.precio_venta_base || 0);
  const retailSim = precioSim > 0 ? ((precioSim - m.costoTotalUnit) / precioSim) * 100 : 0;
  const utilidadProy = (precioSim * m.totalUnidades) - m.costosTotales;

  const wb = XLSX.utils.book_new();

  // Hoja 1: Resumen y Rentabilidad
  const resumenRows = [
    ['Métrica Financiera / Operativa', 'Valor'],
    ['Fecha de exportación', new Date().toLocaleString('es-CO')],
    ['Alcance del reporte', document.getElementById('estAlcance').value === 'todas' ? 'Todas las jornadas' : 'Jornada actual'],
    ['Clientes únicos (Personas)', m.clientesCount],
    ['Total de pedidos', m.totalPedidos],
    ['Total hamburguesas vendidas', m.totalUnidades],
    ['Ingresos reales por ventas (COP)', m.totalIngresos],
    ['Precio promedio real vendido (COP)', Math.round(m.precioPromReal)],
    ['', ''],
    ['COSTOS VARIABLES Y FIJOS', ''],
    ['Costo Ingredientes por hamburguesa (COP)', m.subIng],
    ['Costo Empaques por hamburguesa (COP)', m.subEmp],
    ['Total Costo Variable por hamburguesa (COP)', m.costoVarUnit],
    ['Total Gastos Fijos del período (Agua+Luz+Gas+Otros) (COP)', m.totalFijos],
    ['Gasto Fijo prorrateado por hamburguesa (COP)', Math.round(m.fijoPorUnidad)],
    ['Costo Total real por hamburguesa (COP)', Math.round(m.costoTotalUnit)],
    ['Costos Totales del período (COP)', Math.round(m.costosTotales)],
    ['', ''],
    ['RENTABILIDAD Y RETAIL', ''],
    ['Utilidad Neta Real (COP)', Math.round(m.gananciaReal)],
    ['Retail / Margen Real (%)', Number(m.margenReal.toFixed(2))],
    ['Precio de venta configurado (COP)', Math.round(precioSim)],
    ['Retail / Margen configurado (%)', Number(retailSim.toFixed(2))],
    ['Ganancia unitaria con precio configurado (COP)', Math.round(precioSim - m.costoTotalUnit)],
    ['Utilidad proyectada con precio configurado (COP)', Math.round(utilidadProy)]
  ];
  const wsResumen = XLSX.utils.aoa_to_sheet(resumenRows);
  wsResumen['!cols'] = [{ wch: 52 }, { wch: 24 }];
  XLSX.utils.book_append_sheet(wb, wsResumen, 'Resumen_Rentabilidad');

  // Hoja 2: Ingredientes y Empaques
  const ingRows = [
    ['Categoría', 'Concepto', 'Costo Unitario (COP)'],
    ...ingredientes.map(i => [
      (i.categoria || 'ingrediente') === 'empaque' ? 'Empaque' : 'Ingrediente',
      i.nombre,
      Number(i.costo_unitario || 0)
    ]),
    ['', 'Subtotal Ingredientes', m.subIng],
    ['', 'Subtotal Empaques', m.subEmp],
    ['', 'TOTAL COSTO VARIABLE POR UNIDAD', m.costoVarUnit]
  ];
  const wsIng = XLSX.utils.aoa_to_sheet(ingRows);
  wsIng['!cols'] = [{ wch: 16 }, { wch: 36 }, { wch: 22 }];
  XLSX.utils.book_append_sheet(wb, wsIng, 'Insumos_y_Empaques');

  // Hoja 3: Gastos Fijos
  const fijosRows = [
    ['Concepto de Gasto Fijo', 'Valor (COP)'],
    ['Agua', Number(finanzas.gasto_agua || 0)],
    ['Luz', Number(finanzas.gasto_luz || 0)],
    ['Gas', Number(finanzas.gasto_gas || 0)],
    ['Otros gastos fijos', Number(finanzas.gasto_otros || 0)],
    ['TOTAL GASTOS FIJOS', m.totalFijos]
  ];
  const wsFijos = XLSX.utils.aoa_to_sheet(fijosRows);
  wsFijos['!cols'] = [{ wch: 28 }, { wch: 20 }];
  XLSX.utils.book_append_sheet(wb, wsFijos, 'Gastos_Fijos');

  // Hoja 4: Ventas por Semana (Datos del Histograma)
  const semRows = [
    ['Semana ISO', 'Rango de Fechas', 'Pedidos', 'Hamburguesas Vendidas', 'Ingresos (COP)', 'Costo Variable Total (COP)', 'Margen Bruto (COP)'],
    ...semanas.map(s => [
      s.key,
      s.rango,
      s.pedidos,
      s.unidades,
      s.ingresos,
      s.unidades * m.costoVarUnit,
      s.ingresos - (s.unidades * m.costoVarUnit)
    ])
  ];
  const wsSem = XLSX.utils.aoa_to_sheet(semRows);
  wsSem['!cols'] = [{ wch: 14 }, { wch: 26 }, { wch: 12 }, { wch: 22 }, { wch: 18 }, { wch: 24 }, { wch: 20 }];
  XLSX.utils.book_append_sheet(wb, wsSem, 'Ventas_Por_Semana');

  // Hoja 5: Detalle de Pedidos
  const pedRows = m.lista.map(p => ({
    ID: p.id,
    Fecha: p.fecha_pedido,
    Semana: obtenerInfoSemana(p.fecha_pedido).key,
    Cliente: p.cliente_nombre,
    Telefono: p.telefono,
    Barrio: p.barrio,
    Direccion: p.direccion,
    Cantidad: Number(p.cantidad || 0),
    Precio_Unitario: Number(p.precio_unitario || 0),
    Total: Number(p.total || 0),
    Pagado: Number(p.pagado) === 1 ? 'Sí' : 'No',
    Metodo_Pago: p.metodo_pago,
    Entregado: Number(p.entregado) === 1 ? 'Sí' : 'No',
    Observaciones: p.observaciones || ''
  }));
  const wsPed = XLSX.utils.json_to_sheet(pedRows);
  wsPed['!cols'] = [
    { wch: 8 }, { wch: 12 }, { wch: 12 }, { wch: 24 }, { wch: 16 },
    { wch: 20 }, { wch: 26 }, { wch: 10 }, { wch: 15 }, { wch: 15 },
    { wch: 10 }, { wch: 14 }, { wch: 12 }, { wch: 30 }
  ];
  XLSX.utils.book_append_sheet(wb, wsPed, 'Detalle_Pedidos');

  const fechaHoy = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `Reporte_Hamburguesas_Rentabilidad_${fechaHoy}.xlsx`);
});

// Cargar precio base y finanzas al arrancar la app
cargarFinanzas();