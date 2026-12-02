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

// ================= COCINA EN MYSQL (ARRASTRABLE + BOTÓN) =================
function setModoCocina(activo) {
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
    }
  } catch (e) {
    mostrarErrorSistema('Error al cargar cocina: ' + e.message);
  }
  dibujarCocina();
  mapa.setView([cocina.lat, cocina.lng], 14);
}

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
      <tr class="${entregado ? 'table-secondary opacity-75' : ''}">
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
            <button type="button" class="btn btn-outline-secondary" onclick="toggleEntregado(${p.id}, ${entregado ? 0 : 1})">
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
  document.getElementById('precioUnitario').value = 25000;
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

function ordenarLocalmente(origen, puntos) {
  const pendientes = [...puntos];
  const ordenados = [];
  let actual = origen;
  let km = 0;
  while (pendientes.length) {
    let idxMin = 0, distMin = Infinity;
    pendientes.forEach((p, i) => {
      const d = distanciaKm(actual, { lat: Number(p.latitud), lng: Number(p.longitud) });
      if (d < distMin) { distMin = d; idxMin = i; }
    });
    const sig = pendientes.splice(idxMin, 1)[0];
    ordenados.push(sig);
    km += distMin;
    actual = { lat: Number(sig.latitud), lng: Number(sig.longitud) };
  }
  return { ordenados, km };
}

document.getElementById('btnOptimizarRuta').addEventListener('click', async () => {
  const elegibles = pedidos.filter(p => Number.isFinite(parseFloat(p.latitud)) && Number.isFinite(parseFloat(p.longitud)) && Number(p.entregado) === 0);
  if (elegibles.length === 0) {
    return alert('No hay pedidos pendientes con ubicación en el mapa.');
  }

  let ordenados = [];
  let kmTotal = 0;
  let geometriaRuta = null;

  try {
    const coords = [`${cocina.lng},${cocina.lat}`].concat(
      elegibles.map(p => `${p.longitud},${p.latitud}`)
    ).join(';');
    const url = `https://router.project-osrm.org/trip/v1/driving/${coords}?source=first&roundtrip=false&geometries=geojson&overview=full`;
    const res = await fetch(url);
    const data = await res.json();

    if (data.code === 'Ok' && data.trips && data.trips.length) {
      kmTotal = data.trips[0].distance / 1000;
      geometriaRuta = data.trips[0].geometry.coordinates.map(c => [c[1], c[0]]);
      const wpConIndex = data.waypoints
        .map((w, idx) => ({ idx, order: w.waypoint_index }))
        .filter(w => w.idx > 0)
        .sort((a, b) => a.order - b.order);
      ordenados = wpConIndex.map(w => elegibles[w.idx - 1]);
    } else {
      throw new Error('OSRM no disponible');
    }
  } catch (e) {
    const resLocal = ordenarLocalmente(cocina, elegibles);
    ordenados = resLocal.ordenados;
    kmTotal = resLocal.km;
    geometriaRuta = [[cocina.lat, cocina.lng], ...ordenados.map(p => [Number(p.latitud), Number(p.longitud)])];
  }

  const ordenesPayload = ordenados.map((p, i) => ({ id: p.id, orden: i + 1 }));
  await apiRequest('save_order', 'POST', { ordenes: ordenesPayload });

  if (lineaRuta) mapa.removeLayer(lineaRuta);
  lineaRuta = L.polyline(geometriaRuta, { color: '#0d6efd', weight: 4, opacity: 0.85 }).addTo(mapa);
  mapa.fitBounds(lineaRuta.getBounds(), { padding: [30, 30] });

  const cont = document.getElementById('contenedorBotonesMaps');
  cont.innerHTML = '';
  const tamanoTanda = 10;
  let origenTanda = `${cocina.lat},${cocina.lng}`;

  for (let i = 0; i < ordenados.length; i += tamanoTanda) {
    const bloque = ordenados.slice(i, i + tamanoTanda);
    const destino = `${bloque[bloque.length - 1].latitud},${bloque[bloque.length - 1].longitud}`;
    const intermedios = bloque.slice(0, -1).map(p => `${p.latitud},${p.longitud}`).join('|');
    const gmapsUrl = `https://www.google.com/maps/dir/?api=1&origin=${origenTanda}&destination=${destino}${intermedios ? '&waypoints=' + encodeURIComponent(intermedios) : ''}&travelmode=driving`;

    const a = document.createElement('a');
    a.href = gmapsUrl;
    a.target = '_blank';
    a.className = 'btn btn-success btn-sm fw-bold';
    a.textContent = ordenados.length > tamanoTanda
      ? `Google Maps (Tanda ${Math.floor(i / tamanoTanda) + 1})`
      : 'Abrir en Google Maps';
    cont.appendChild(a);
    origenTanda = destino;
  }

  const resumen = document.getElementById('resumenRuta');
  resumen.classList.remove('d-none');
  resumen.innerHTML = `<strong>Ruta optimizada:</strong> ${ordenados.length} entregas ordenadas — Distancia aprox: <strong>${kmTotal.toFixed(1)} km</strong>.`;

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
