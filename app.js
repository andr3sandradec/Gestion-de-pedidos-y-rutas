const API_URL = 'api.php';
let pedidos = [];
let filtroActual = 'todos';
let modoFijarCocina = false;

let cocina = JSON.parse(localStorage.getItem('ubicacion_cocina_cali')) || {
  lat: 3.4516,
  lng: -76.5320
};

// Capas de mapa: Calles y Satélite (para ver la casa exacta)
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
  zoom: 15,
  layers: [capaCalles]
});

// Botón en la esquina superior derecha del mapa para cambiar entre Calles y Satélite
L.control.layers({ 'Calles': capaCalles, 'Satélite (Casas)': capaSatelite }).addTo(mapa);

const capaMarcadores = L.layerGroup().addTo(mapa);
let marcadorTemporal = null;
let circuloMargen = null;
let marcadorCocina = null;
let lineaRuta = null;

function formatearPesos(valor) {
  return '$' + Number(valor || 0).toLocaleString('es-CO', { maximumFractionDigits: 0 });
}

function dobleConfirmacion(paso1, paso2) {
  if (!confirm(paso1)) return false;
  return confirm(paso2);
}

function dibujarCocina() {
  if (marcadorCocina) mapa.removeLayer(marcadorCocina);
  marcadorCocina = L.circleMarker([cocina.lat, cocina.lng], {
    radius: 10, color: '#fff', fillColor: '#0d6efd', fillOpacity: 1, weight: 3
  }).addTo(mapa).bindPopup('<strong>Punto de Salida (Cocina)</strong>');
  document.getElementById('infoCocina').textContent =
    `(Cocina: ${cocina.lat.toFixed(4)}, ${cocina.lng.toFixed(4)})`;
}
dibujarCocina();

// Consulta dirección exacta de casa (ArcGIS + respaldo Nominatim zoom 18)
async function detectarDireccionExacta(lat, lng) {
  document.getElementById('latitud').value = lat.toFixed(6);
  document.getElementById('longitud').value = lng.toFixed(6);
  document.getElementById('estadoUbicacion').textContent = 'Detectando dirección exacta de la casa...';

  let barrioDetectado = '';
  let direccionDetectada = '';

  // 1. Intentar con ArcGIS (mejor nomenclatura de casas y "Oeste/Norte" en Cali)
  try {
    const resArc = await fetch(
      `https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/reverseGeocode?f=pjson&langCode=es&featureTypes=PointAddress,StreetAddress,POI&location=${lng},${lat}`
    );
    const dataArc = await resArc.json();
    if (dataArc && dataArc.address) {
      const a = dataArc.address;
      direccionDetectada = a.Address || a.ShortLabel || '';
      barrioDetectado = a.Neighborhood || a.District || '';
    }
  } catch (e) { /* pasa al respaldo */ }

  // 2. Complementar o respaldar con Nominatim (zoom=18 para nivel de edificio/casa)
  if (!direccionDetectada || !barrioDetectado) {
    try {
      const resNom = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1&accept-language=es`
      );
      const dataNom = await resNom.json();
      const addr = dataNom.address || {};

      if (!barrioDetectado) {
        barrioDetectado = addr.neighbourhood || addr.suburb || addr.quarter || addr.residential || addr.city_district || '';
      }
      if (!direccionDetectada) {
        const calle = addr.road || addr.pedestrian || '';
        const numero = addr.house_number ? ` # ${addr.house_number}` : '';
        const edificio = addr.building || addr.amenity || '';
        direccionDetectada = [edificio, `${calle}${numero}`.trim()].filter(Boolean).join(' - ');
      }
    } catch (e) { /* sin conexión */ }
  }

  if (barrioDetectado) document.getElementById('barrio').value = barrioDetectado;
  if (direccionDetectada) document.getElementById('direccion').value = direccionDetectada;

  const texto = `
    <strong>${barrioDetectado || 'Cali'}</strong><br>
    ${direccionDetectada || 'Punto exacto marcado'}<br>
    <small class="text-muted">Arrastra el pin para afinar la puerta (margen 15m)</small>
  `;
  marcarPuntoConMargen(lat, lng, texto);
  document.getElementById('estadoUbicacion').textContent =
    'Dirección detectada. Si es conjunto/apto, agrega torre o casa al final.';
}

// Pin arrastrable + margen visual preciso de 15 metros (tamaño de una casa)
function marcarPuntoConMargen(lat, lng, textoPopup) {
  if (marcadorTemporal) mapa.removeLayer(marcadorTemporal);
  if (circuloMargen) mapa.removeLayer(circuloMargen);

  circuloMargen = L.circle([lat, lng], {
    radius: 15,
    color: '#0d6efd',
    fillColor: '#0d6efd',
    fillOpacity: 0.22,
    weight: 2
  }).addTo(mapa);

  marcadorTemporal = L.marker([lat, lng], { draggable: true })
    .addTo(mapa)
    .bindPopup(textoPopup)
    .openPopup();

  // Al arrastrar el pin a la casa exacta, recalcula la dirección
  marcadorTemporal.on('dragend', (ev) => {
    const pos = ev.target.getLatLng();
    detectarDireccionExacta(pos.lat, pos.lng);
  });
}

// Clic en el mapa
mapa.on('click', (e) => {
  const { lat, lng } = e.latlng;
  if (modoFijarCocina) {
    cocina = { lat, lng };
    localStorage.setItem('ubicacion_cocina_cali', JSON.stringify(cocina));
    dibujarCocina();
    modoFijarCocina = false;
    document.getElementById('btnFijarCocina').classList.remove('btn-primary');
    document.getElementById('btnFijarCocina').classList.add('btn-outline-secondary');
    return;
  }
  detectarDireccionExacta(lat, lng);
});

// Normaliza abreviaturas típicas de Cali (Cra, Cll, Av, # pegado, etc.)
function normalizarDireccionCali(texto) {
  return texto
    .replace(/\b(cra|kr|krr|carr)\.?/gi, 'Carrera')
    .replace(/\b(cll|cl)\.?/gi, 'Calle')
    .replace(/\b(av|avda)\.?/gi, 'Avenida')
    .replace(/\b(tv|transv)\.?/gi, 'Transversal')
    .replace(/\b(dg|diag)\.?/gi, 'Diagonal')
    .replace(/\b(no\.?|nro\.?)/gi, '#')
    .replace(/\s*#\s*/g, ' # ') // separa el # si viene pegado (ej: 12#70-34 -> 12 # 70-34)
    .replace(/\s+/g, ' ')
    .trim();
}

// Buscar dirección escrita con máxima exactitud SOLO en Cali
document.getElementById('btnBuscarDir').addEventListener('click', async () => {
  const dirRaw = document.getElementById('direccion').value.trim();
  const barrio = document.getElementById('barrio').value.trim();
  if (!dirRaw && !barrio) return alert('Escribe al menos la dirección o el barrio.');

  const dirLimpia = normalizarDireccionCali(dirRaw);
  document.getElementById('estadoUbicacion').textContent = 'Buscando dirección exacta en Cali...';

  // Límites geográficos exclusivos de Santiago de Cali
  const CALI_EXTENT = '-76.60,3.33,-76.46,3.51';
  const consultaCompleta = [dirLimpia, barrio, 'Cali, Valle del Cauca, Colombia'].filter(Boolean).join(', ');

  let lat = null, lng = null, etiqueta = '';

  // 1. Motor principal: ArcGIS (entiende placas #70-34, Oeste, Norte y barrios de Cali)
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
  } catch (e) { /* pasa al respaldo */ }

  // 2. Respaldo: Nominatim restringido estrictamente al recuadro de Cali (bounded=1)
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
    } catch (e) { /* sin resultados */ }
  }

  if (lat === null) {
    document.getElementById('estadoUbicacion').textContent = 'No se encontró exacta. Acerca el mapa y toca la casa.';
    return alert('No se encontró esa placa exacta en Cali. Prueba escribiendo solo el cruce (ej: Carrera 1A con Calle 70) o toca la casa en el mapa.');
  }

  document.getElementById('latitud').value = lat.toFixed(6);
  document.getElementById('longitud').value = lng.toFixed(6);
  mapa.setView([lat, lng], 18); // Zoom máximo para ver la casa exacta
  marcarPuntoConMargen(lat, lng, `<strong>${etiqueta}</strong><br><small>Si quedó a unos metros, arrastra el pin a la puerta.</small>`);
  document.getElementById('estadoUbicacion').textContent = `Ubicado en: ${etiqueta}`;
});

function actualizarTotalPreview() {
  const cant = parseInt(document.getElementById('cantidad').value) || 0;
  const precio = parseFloat(document.getElementById('precioUnitario').value) || 0;
  document.getElementById('totalPreview').value = formatearPesos(cant * precio);
}
document.getElementById('cantidad').addEventListener('input', actualizarTotalPreview);
document.getElementById('precioUnitario').addEventListener('input', actualizarTotalPreview);

const inputFecha = document.getElementById('filtroFecha');
inputFecha.value = new Date().toISOString().split('T')[0];
inputFecha.addEventListener('change', cargarPedidos);
document.getElementById('btnVerTodasFechas').addEventListener('click', () => {
  inputFecha.value = '';
  cargarPedidos();
});

async function cargarPedidos() {
  const fecha = inputFecha.value;
  const url = fecha ? `${API_URL}?action=list&fecha=${fecha}` : `${API_URL}?action=list`;
  const res = await fetch(url);
  const json = await res.json();
  if (!json.ok) return alert('Error al cargar pedidos');
  pedidos = json.data;
  renderizarTodo();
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
    const tieneCoords = p.latitud && p.longitud;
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
          <span class="fw-bold">${p.cantidad}x</span> Hamburguesa(s)<br>
          <span class="fw-bold text-dark">${formatearPesos(p.total)}</span>
        </td>
        <td>
          ${pagado
            ? `<span class="badge badge-pagado">Pagó (${escaparHTML(p.metodo_pago)})</span>`
            : `<span class="badge badge-pendiente">Sin pagar</span>`
          }
          <div class="mt-1 d-flex flex-column gap-1">
            ${pagado
              ? `<button class="btn btn-link btn-sm p-0 text-danger text-start text-decoration-none" onclick="desmarcarPago(${p.id})">Quitar pago</button>`
              : `<button class="btn btn-link btn-sm p-0 text-success text-start text-decoration-none fw-semibold" onclick="abrirPagoRapido(${p.id})">+ Registrar pago</button>`
            }
            <button class="btn btn-link btn-sm p-0 text-primary text-start text-decoration-none" onclick="abrirComprobante(${p.id})">
              ${p.comprobante ? '📷 Ver comprobante' : '📎 Subir foto'}
            </button>
          </div>
        </td>
        <td class="small">${p.observaciones ? escaparHTML(p.observaciones) : '<span class="text-muted">Ninguna</span>'}</td>
        <td class="text-end">
          <div class="btn-group btn-group-sm flex-wrap">
            ${wazeLink}
            <button class="btn btn-outline-success" onclick="abrirFactura(${p.id})">Factura</button>
            <button class="btn btn-outline-secondary" onclick="toggleEntregado(${p.id}, ${entregado ? 0 : 1})">
              ${entregado ? '✓ Entregado' : 'Entregar'}
            </button>
            <button class="btn btn-outline-primary" onclick="editarPedido(${p.id})">Editar</button>
            <button class="btn btn-outline-danger" onclick="eliminarPedido(${p.id})">X</button>
          </div>
        </td>
      </tr>
    `;
  }).join('');
}

// Marcadores: AMARILLO si ya pagó, ROJO si no ha pagado
function renderizarMarcadores() {
  capaMarcadores.clearLayers();
  pedidos.forEach(p => {
    if (!p.latitud || !p.longitud) return;
    const pagado = Number(p.pagado) === 1;
    const colorFondo = pagado ? '#ffc107' : '#dc3545';
    const colorTexto = pagado ? '#111111' : '#ffffff';
    let marker;

    if (p.orden_ruta) {
      const icono = L.divIcon({
        className: '',
        html: `<div class="pin-numero" style="background:${colorFondo};color:${colorTexto}">${p.orden_ruta}</div>`,
        iconSize: [28, 28],
        iconAnchor: [14, 14]
      });
      marker = L.marker([p.latitud, p.longitud], { icon: icono });
    } else {
      marker = L.circleMarker([p.latitud, p.longitud], {
        radius: 9,
        color: '#111',
        weight: 2,
        fillColor: colorFondo,
        fillOpacity: 0.95
      });
    }

    marker.bindPopup(`
      <strong>${escaparHTML(p.cliente_nombre)}</strong><br>
      ${escaparHTML(p.barrio)} - ${escaparHTML(p.direccion)}<br>
      ${p.cantidad} hamb. (${formatearPesos(p.total)})<br>
      Estado: <strong>${pagado ? 'Pagó (' + p.metodo_pago + ')' : 'Sin pagar'}</strong>
    `);
    marker.addTo(capaMarcadores);
  });
}

// Guardar o Editar pedido (con doble confirmación al editar)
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
    fecha_pedido: inputFecha.value || new Date().toISOString().split('T')[0]
  };

  const action = id ? 'update' : 'create';
  const res = await fetch(`${API_URL}?action=${action}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const json = await res.json();
  if (!json.ok) return alert('Error al guardar: ' + json.error);

  limpiarFormulario();
  cargarPedidos();
});

function editarPedido(id) {
  const p = pedidos.find(x => Number(x.id) === Number(id));
  if (!p) return;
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
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function limpiarFormulario() {
  document.getElementById('formPedido').reset();
  document.getElementById('pedidoId').value = '';
  document.getElementById('precioUnitario').value = 25000;
  document.getElementById('tituloFormulario').textContent = 'Nuevo Pedido';
  document.getElementById('btnGuardar').textContent = 'Guardar Pedido';
  document.getElementById('btnCancelarEdicion').classList.add('d-none');
  document.getElementById('estadoUbicacion').textContent = 'Haz clic en el mapa para detectar barrio y dirección automáticamente.';
  if (marcadorTemporal) mapa.removeLayer(marcadorTemporal);
  if (circuloMargen) mapa.removeLayer(circuloMargen);
  actualizarTotalPreview();
}
document.getElementById('btnCancelarEdicion').addEventListener('click', limpiarFormulario);

async function eliminarPedido(id) {
  const ok = dobleConfirmacion(
    `¿Seguro que deseas BORRAR el pedido #${id}?`,
    `Segunda confirmación: Esta acción no se puede deshacer. ¿Eliminar definitivamente el pedido #${id}?`
  );
  if (!ok) return;

  await fetch(`${API_URL}?action=delete`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id })
  });
  cargarPedidos();
}

// ================= PAGO + COMPROBANTE (CON DOBLE CONFIRMACIÓN) =================
const modalPagoRapido = new bootstrap.Modal(document.getElementById('modalPagoRapido'));
function abrirPagoRapido(id) {
  document.getElementById('pagoRapidoId').value = id;
  document.getElementById('pagoRapidoFoto').value = '';
  modalPagoRapido.show();
}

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

  await fetch(`${API_URL}?action=toggle_pago`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id, pagado: true, metodo_pago })
  });

  if (archivo) {
    const up = await subirFotoComprobante(id, archivo);
    if (!up.ok) alert('Pago guardado, pero hubo un error con la foto: ' + up.error);
  }

  modalPagoRapido.hide();
  cargarPedidos();
});

async function desmarcarPago(id) {
  const ok = dobleConfirmacion(
    `¿Seguro que deseas quitar el pago del pedido #${id}?`,
    `Segunda confirmación: El pedido #${id} volverá a aparecer como SIN PAGAR (rojo). ¿Continuar?`
  );
  if (!ok) return;

  await fetch(`${API_URL}?action=toggle_pago`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id, pagado: false, metodo_pago: 'Pendiente' })
  });
  cargarPedidos();
}

async function toggleEntregado(id, estado) {
  const texto = estado ? 'ENTREGADO' : 'PENDIENTE DE ENTREGA';
  const ok = dobleConfirmacion(
    `¿Marcar el pedido #${id} como ${texto}?`,
    `Segunda confirmación: ¿Confirmas cambiar el estado de entrega del pedido #${id} a ${texto}?`
  );
  if (!ok) return;

  await fetch(`${API_URL}?action=toggle_entrega`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id, entregado: estado })
  });
  cargarPedidos();
}

// Modal Ver / Subir Comprobante
const modalComprobante = new bootstrap.Modal(document.getElementById('modalComprobante'));
function abrirComprobante(id) {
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
}

document.getElementById('btnSubirCompNuevo').addEventListener('click', async () => {
  const id = document.getElementById('compIdHidden').value;
  const archivo = document.getElementById('compArchivoNuevo').files[0];
  if (!archivo) return alert('Selecciona una imagen primero.');

  const up = await subirFotoComprobante(id, archivo);
  if (!up.ok) return alert('Error al subir foto: ' + up.error);

  await cargarPedidos();
  abrirComprobante(id);
});

// Filtros de tabla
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
  const x = Math.sin(dLat/2)**2 + Math.cos(a.lat*Math.PI/180) * Math.cos(b.lat*Math.PI/180) * Math.sin(dLng/2)**2;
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
  const elegibles = pedidos.filter(p => p.latitud && p.longitud && Number(p.entregado) === 0);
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
  await fetch(`${API_URL}?action=save_order`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ordenes: ordenesPayload })
  });

  if (lineaRuta) mapa.removeLayer(lineaRuta);
  lineaRuta = L.polyline(geometriaRuta, { color: '#0d6efd', weight: 4, opacity: 0.85 }).addTo(mapa);
  mapa.fitBounds(lineaRuta.getBounds(), { padding: [30, 30] });

  const cont = document.getElementById('contenedorBotonesMaps');
  cont.innerHTML = '';
  const tamañoTanda = 10;
  let origenTanda = `${cocina.lat},${cocina.lng}`;

  for (let i = 0; i < ordenados.length; i += tamañoTanda) {
    const bloque = ordenados.slice(i, i + tamañoTanda);
    const destino = `${bloque[bloque.length - 1].latitud},${bloque[bloque.length - 1].longitud}`;
    const intermedios = bloque.slice(0, -1).map(p => `${p.latitud},${p.longitud}`).join('|');
    const gmapsUrl = `https://www.google.com/maps/dir/?api=1&origin=${origenTanda}&destination=${destino}${intermedios ? '&waypoints=' + encodeURIComponent(intermedios) : ''}&travelmode=driving`;

    const a = document.createElement('a');
    a.href = gmapsUrl;
    a.target = '_blank';
    a.className = 'btn btn-success btn-sm fw-bold';
    a.textContent = ordenados.length > tamañoTanda
      ? `Google Maps (Tanda ${Math.floor(i / tamañoTanda) + 1})`
      : 'Abrir en Google Maps';
    cont.appendChild(a);
    origenTanda = destino;
  }

  const resumen = document.getElementById('resumenRuta');
  resumen.classList.remove('d-none');
  resumen.innerHTML = `<strong>Ruta optimizada:</strong> ${ordenados.length} entregas ordenadas — Distancia aprox: <strong>${kmTotal.toFixed(1)} km</strong>.`;

  cargarPedidos();
});

// ================= MINIFACTURA PNG =================
const modalFactura = new bootstrap.Modal(document.getElementById('modalFactura'));
let facturaActualId = '';

function abrirFactura(id) {
  const p = pedidos.find(x => Number(x.id) === Number(id));
  if (!p) return;
  facturaActualId = p.id;
  const pagado = Number(p.pagado) === 1;

  document.getElementById('facId').textContent = `#${p.id}`;
  document.getElementById('facFecha').textContent = p.fecha_pedido;
  document.getElementById('facCliente').textContent = p.cliente_nombre;
  document.getElementById('facBarrio').textContent = p.barrio;
  document.getElementById('facDireccion').textContent = p.direccion;
  document.getElementById('facDetalle').textContent = `${p.cantidad}x Hamburguesa (${formatearPesos(p.precio_unitario)})`;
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
}

document.getElementById('btnDescargarFactura').addEventListener('click', async () => {
  const nodo = document.getElementById('facturaPreview');
  const canvas = await html2canvas(nodo, { scale: 2, backgroundColor: '#ffffff' });
  const link = document.createElement('a');
  link.download = `minifactura_pedido_${facturaActualId}.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
});

function escaparHTML(str) {
  return String(str || '').replace(/[&<>"']/g, m => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[m]));
}

cargarPedidos();