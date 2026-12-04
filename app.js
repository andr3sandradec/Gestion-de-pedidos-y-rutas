const API_URL = 'api.php';
let pedidos = [];
let jornadas = [];
let jornadaActual = 'todas';
let filtroActual = 'todos';
const puntosExpandidos = new Set();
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
  const n = Number(valor || 0);
  const signo = n < 0 ? '-' : '';
  return signo + '$' + Math.abs(n).toLocaleString('es-CO', { maximumFractionDigits: 0 });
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

function generarIniciales(nombre, fallback = 'P1') {
  const sinParentesis = String(nombre || '').replace(/\([^)]*\)/g, ' ').trim();
  const base = (sinParentesis || String(nombre || '')).replace(/[^A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9\s]/g, ' ').trim();
  if (!base) return fallback;
  const partes = base.split(/\s+/).filter(Boolean);
  if (partes.length >= 2) {
    return (partes[0].charAt(0) + partes[1].charAt(0)).toUpperCase();
  }
  return partes[0].slice(0, 2).toUpperCase() || fallback;
}

function limpiarCodigoPersona(codigo, nombre, fallback = 'P1') {
  const c = String(codigo || '').trim();
  if (c && /^[A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9]{1,6}$/.test(c)) {
    return c.toUpperCase();
  }
  return generarIniciales(nombre, fallback);
}

function getEstadoPagoInfo(estado) {
  if (estado === 'pagado') return { clase: 'badge-pagado', texto: 'Pagado', color: '#ffc107', textoColor: '#111111' };
  if (estado === 'parcial') return { clase: 'badge-parcial', texto: 'Pago parcial', color: '#fd7e14', textoColor: '#ffffff' };
  return { clase: 'badge-pendiente', texto: 'Sin pagar', color: '#dc3545', textoColor: '#ffffff' };
}

function resumirUnidadesLocal(unidades, precioUnitario) {
  const arr = Array.isArray(unidades) ? unidades : [];
  let pagadas = 0;
  const conteo = {};
  arr.forEach(u => {
    if (u && u.pagada) {
      pagadas++;
      const m = (u.metodo && u.metodo !== 'Pendiente') ? u.metodo : 'Nequi';
      conteo[m] = (conteo[m] || 0) + 1;
    }
  });
  const totalUds = arr.length;
  const montoPagado = pagadas * Number(precioUnitario || 0);
  const totalDinero = totalUds * Number(precioUnitario || 0);
  let estado = 'pendiente';
  let metodoStr = 'Pendiente';
  if (pagadas > 0 && pagadas < totalUds) {
    estado = 'parcial';
    metodoStr = Object.entries(conteo).map(([k, v]) => `${v}x ${k}`).join(', ');
  } else if (pagadas >= totalUds && totalUds > 0) {
    estado = 'pagado';
    const entries = Object.entries(conteo);
    metodoStr = entries.length === 1 ? entries[0][0] : entries.map(([k, v]) => `${v}x ${k}`).join(', ');
  }
  return {
    totalUds,
    pagadas,
    pendientes: Math.max(0, totalUds - pagadas),
    montoPagado,
    montoPendiente: Math.max(0, totalDinero - montoPagado),
    estado,
    metodoStr
  };
}

function renderMiniDots(unidades) {
  const arr = Array.isArray(unidades) ? unidades : [];
  if (!arr.length) return '';
  return arr.map(u => {
    const title = u.pagada ? `#${u.num} Pagada (${u.metodo})` : `#${u.num} Pendiente`;
    return `<span class="mini-dot ${u.pagada ? 'ok' : 'no'}" title="${escaparHTML(title)}"></span>`;
  }).join('');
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

// ================= FORMULARIO: TIPO ENTREGA & INDIVIDUAL/GRUPAL =================
function getTipoEntregaForm() {
  return document.getElementById('tipoRecogida').checked ? 'recogida' : 'domicilio';
}

function getEsGrupalForm() {
  return document.getElementById('modGrupal').checked;
}

function actualizarUIFormularioModo() {
  const esRecogida = getTipoEntregaForm() === 'recogida';
  const esGrupal = getEsGrupalForm();

  document.getElementById('avisoRecogidaForm').classList.toggle('d-none', !esRecogida);
  document.getElementById('bloqueIndividual').classList.toggle('d-none', esGrupal);
  document.getElementById('bloqueGrupal').classList.toggle('d-none', !esGrupal);

  document.getElementById('cantidad').required = !esGrupal;
  document.getElementById('precioUnitario').required = !esGrupal;

  const lbl = document.getElementById('labelNombreCliente');
  const inpNombre = document.getElementById('clienteNombre');
  if (esGrupal) {
    lbl.textContent = esRecogida ? 'Nombre del punto de recogida *' : 'Nombre del punto / casa *';
    inpNombre.placeholder = esRecogida ? 'Ej: Recogida en local' : 'Ej: Casa Familia Idárraga';
    if (esRecogida && !inpNombre.value.trim()) {
      inpNombre.value = 'Recogida en local';
    }
    const lista = document.getElementById('listaCompradoresForm');
    if (lista.children.length === 0) {
      agregarFilaCompradorForm();
      agregarFilaCompradorForm();
    }
    recalcularResumenGrupalForm();
  } else {
    lbl.textContent = 'Nombre del cliente *';
    inpNombre.placeholder = 'Ej: Pedrito Pérez';
  }

  if (esRecogida && !document.getElementById('latitud').value.trim()) {
    aplicarCoordsCocinaAlForm();
  }
}

function aplicarCoordsCocinaAlForm() {
  document.getElementById('latitud').value = cocina.lat.toFixed(6);
  document.getElementById('longitud').value = cocina.lng.toFixed(6);
  if (!document.getElementById('barrio').value.trim()) {
    document.getElementById('barrio').value = 'Local / Recogida';
  }
  if (!document.getElementById('direccion').value.trim()) {
    document.getElementById('direccion').value = 'Punto de preparación / Recogida';
  }
  document.getElementById('estadoUbicacion').textContent = 'Ubicado en el punto del local (no se exportará a Google Maps).';
}

document.getElementById('btnUsarCoordsCocina').addEventListener('click', aplicarCoordsCocinaAlForm);
document.getElementById('tipoDomicilio').addEventListener('change', actualizarUIFormularioModo);
document.getElementById('tipoRecogida').addEventListener('change', actualizarUIFormularioModo);
document.getElementById('modIndividual').addEventListener('change', actualizarUIFormularioModo);
document.getElementById('modGrupal').addEventListener('change', actualizarUIFormularioModo);

function agregarFilaCompradorForm(datos = {}) {
  const cont = document.getElementById('listaCompradoresForm');
  const precioBase = Math.round(datos.precio_unitario !== undefined ? Number(datos.precio_unitario) : (finanzas.precio_venta_base || 25000));
  const div = document.createElement('div');
  div.className = 'comprador-form-card';
  div.dataset.compId = datos.id ? String(datos.id) : '';
  div.innerHTML = `
    <div class="row g-1 align-items-center mb-1">
      <div class="col-3">
        <input type="text" class="form-control form-control-sm comp-codigo text-uppercase fw-bold" placeholder="Cód." maxlength="8" value="${escaparHTML(datos.codigo || '')}" title="Código corto o iniciales (si lo dejas vacío se genera automático)">
      </div>
      <div class="col-7">
        <input type="text" class="form-control form-control-sm comp-nombre" placeholder="Nombre persona *" value="${escaparHTML(datos.nombre || '')}">
      </div>
      <div class="col-2 d-grid">
        <button type="button" class="btn btn-outline-danger btn-sm py-0 btn-quitar-comp" title="Quitar persona">✕</button>
      </div>
    </div>
    <div class="row g-1 align-items-center">
      <div class="col-3">
        <input type="number" class="form-control form-control-sm comp-cantidad" min="1" value="${Number(datos.cantidad || 1)}" title="Cantidad de hamburguesas">
      </div>
      <div class="col-4">
        <input type="number" class="form-control form-control-sm comp-precio" min="0" step="500" value="${precioBase}" title="Precio c/u">
      </div>
      <div class="col-5">
        <input type="text" class="form-control form-control-sm comp-obs" placeholder="Nota (ej: sin cebolla)" value="${escaparHTML(datos.observaciones || '')}">
      </div>
    </div>
  `;

  div.querySelector('.btn-quitar-comp').addEventListener('click', () => {
    div.remove();
    recalcularResumenGrupalForm();
  });
  div.querySelectorAll('.comp-cantidad, .comp-precio, .comp-nombre').forEach(inp => {
    inp.addEventListener('input', recalcularResumenGrupalForm);
  });

  cont.appendChild(div);
  recalcularResumenGrupalForm();
}

document.getElementById('btnAgregarPersona').addEventListener('click', () => {
  agregarFilaCompradorForm();
});

function leerCompradoresForm() {
  const filas = document.querySelectorAll('#listaCompradoresForm .comprador-form-card');
  const lista = [];
  filas.forEach((f, idx) => {
    const nombre = f.querySelector('.comp-nombre').value.trim();
    const codigo = f.querySelector('.comp-codigo').value.trim();
    const cantidad = Math.max(1, parseInt(f.querySelector('.comp-cantidad').value) || 1);
    const precio = Math.max(0, parseFloat(f.querySelector('.comp-precio').value) || 0);
    const observaciones = f.querySelector('.comp-obs').value.trim();
    if (nombre) {
      lista.push({
        id: f.dataset.compId ? Number(f.dataset.compId) : undefined,
        codigo: codigo || generarIniciales(nombre, `P${idx + 1}`),
        nombre,
        cantidad,
        precio_unitario: precio,
        observaciones
      });
    }
  });
  return lista;
}

function recalcularResumenGrupalForm() {
  const filas = document.querySelectorAll('#listaCompradoresForm .comprador-form-card');
  let personas = 0, burgers = 0, total = 0;
  filas.forEach(f => {
    const nombre = f.querySelector('.comp-nombre').value.trim();
    const c = Math.max(0, parseInt(f.querySelector('.comp-cantidad').value) || 0);
    const p = Math.max(0, parseFloat(f.querySelector('.comp-precio').value) || 0);
    if (nombre || c > 0) {
      personas++;
      burgers += c;
      total += (c * p);
    }
  });
  document.getElementById('resumenGrupalPersonas').textContent = `${personas} persona(s) · ${burgers} hamburguesa(s)`;
  document.getElementById('resumenGrupalTotal').textContent = formatearPesos(total);
}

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
  let totalPersonas = 0;
  let totalBurgers = 0;
  let totalPagadasUds = 0;
  let totalPagadoDinero = 0;
  let totalPendienteDinero = 0;
  let countPagados = 0;
  let countParciales = 0;
  let countPendientes = 0;

  pedidos.forEach(p => {
    const esGrupal = Number(p.es_grupal) === 1 && Array.isArray(p.compradores) && p.compradores.length > 0;
    totalPersonas += esGrupal ? p.compradores.length : 1;
    const cant = Number(p.cantidad || 0);
    const udsPag = Number(p.unidades_pagadas || 0);
    const tot = Number(p.total || 0);
    const pagDin = Number(p.monto_pagado || 0);
    const pendDin = Math.max(0, tot - pagDin);

    totalBurgers += cant;
    totalPagadasUds += udsPag;
    totalPagadoDinero += pagDin;
    totalPendienteDinero += pendDin;

    const est = p.estado_pago || (Number(p.pagado) === 1 ? 'pagado' : 'pendiente');
    if (est === 'pagado') countPagados++;
    else if (est === 'parcial') countParciales++;
    else countPendientes++;
  });

  document.getElementById('statClientes').textContent = totalPersonas;
  document.getElementById('statPuntosCount').textContent = `${pedidos.length} punto(s) de entrega`;
  document.getElementById('statHamburguesas').textContent = totalBurgers;
  document.getElementById('statUnidadesDesglose').textContent = `${totalPagadasUds} pagadas / ${Math.max(0, totalBurgers - totalPagadasUds)} pendientes`;
  document.getElementById('statPagado').textContent = formatearPesos(totalPagadoDinero);
  document.getElementById('statPagadoCount').textContent = `${countPagados} pagados · ${countParciales} parciales`;
  document.getElementById('statPendiente').textContent = formatearPesos(totalPendienteDinero);
  document.getElementById('statPendienteCount').textContent = `${countPendientes} sin pagar · ${countParciales} con saldo`;
}

function renderizarTabla() {
  const tbody = document.getElementById('tablaPedidos');
  const filtrados = pedidos.filter(p => {
    const est = p.estado_pago || (Number(p.pagado) === 1 ? 'pagado' : 'pendiente');
    if (filtroActual === 'pagados') return est === 'pagado';
    if (filtroActual === 'parciales') return est === 'parcial';
    if (filtroActual === 'pendientes') return est === 'pendiente' || est === 'parcial';
    if (filtroActual === 'recogida') return p.tipo_entrega === 'recogida';
    return true;
  });

  if (!filtrados.length) {
    tbody.innerHTML = '<tr><td colspan="6" class="text-center text-muted py-4">No hay pedidos registrados en esta vista.</td></tr>';
    return;
  }

  tbody.innerHTML = filtrados.map(p => {
    const esRecogida = p.tipo_entrega === 'recogida';
    const esGrupal = Number(p.es_grupal) === 1 && Array.isArray(p.compradores) && p.compradores.length > 0;
    const est = p.estado_pago || (Number(p.pagado) === 1 ? 'pagado' : 'pendiente');
    const infoEst = getEstadoPagoInfo(est);
    const entregado = Number(p.entregado) === 1;
    const tieneCoords = p.latitud !== null && p.latitud !== '' && p.longitud !== null && p.longitud !== '';
    const wazeLink = (!esRecogida && tieneCoords)
      ? `<a href="https://waze.com/ul?ll=${p.latitud},${p.longitud}&navigate=yes" target="_blank" class="btn btn-outline-info btn-sm">Waze</a>`
      : '';

    const cant = Number(p.cantidad || 0);
    const udsPag = Number(p.unidades_pagadas || 0);
    const tot = Number(p.total || 0);
    const pagDin = Number(p.monto_pagado || 0);
    const pendDin = Math.max(0, tot - pagDin);

    let rutaColHTML = '';
    if (esRecogida) {
      rutaColHTML = `
        <span class="badge badge-recogida">🏪 Recogida</span>
        <div class="small text-muted mt-1" style="font-size:11px;">No va a Maps</div>
      `;
    } else {
      rutaColHTML = `
        ${p.orden_ruta ? `<span class="badge bg-dark rounded-pill">#${p.orden_ruta}</span>` : '<span class="text-muted">-</span>'}
        <div class="small text-muted mt-1" style="font-size:11px;">🛵 Domicilio</div>
      `;
    }

    let compradoresHTML = '';
    if (esGrupal) {
      const estaExpandido = puntosExpandidos.has(Number(p.id));
      const totalPers = p.compradores.length;
      const persPagadas = p.compradores.filter(c => (c.estado_pago || 'pendiente') === 'pagado').length;
      const persEntregadas = p.compradores.filter(c => Number(c.entregado) === 1).length;

      if (!estaExpandido) {
        // Vista apilada en tarjetas escalonadas (máximo 3 capas visuales)
        const capasVisibles = Math.min(3, totalPers);
        const claseCapas = capasVisibles === 3 ? 'capas-3' : (capasVisibles === 2 ? 'capas-2' : '');
        const c1 = p.compradores[0];
        const c2 = p.compradores[1] || null;
        const c3 = p.compradores[2] || null;

        const c1Est = c1.estado_pago || 'pendiente';
        const c1Info = getEstadoPagoInfo(c1Est);
        const c1Cod = escaparHTML(limpiarCodigoPersona(c1.codigo, c1.nombre));
        const c1UdsPag = Number(c1.unidades_pagadas || 0);
        const c1Cant = Number(c1.cantidad || 1);

        const backLayer2 = c3
          ? `<div class="stack-layer-back stack-layer-2 stack-layer-${c3.estado_pago || 'pendiente'}"></div>`
          : '';
        const backLayer1 = c2
          ? `<div class="stack-layer-back stack-layer-1 stack-layer-${c2.estado_pago || 'pendiente'}"></div>`
          : '';

        const restantes = p.compradores.slice(1);
        const maxAvatares = 3;
        const avataresRestantesHTML = restantes.slice(0, maxAvatares).map(c => {
          const cod = escaparHTML(limpiarCodigoPersona(c.codigo, c.nombre));
          return `<span class="avatar-codigo" title="${escaparHTML(c.nombre)} (${c.cantidad}x)">${cod}</span>`;
        }).join('') + (restantes.length > maxAvatares ? `<span class="avatar-mini-more">+${restantes.length - maxAvatares}</span>` : '');

        compradoresHTML = `
          <div class="stack-personas-wrap ${claseCapas}" onclick="toggleExpandirPunto(${p.id})" title="Haz clic para abrir y ver las ${totalPers} personas">
            ${backLayer2}
            ${backLayer1}
            <div class="stack-card-front stack-layer-${c1Est}">
              <div class="d-flex justify-content-between align-items-center gap-1">
                <div class="d-flex align-items-center gap-1 text-truncate">
                  <span class="avatar-codigo">${c1Cod}</span>
                  <strong class="small text-truncate">${escaparHTML(c1.nombre)}</strong>
                  <span class="small text-muted">(${c1Cant}x)</span>
                </div>
                <span class="badge ${c1Info.clase}" style="font-size:10px;">
                  ${c1Est === 'parcial' ? `${c1UdsPag}/${c1Cant}` : c1Info.texto}
                </span>
              </div>
              <div class="d-flex justify-content-between align-items-center gap-2 mt-2 pt-1 border-top">
                <div class="d-flex align-items-center gap-1">
                  ${restantes.length > 0 ? `<div class="avatar-mini-stack">${avataresRestantesHTML}</div>` : ''}
                  <span class="text-muted" style="font-size:11px;">
                    ${persPagadas}/${totalPers} pag. · ${persEntregadas}/${totalPers} entr.
                  </span>
                </div>
                <span class="badge bg-dark text-warning" style="font-size:10.5px;">Ver ${totalPers} tarjetas ▾</span>
              </div>
            </div>
          </div>
        `;
      } else {
        // Vista expandida: muestra las tarjetas de todas las personas del punto
        compradoresHTML = `
          <div class="stack-expandido-box">
            <div class="d-flex justify-content-between align-items-center gap-2 pb-1 border-bottom">
              <span class="small fw-bold text-dark">👥 ${totalPers} personas en este punto <span class="text-muted fw-normal">(${persEntregadas}/${totalPers} entr.)</span></span>
              <button type="button" class="btn btn-outline-dark btn-sm py-0 px-2 fw-semibold" style="font-size:11px;" onclick="toggleExpandirPunto(${p.id})">Apilar ▲</button>
            </div>
            ${p.compradores.map(c => {
              const cEst = c.estado_pago || 'pendiente';
              const cInfo = getEstadoPagoInfo(cEst);
              const cEnt = Number(c.entregado) === 1;
              const cCod = escaparHTML(limpiarCodigoPersona(c.codigo, c.nombre));
              const cUdsPag = Number(c.unidades_pagadas || 0);
              const cCant = Number(c.cantidad || 1);
              const cFalta = Math.max(0, Number(c.total || 0) - Number(c.monto_pagado || 0));
              return `
                <div class="stack-expandido-card estado-${cEst} ${cEnt ? 'comp-entregado' : ''} small">
                  <div class="d-flex flex-wrap justify-content-between align-items-center gap-1">
                    <div class="d-flex align-items-center gap-1">
                      <span class="avatar-codigo" title="Código: ${cCod}">${cCod}</span>
                      <strong>${escaparHTML(c.nombre)}</strong>
                      <span class="text-muted">(${cCant}x)</span>
                      <span class="ms-1">${renderMiniDots(c.pagos_unidades)}</span>
                    </div>
                    <div class="d-flex align-items-center gap-1">
                      <span class="badge ${cInfo.clase}" style="font-size:10px;">
                        ${cEst === 'parcial' ? `Parcial ${cUdsPag}/${cCant}` : cInfo.texto}
                      </span>
                      <button type="button" class="btn btn-outline-success btn-sm py-0 px-1" style="font-size:11px;" title="Factura individual de ${escaparHTML(c.nombre)}" onclick="abrirFactura(${p.id}, ${c.id})">🧾</button>
                      <button type="button" class="btn btn-outline-primary btn-sm py-0 px-1" style="font-size:11px;" title="Comprobante de ${escaparHTML(c.nombre)}" onclick="abrirComprobante(${p.id}, ${c.id})">${c.comprobante ? '📷' : '📎'}</button>
                      <button type="button" class="btn ${cEnt ? 'btn-success' : 'btn-outline-secondary'} btn-sm py-0 px-1" style="font-size:11px;" title="${cEnt ? 'Entregado' : 'Marcar entregado'}" onclick="toggleEntregadoComprador(${p.id}, ${c.id}, ${cEnt ? 0 : 1})">${cEnt ? '✓' : 'Entr.'}</button>
                    </div>
                  </div>
                  <div class="text-muted mt-1" style="font-size:11px; padding-left:31px;">
                    ${cUdsPag > 0 ? `Pagó: <strong>${escaparHTML(c.metodo_pago)}</strong> (${formatearPesos(c.monto_pagado)})` : 'Sin pagos aún'}
                    ${cFalta > 0 ? ` · <span class="text-danger">Falta ${formatearPesos(cFalta)}</span>` : ''}
                    ${c.observaciones ? ` · <em>${escaparHTML(c.observaciones)}</em>` : ''}
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        `;
      }
    } else if (cant > 1) {
      compradoresHTML = `
        <div class="small mt-1">
          ${renderMiniDots(p.pagos_unidades)}
          <span class="text-muted ms-1">${udsPag}/${cant} pagadas</span>
        </div>
      `;
    }

    const exponenteHTML = esGrupal
      ? `<span class="exponente-badge" title="${p.compradores.length} personas en este punto">${p.compradores.length} pers.</span>`
      : '';

    return `
      <tr class="${entregado ? 'fila-entregada' : ''}">
        <td>${rutaColHTML}</td>
        <td>
          <div class="fw-bold d-flex align-items-center flex-wrap">
            ${!esGrupal ? `<span class="avatar-codigo me-2">${escaparHTML(generarIniciales(p.cliente_nombre))}</span>` : ''}
            <span>${escaparHTML(p.cliente_nombre)}</span>
            ${exponenteHTML}
          </div>
          <div class="small text-muted">${escaparHTML(p.barrio)} — ${escaparHTML(p.direccion)}</div>
          ${p.telefono ? `<div class="small text-muted">Tel: ${escaparHTML(p.telefono)}</div>` : ''}
          ${compradoresHTML}
        </td>
        <td>
          <span class="fw-bold">${cant}x</span> unidad(es)<br>
          <span class="fw-bold text-dark">${formatearPesos(tot)}</span>
          ${est === 'parcial' ? `<div class="small text-success">Pagado: ${formatearPesos(pagDin)}</div><div class="small text-danger">Falta: ${formatearPesos(pendDin)}</div>` : ''}
        </td>
        <td>
          <span class="badge ${infoEst.clase}">
            ${est === 'pagado'
              ? `Pagó (${escaparHTML(p.metodo_pago)})`
              : est === 'parcial'
                ? `Pago parcial (${udsPag}/${cant})`
                : 'Sin pagar'
            }
          </span>
          ${est === 'parcial' ? `<div class="small text-muted mt-1" style="font-size:11px;">${escaparHTML(p.metodo_pago)}</div>` : ''}
          <div class="mt-1 d-flex flex-column gap-1">
            <button type="button" class="btn btn-link btn-sm p-0 text-success text-start text-decoration-none fw-semibold" onclick="abrirPagosDetalle(${p.id})">
              ${est === 'pagado' ? '✏️ Editar pagos' : '💳 Registrar / dividir pago'}
            </button>
            ${udsPag > 0
              ? `<button type="button" class="btn btn-link btn-sm p-0 text-danger text-start text-decoration-none" onclick="desmarcarPago(${p.id})">Quitar todos los pagos</button>`
              : ''
            }
            <button type="button" class="btn btn-link btn-sm p-0 text-primary text-start text-decoration-none" onclick="abrirComprobante(${p.id}, 0)">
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

window.toggleExpandirPunto = function(pedidoId) {
  const idNum = Number(pedidoId);
  if (puntosExpandidos.has(idNum)) {
    puntosExpandidos.delete(idNum);
  } else {
    puntosExpandidos.add(idNum);
  }
  renderizarTabla();
};

// Marcadores interactivos en el mapa
function renderizarMarcadores() {
  capaMarcadores.clearLayers();
  pedidos.forEach(p => {
    const lat = parseFloat(p.latitud);
    const lng = parseFloat(p.longitud);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

    const esRecogida = p.tipo_entrega === 'recogida';
    const esGrupal = Number(p.es_grupal) === 1 && Array.isArray(p.compradores) && p.compradores.length > 0;
    const est = p.estado_pago || (Number(p.pagado) === 1 ? 'pagado' : 'pendiente');
    const infoEst = getEstadoPagoInfo(est);
    const entregado = Number(p.entregado) === 1;

    const exponenteNum = esGrupal ? p.compradores.length : (esRecogida ? Number(p.cantidad || 1) : 0);
    const exponenteHTML = exponenteNum > 0
      ? `<span class="pin-exponente" title="${esGrupal ? exponenteNum + ' personas' : exponenteNum + ' uds'}">${exponenteNum}</span>`
      : '';

    let pinInner = '';
    if (esRecogida) {
      pinInner = `
        <div class="pin-wrap" style="${entregado ? 'opacity:0.6;' : ''}">
          <div class="pin-recogida" style="background:${infoEst.color};color:${infoEst.textoColor};">🏪</div>
          ${exponenteHTML}
        </div>
      `;
    } else {
      const textoPin = p.orden_ruta ? String(p.orden_ruta) : '•';
      pinInner = `
        <div class="pin-wrap" style="${entregado ? 'opacity:0.6;' : ''}">
          <div class="pin-numero" style="background:${infoEst.color};color:${infoEst.textoColor};">${textoPin}</div>
          ${exponenteHTML}
        </div>
      `;
    }

    const icono = L.divIcon({
      className: '',
      html: pinInner,
      iconSize: [34, 34],
      iconAnchor: [17, 17]
    });

    const marker = L.marker([lat, lng], { icon: icono, zIndexOffset: esRecogida ? 600 : 300 });

    const listaPersonasPopup = esGrupal
      ? `<div class="mt-1 mb-2 border-top pt-1">` + p.compradores.map(c => {
          const ce = getEstadoPagoInfo(c.estado_pago || 'pendiente');
          return `<div class="small d-flex justify-content-between align-items-center mb-1">
            <span><span class="badge bg-dark text-warning me-1">${escaparHTML(limpiarCodigoPersona(c.codigo, c.nombre))}</span>${escaparHTML(c.nombre)} (${c.cantidad}x)</span>
            <span class="badge ${ce.clase}" style="font-size:10px;">${c.unidades_pagadas}/${c.cantidad}</span>
          </div>`;
        }).join('') + `</div>`
      : '';

    const popupHTML = `
      <div style="min-width: 245px;">
        <div class="d-flex justify-content-between align-items-center gap-1 mb-1">
          <div class="fw-bold fs-6">${escaparHTML(p.cliente_nombre)}</div>
          <span class="badge ${esRecogida ? 'badge-recogida' : 'bg-dark'}">${esRecogida ? '🏪 Recogida' : '🛵 Domicilio'}</span>
        </div>
        ${esRecogida ? '<div class="small text-primary mb-1">Punto en local (excluido de Google Maps)</div>' : ''}
        <div class="small text-muted mb-1">${escaparHTML(p.barrio)} — ${escaparHTML(p.direccion)}</div>
        <div class="small mb-1">
          <strong>${p.cantidad}x</strong> (${formatearPesos(p.total)}) —
          <span class="badge ${infoEst.clase}">
            ${est === 'parcial' ? `Parcial ${p.unidades_pagadas}/${p.cantidad}` : infoEst.texto}
          </span>
        </div>
        ${listaPersonasPopup}
        ${p.observaciones ? `<div class="small bg-light p-1 rounded mb-2"><strong>Nota:</strong> ${escaparHTML(p.observaciones)}</div>` : ''}
        <div class="d-flex flex-wrap gap-1 mt-2">
          <button type="button" class="btn btn-success btn-sm py-0 px-2" onclick="abrirPagosDetalle(${p.id})">Pagos</button>
          <button type="button" class="btn btn-outline-success btn-sm py-0 px-2" onclick="abrirFactura(${p.id})">Factura</button>
          <button type="button" class="btn btn-primary btn-sm py-0 px-2" onclick="editarPedido(${p.id})">Editar</button>
          <button type="button" class="btn btn-outline-secondary btn-sm py-0 px-2" onclick="toggleEntregado(${p.id}, ${entregado ? 0 : 1})">${entregado ? '✓' : 'Entregar'}</button>
          ${!esRecogida ? `<a href="https://waze.com/ul?ll=${lat},${lng}&navigate=yes" target="_blank" class="btn btn-info btn-sm py-0 px-2 text-white">Waze</a>` : ''}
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
  const esGrupal = getEsGrupalForm();
  const tipoEntrega = getTipoEntregaForm();
  const compradores = esGrupal ? leerCompradoresForm() : [];

  if (esGrupal && compradores.length === 0) {
    return alert('Agrega al menos una persona con nombre en la lista de compradores.');
  }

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
    tipo_entrega: tipoEntrega,
    es_grupal: esGrupal ? 1 : 0,
    compradores,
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
  document.getElementById('tipoRecogida').checked = (p.tipo_entrega === 'recogida');
  document.getElementById('tipoDomicilio').checked = (p.tipo_entrega !== 'recogida');

  const esGrupal = Number(p.es_grupal) === 1 && Array.isArray(p.compradores) && p.compradores.length > 0;
  document.getElementById('modGrupal').checked = esGrupal;
  document.getElementById('modIndividual').checked = !esGrupal;

  document.getElementById('clienteNombre').value = p.cliente_nombre;
  document.getElementById('telefono').value = p.telefono || '';
  document.getElementById('barrio').value = p.barrio;
  document.getElementById('direccion').value = p.direccion;
  document.getElementById('latitud').value = p.latitud || '';
  document.getElementById('longitud').value = p.longitud || '';
  document.getElementById('cantidad').value = p.cantidad;
  document.getElementById('precioUnitario').value = Math.round(Number(p.precio_unitario || 25000));
  document.getElementById('observaciones').value = p.observaciones || '';

  const listaComp = document.getElementById('listaCompradoresForm');
  listaComp.innerHTML = '';
  if (esGrupal) {
    p.compradores.forEach(c => agregarFilaCompradorForm(c));
  }

  actualizarUIFormularioModo();
  actualizarTotalPreview();

  document.getElementById('tituloFormulario').textContent = `Editando Pedido #${p.id}`;
  document.getElementById('btnGuardar').textContent = 'Guardar Cambios';
  document.getElementById('btnCancelarEdicion').classList.remove('d-none');
  document.getElementById('panelFormulario').scrollIntoView({ behavior: 'smooth', block: 'start' });
};

function limpiarFormulario() {
  document.getElementById('formPedido').reset();
  document.getElementById('pedidoId').value = '';
  document.getElementById('tipoDomicilio').checked = true;
  document.getElementById('modIndividual').checked = true;
  document.getElementById('listaCompradoresForm').innerHTML = '';
  document.getElementById('precioUnitario').value = Math.round(finanzas.precio_venta_base || 25000);
  document.getElementById('tituloFormulario').textContent = 'Nuevo Pedido / Punto';
  document.getElementById('btnGuardar').textContent = 'Guardar Pedido';
  document.getElementById('btnCancelarEdicion').classList.add('d-none');
  document.getElementById('estadoUbicacion').textContent = 'Haz clic en el mapa o escribe la dirección y dale Buscar.';
  if (marcadorTemporal) mapa.removeLayer(marcadorTemporal);
  if (circuloMargen) mapa.removeLayer(circuloMargen);
  actualizarUIFormularioModo();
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

// ================= MODAL PAGOS POR HAMBURGUESA (PARCIAL + MÚLTIPLES MÉTODOS) =================
const modalPagosDetalle = new bootstrap.Modal(document.getElementById('modalPagosDetalle'));
let estadoPagosModal = null;

window.abrirPagosDetalle = function(pedidoId) {
  mapa.closePopup();
  const p = pedidos.find(x => Number(x.id) === Number(pedidoId));
  if (!p) return;

  const esGrupal = Number(p.es_grupal) === 1 && Array.isArray(p.compradores) && p.compradores.length > 0;
  document.getElementById('pagosPedidoId').value = p.id;
  document.getElementById('pagosTitulo').textContent = `Pagos — ${p.cliente_nombre} (Pedido #${p.id})`;
  document.getElementById('pagosSubtitulo').textContent = `${p.tipo_entrega === 'recogida' ? '🏪 Recogida en local' : '🛵 Domicilio'} · ${p.barrio} — ${p.direccion}`;

  if (esGrupal) {
    estadoPagosModal = {
      pedido_id: p.id,
      es_grupal: true,
      personas: p.compradores.map(c => ({
        comprador_id: c.id,
        codigo: limpiarCodigoPersona(c.codigo, c.nombre),
        nombre: c.nombre,
        precio_unitario: Number(c.precio_unitario || p.precio_unitario || 25000),
        comprobante: c.comprobante || null,
        unidades: (c.pagos_unidades || []).map(u => ({ ...u }))
      }))
    };
  } else {
    estadoPagosModal = {
      pedido_id: p.id,
      es_grupal: false,
      personas: [{
        comprador_id: 0,
        codigo: generarIniciales(p.cliente_nombre),
        nombre: p.cliente_nombre,
        precio_unitario: Number(p.precio_unitario || 25000),
        comprobante: p.comprobante || null,
        unidades: (p.pagos_unidades || []).map(u => ({ ...u }))
      }]
    };
  }

  renderizarModalPagos();
  modalPagosDetalle.show();
};

function renderizarModalPagos() {
  if (!estadoPagosModal) return;
  const cont = document.getElementById('pagosContenedorPersonas');
  const metodoActivo = document.getElementById('pagosMetodoActivo').value;

  let totUds = 0, totPagUds = 0, totPagDin = 0, totFaltaDin = 0;

  cont.innerHTML = estadoPagosModal.personas.map((per, pIdx) => {
    const res = resumirUnidadesLocal(per.unidades, per.precio_unitario);
    const infoEst = getEstadoPagoInfo(res.estado);
    totUds += res.totalUds;
    totPagUds += res.pagadas;
    totPagDin += res.montoPagado;
    totFaltaDin += res.montoPendiente;

    const chipsHTML = per.unidades.map((u, uIdx) => {
      const clase = u.pagada ? 'pagada' : 'pendiente';
      const icono = u.pagada ? '✓' : '○';
      const etiquetaMetodo = u.pagada ? ` · ${escaparHTML(u.metodo)}` : ' · Pendiente';
      return `
        <button type="button" class="burger-chip ${clase}" onclick="toggleChipHamburguesa(${pIdx}, ${uIdx})">
          <span>${icono} 🍔 #${u.num}</span><span class="opacity-75">${etiquetaMetodo}</span>
        </button>
      `;
    }).join('');

    return `
      <div class="card border-0 shadow-sm p-3 mb-2 bg-white">
        <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
          <div class="d-flex align-items-center gap-2">
            <span class="avatar-codigo">${escaparHTML(per.codigo)}</span>
            <div>
              <div class="fw-bold">${escaparHTML(per.nombre)}</div>
              <div class="small text-muted">
                ${res.totalUds} hamburguesa(s) × ${formatearPesos(per.precio_unitario)} = <strong>${formatearPesos(res.totalUds * per.precio_unitario)}</strong>
              </div>
            </div>
          </div>
          <div class="text-end">
            <span class="badge ${infoEst.clase}">
              ${res.estado === 'parcial' ? `Pago parcial (${res.pagadas}/${res.totalUds})` : infoEst.texto}
            </span>
            <div class="small mt-1">
              <span class="text-success fw-semibold">Pagó: ${formatearPesos(res.montoPagado)}</span>
              ${res.montoPendiente > 0 ? ` · <span class="text-danger fw-semibold">Falta: ${formatearPesos(res.montoPendiente)}</span>` : ''}
            </div>
          </div>
        </div>

        <div class="d-flex flex-wrap gap-2 mb-2">${chipsHTML}</div>

        <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 border-top pt-2">
          <small class="text-muted">Métodos: <strong>${escaparHTML(res.metodoStr)}</strong></small>
          <div class="d-flex flex-wrap gap-1">
            <button type="button" class="btn btn-outline-success btn-sm py-0 px-2" onclick="pagarTodasPersona(${pIdx})">Pagar pendientes (${escaparHTML(metodoActivo)})</button>
            <button type="button" class="btn btn-outline-danger btn-sm py-0 px-2" onclick="quitarPagosPersona(${pIdx})">Quitar pagos</button>
            <button type="button" class="btn btn-outline-primary btn-sm py-0 px-2" onclick="abrirComprobante(${estadoPagosModal.pedido_id}, ${per.comprador_id})">${per.comprobante ? '📷 Ver foto' : '📎 Foto'}</button>
          </div>
        </div>
      </div>
    `;
  }).join('');

  document.getElementById('pagosResumenUnidades').textContent = `${totPagUds}/${totUds} hamburguesas pagadas`;
  document.getElementById('pagosResumenPagado').textContent = formatearPesos(totPagDin);
  document.getElementById('pagosResumenFalta').textContent = formatearPesos(totFaltaDin);
}

document.getElementById('pagosMetodoActivo').addEventListener('change', renderizarModalPagos);

window.toggleChipHamburguesa = function(pIdx, uIdx) {
  if (!estadoPagosModal) return;
  const u = estadoPagosModal.personas[pIdx].unidades[uIdx];
  const metodoActivo = document.getElementById('pagosMetodoActivo').value;
  if (!u.pagada) {
    u.pagada = true;
    u.metodo = metodoActivo;
    u.fecha = new Date().toISOString().split('T')[0];
  } else if (u.metodo !== metodoActivo) {
    // Si ya estaba pagada con otro método, al tocarla con un método nuevo cambia el método
    u.metodo = metodoActivo;
  } else {
    u.pagada = false;
    u.metodo = 'Pendiente';
    u.fecha = null;
  }
  renderizarModalPagos();
};

window.pagarTodasPersona = function(pIdx) {
  if (!estadoPagosModal) return;
  const metodoActivo = document.getElementById('pagosMetodoActivo').value;
  const hoy = new Date().toISOString().split('T')[0];
  estadoPagosModal.personas[pIdx].unidades.forEach(u => {
    if (!u.pagada) {
      u.pagada = true;
      u.metodo = metodoActivo;
      u.fecha = hoy;
    }
  });
  renderizarModalPagos();
};

window.quitarPagosPersona = function(pIdx) {
  if (!estadoPagosModal) return;
  estadoPagosModal.personas[pIdx].unidades.forEach(u => {
    u.pagada = false;
    u.metodo = 'Pendiente';
    u.fecha = null;
  });
  renderizarModalPagos();
};

document.getElementById('btnGuardarPagosDetalle').addEventListener('click', async () => {
  if (!estadoPagosModal) return;
  try {
    if (estadoPagosModal.es_grupal) {
      await apiRequest('save_pagos_unidades', 'POST', {
        pedido_id: estadoPagosModal.pedido_id,
        compradores_pagos: estadoPagosModal.personas.map(per => ({
          comprador_id: per.comprador_id,
          pagos_unidades: per.unidades
        }))
      });
    } else {
      await apiRequest('save_pagos_unidades', 'POST', {
        pedido_id: estadoPagosModal.pedido_id,
        pagos_unidades: estadoPagosModal.personas[0].unidades
      });
    }
    modalPagosDetalle.hide();
    await cargarPedidos();
  } catch (e) {
    alert('Error al guardar los pagos: ' + e.message);
  }
});

window.desmarcarPago = async function(id) {
  const ok = dobleConfirmacion(
    `¿Seguro que deseas quitar TODOS los pagos del pedido #${id}?`,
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

window.toggleEntregadoComprador = async function(pedidoId, compradorId, estado) {
  try {
    await apiRequest('toggle_entrega_comprador', 'POST', {
      pedido_id: pedidoId,
      comprador_id: compradorId,
      entregado: estado
    });
    await cargarPedidos();
  } catch (e) {
    alert('Error al actualizar entrega de la persona: ' + e.message);
  }
};

// ================= COMPROBANTE FOTO (PEDIDO O PERSONA) =================
const modalComprobante = new bootstrap.Modal(document.getElementById('modalComprobante'));

async function subirFotoComprobante(id, compradorId, archivo) {
  const formData = new FormData();
  formData.append('id', id);
  if (compradorId && Number(compradorId) > 0) {
    formData.append('comprador_id', compradorId);
  }
  formData.append('foto', archivo);
  const res = await fetch(`${API_URL}?action=upload_comprobante`, {
    method: 'POST',
    body: formData
  });
  return await res.json();
}

window.abrirComprobante = function(id, compradorId = 0) {
  mapa.closePopup();
  const p = pedidos.find(x => Number(x.id) === Number(id));
  if (!p) return;

  let compRuta = p.comprobante;
  let titulo = `Pedido #${p.id} (${p.cliente_nombre})`;

  if (Number(compradorId) > 0 && Array.isArray(p.compradores)) {
    const c = p.compradores.find(x => Number(x.id) === Number(compradorId));
    if (c) {
      compRuta = c.comprobante;
      titulo = `${c.nombre} (Pedido #${p.id})`;
    }
  }

  document.getElementById('compTituloDetalle').textContent = titulo;
  document.getElementById('compIdHidden').value = p.id;
  document.getElementById('compCompradorIdHidden').value = compradorId || 0;
  document.getElementById('compArchivoNuevo').value = '';

  const imgCont = document.getElementById('compImgContainer');
  const sinFoto = document.getElementById('compSinFoto');
  if (compRuta) {
    document.getElementById('compImg').src = compRuta + '?t=' + Date.now();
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
  const compradorId = Number(document.getElementById('compCompradorIdHidden').value || 0);
  const archivo = document.getElementById('compArchivoNuevo').files[0];
  if (!archivo) return alert('Selecciona una imagen primero.');

  try {
    const up = await subirFotoComprobante(id, compradorId, archivo);
    if (!up.ok) return alert('Error al subir foto: ' + up.error);
    await cargarPedidos();
    window.abrirComprobante(id, compradorId);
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

// ================= OPTIMIZACIÓN DE RUTA (EXCLUYENDO RECOGIDA DE GOOGLE MAPS) =================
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
  // Los puntos de recogida en local quedan visibles en el mapa pero NO se incluyen en la ruta ni se exportan a Google Maps
  const elegibles = pedidos.filter(p =>
    p.tipo_entrega !== 'recogida' &&
    Number.isFinite(parseFloat(p.latitud)) &&
    Number.isFinite(parseFloat(p.longitud)) &&
    Number(p.entregado) === 0
  );
  const recogidasPendientes = pedidos.filter(p => p.tipo_entrega === 'recogida' && Number(p.entregado) === 0);

  if (elegibles.length === 0) {
    return alert('No hay pedidos a domicilio pendientes con ubicación en el mapa (los puntos de recogida en local no se exportan a Google Maps).');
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

  const notaRecogida = recogidasPendientes.length > 0
    ? ` · <span class="text-primary fw-semibold">🏪 ${recogidasPendientes.length} punto(s) de recogida en local marcados aparte (no exportados a Maps)</span>`
    : '';
  const resumen = document.getElementById('resumenRuta');
  resumen.classList.remove('d-none');
  resumen.innerHTML = `<strong>Ruta optimizada:</strong> ${ordenados.length} domicilio(s) ordenados — Finaliza en: <strong>${textoFin}</strong> — Distancia total: <strong>${kmTotal.toFixed(1)} km</strong>${notaRecogida}.`;

  await cargarPedidos();
});

// ================= MINIFACTURA PNG (CON EXPONENTE, CÓDIGO Y DESGLOSE POR HAMBURGUESA) =================
const modalFactura = new bootstrap.Modal(document.getElementById('modalFactura'));
let facturaPedidoActual = null;
let facturaNombreArchivo = 'minifactura';

window.abrirFactura = function(id, compradorId = 'todos') {
  mapa.closePopup();
  const p = pedidos.find(x => Number(x.id) === Number(id));
  if (!p) return;
  facturaPedidoActual = p;

  const esGrupal = Number(p.es_grupal) === 1 && Array.isArray(p.compradores) && p.compradores.length > 0;
  const selWrap = document.getElementById('facSelectorWrap');
  const sel = document.getElementById('facSelectorPersona');

  if (esGrupal) {
    selWrap.classList.remove('d-none');
    sel.innerHTML = `<option value="todos">Resumen completo del punto (${p.compradores.length} personas)</option>` +
      p.compradores.map(c => `<option value="${c.id}">[${escaparHTML(limpiarCodigoPersona(c.codigo, c.nombre))}] ${escaparHTML(c.nombre)} (${c.cantidad}x)</option>`).join('');
    sel.value = (compradorId && compradorId !== 'todos') ? String(compradorId) : 'todos';
  } else {
    selWrap.classList.add('d-none');
    sel.innerHTML = '';
  }

  renderizarFacturaPreview(selWrap.classList.contains('d-none') ? 'todos' : sel.value);
  modalFactura.show();
};

document.getElementById('facSelectorPersona').addEventListener('change', (e) => {
  renderizarFacturaPreview(e.target.value);
});

function renderizarFacturaPreview(modoPersona = 'todos') {
  const p = facturaPedidoActual;
  if (!p) return;

  const esRecogida = p.tipo_entrega === 'recogida';
  const esGrupal = Number(p.es_grupal) === 1 && Array.isArray(p.compradores) && p.compradores.length > 0;
  const personaSel = (esGrupal && modoPersona !== 'todos')
    ? p.compradores.find(c => String(c.id) === String(modoPersona))
    : null;

  const tipoBadge = esRecogida
    ? `<span class="badge badge-recogida">🏪 RECOGIDA EN LOCAL</span>`
    : `<span class="badge bg-dark">🛵 ENTREGA A DOMICILIO</span>`;
  const expBadge = (esGrupal && !personaSel)
    ? `<span class="exponente-badge">${p.compradores.length} pers.</span>`
    : '';
  document.getElementById('facTipoBadgeWrap').innerHTML = `${tipoBadge}${expBadge}`;

  document.getElementById('facId').textContent = `#${p.id}`;
  document.getElementById('facFecha').textContent = p.fecha_pedido;
  document.getElementById('facBarrio').textContent = p.barrio;
  document.getElementById('facDireccion').textContent = p.direccion;

  const detalleWrap = document.getElementById('facDetallePersonasWrap');
  const resumenPagoBox = document.getElementById('facResumenPagoBox');

  let estado = 'pendiente';
  let metodoTxt = '';
  let montoPag = 0;
  let montoTot = 0;
  let obsMostrar = p.observaciones || '';

  if (personaSel) {
    const cod = escaparHTML(limpiarCodigoPersona(personaSel.codigo, personaSel.nombre));
    document.getElementById('facCliente').innerHTML = `<span class="avatar-codigo me-1">${cod}</span>${escaparHTML(personaSel.nombre)}`;
    const pills = (personaSel.pagos_unidades || []).map(u => {
      return `<span class="factura-unit-pill ${u.pagada ? 'ok' : 'no'}">🍔 #${u.num} ${u.pagada ? '✓ ' + escaparHTML(u.metodo) : '○ Pend.'}</span>`;
    }).join('');
    detalleWrap.innerHTML = `<div class="factura-persona-item"><div class="small fw-semibold mb-1">Detalle por hamburguesa:</div><div>${pills}</div></div>`;

    document.getElementById('facDetalle').textContent = `${personaSel.cantidad}x unidad(es) (${formatearPesos(personaSel.precio_unitario)})`;
    montoTot = Number(personaSel.total || 0);
    montoPag = Number(personaSel.monto_pagado || 0);
    document.getElementById('facTotal').textContent = formatearPesos(montoTot);
    estado = personaSel.estado_pago || 'pendiente';
    metodoTxt = personaSel.metodo_pago || 'Pendiente';
    obsMostrar = personaSel.observaciones || p.observaciones || '';
    facturaNombreArchivo = `minifactura_pedido_${p.id}_${personaSel.nombre.replace(/[^a-zA-Z0-9]/g, '_')}`;
  } else if (esGrupal) {
    document.getElementById('facCliente').innerHTML = `${escaparHTML(p.cliente_nombre)} <span class="exponente-badge">${p.compradores.length}</span>`;
    detalleWrap.innerHTML = p.compradores.map(c => {
      const cod = escaparHTML(limpiarCodigoPersona(c.codigo, c.nombre));
      const cEst = getEstadoPagoInfo(c.estado_pago || 'pendiente');
      const pills = (c.pagos_unidades || []).map(u => {
        return `<span class="factura-unit-pill ${u.pagada ? 'ok' : 'no'}">#${u.num}${u.pagada ? '✓' : '○'}</span>`;
      }).join('');
      return `
        <div class="factura-persona-item">
          <div class="d-flex justify-content-between align-items-center">
            <div class="d-flex align-items-center gap-1">
              <span class="avatar-codigo">${cod}</span>
              <strong class="small">${escaparHTML(c.nombre)}</strong>
              <span class="small text-muted">(${c.cantidad}x)</span>
            </div>
            <span class="badge ${cEst.clase}" style="font-size:10px;">${c.unidades_pagadas}/${c.cantidad}</span>
          </div>
          <div class="mt-1 d-flex justify-content-between align-items-center flex-wrap">
            <div>${pills}</div>
            <span class="small fw-semibold">${formatearPesos(c.total)}</span>
          </div>
        </div>
      `;
    }).join('');
    document.getElementById('facDetalle').textContent = `Total punto: ${p.cantidad}x hamburguesa(s)`;
    montoTot = Number(p.total || 0);
    montoPag = Number(p.monto_pagado || 0);
    document.getElementById('facTotal').textContent = formatearPesos(montoTot);
    estado = p.estado_pago || 'pendiente';
    metodoTxt = p.metodo_pago || 'Pendiente';
    facturaNombreArchivo = `minifactura_punto_${p.id}`;
  } else {
    const cod = escaparHTML(generarIniciales(p.cliente_nombre));
    document.getElementById('facCliente').innerHTML = `<span class="avatar-codigo me-1">${cod}</span>${escaparHTML(p.cliente_nombre)}`;
    if (Number(p.cantidad || 1) > 1 && Array.isArray(p.pagos_unidades) && p.pagos_unidades.length > 0) {
      const pills = p.pagos_unidades.map(u => {
        return `<span class="factura-unit-pill ${u.pagada ? 'ok' : 'no'}">🍔 #${u.num} ${u.pagada ? '✓ ' + escaparHTML(u.metodo) : '○ Pend.'}</span>`;
      }).join('');
      detalleWrap.innerHTML = `<div class="factura-persona-item"><div class="small fw-semibold mb-1">Detalle por hamburguesa:</div><div>${pills}</div></div>`;
    } else {
      detalleWrap.innerHTML = '';
    }
    document.getElementById('facDetalle').textContent = `${p.cantidad}x unidad(es) (${formatearPesos(p.precio_unitario)})`;
    montoTot = Number(p.total || 0);
    montoPag = Number(p.monto_pagado || 0);
    document.getElementById('facTotal').textContent = formatearPesos(montoTot);
    estado = p.estado_pago || (Number(p.pagado) === 1 ? 'pagado' : 'pendiente');
    metodoTxt = p.metodo_pago || 'Pendiente';
    facturaNombreArchivo = `minifactura_pedido_${p.id}`;
  }

  const montoPend = Math.max(0, montoTot - montoPag);
  if (estado === 'parcial') {
    resumenPagoBox.classList.remove('d-none');
    document.getElementById('facMontoPagado').textContent = formatearPesos(montoPag);
    document.getElementById('facMontoPendiente').textContent = formatearPesos(montoPend);
  } else {
    resumenPagoBox.classList.add('d-none');
  }

  const obsBox = document.getElementById('facObsBox');
  if (obsMostrar) {
    obsBox.classList.remove('d-none');
    document.getElementById('facObs').textContent = obsMostrar;
  } else {
    obsBox.classList.add('d-none');
  }

  const badge = document.getElementById('facEstadoBadge');
  if (estado === 'pagado') {
    badge.textContent = 'PAGADO';
    badge.className = 'badge fs-6 px-3 py-2 bg-warning text-dark';
    document.getElementById('facMetodo').textContent = `Método: ${metodoTxt}`;
  } else if (estado === 'parcial') {
    badge.textContent = 'PAGO PARCIAL';
    badge.className = 'badge fs-6 px-3 py-2 badge-parcial';
    document.getElementById('facMetodo').textContent = `Abonado por: ${metodoTxt} · Falta ${formatearPesos(montoPend)}`;
  } else {
    badge.textContent = 'PENDIENTE DE PAGO';
    badge.className = 'badge fs-6 px-3 py-2 bg-danger';
    document.getElementById('facMetodo').textContent = 'Pago contraentrega / por confirmar';
  }
}

document.getElementById('btnDescargarFactura').addEventListener('click', async () => {
  const nodo = document.getElementById('facturaPreview');
  const canvas = await html2canvas(nodo, { scale: 2, backgroundColor: '#ffffff' });
  const link = document.createElement('a');
  link.download = `${facturaNombreArchivo}.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
});

// ================= ESTADÍSTICAS, COSTOS (INDIVIDUAL + GRUPAL), RETAIL, HISTOGRAMA Y EXCEL =================
const modalEstadisticas = new bootstrap.Modal(document.getElementById('modalEstadisticas'));
let ingredientes = [];
let comprasGrupales = [];
let chartHistograma = null;
let pedidosEstadisticas = [];
let timerAutoSaveFin = null;
let modoFinanzasActual = 'individual';

document.querySelectorAll('#tabsModoFinanzas button').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#tabsModoFinanzas button').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    modoFinanzasActual = btn.dataset.modo;
    document.getElementById('panelFinanzasIndividual').classList.toggle('d-none', modoFinanzasActual !== 'individual');
    document.getElementById('panelFinanzasGrupal').classList.toggle('d-none', modoFinanzasActual !== 'grupal');
    if (modoFinanzasActual === 'individual') {
      renderizarHistograma(pedidosEstadisticas);
    }
  });
});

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

  const agua = Math.round(finanzas.gasto_agua || 0);
  const luz = Math.round(finanzas.gasto_luz || 0);
  const gas = Math.round(finanzas.gasto_gas || 0);
  const otros = Math.round(finanzas.gasto_otros || 0);

  document.getElementById('finAgua').value = agua;
  document.getElementById('finLuz').value = luz;
  document.getElementById('finGas').value = gas;
  document.getElementById('finOtros').value = otros;

  document.getElementById('grpFinAgua').value = agua;
  document.getElementById('grpFinLuz').value = luz;
  document.getElementById('grpFinGas').value = gas;
  document.getElementById('grpFinOtros').value = otros;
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

async function cargarComprasGrupales() {
  try {
    const alcance = document.getElementById('estAlcance').value;
    const jParam = (alcance === 'actual' && jornadaActual !== 'todas') ? jornadaActual : 'todas';
    const json = await apiRequest('list_compras_grupales', 'GET', null, `&jornada_id=${encodeURIComponent(jParam)}`);
    comprasGrupales = json.data || [];
    renderizarComprasGrupales();
  } catch (e) {
    mostrarErrorSistema('Error al cargar compras grupales: ' + e.message);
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

function getTotalesComprasGrupales() {
  let grpIng = 0, grpEmp = 0, grpOtro = 0;
  comprasGrupales.forEach(item => {
    const c = Number(item.costo_total || 0);
    const cat = item.categoria || 'ingrediente';
    if (cat === 'empaque') grpEmp += c;
    else if (cat === 'otro') grpOtro += c;
    else grpIng += c;
  });
  return { grpIng, grpEmp, grpOtro, grpTotal: grpIng + grpEmp + grpOtro };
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

function renderizarComprasGrupales() {
  const tbody = document.getElementById('tbodyComprasGrupales');
  if (!tbody) return;
  if (!comprasGrupales.length) {
    tbody.innerHTML = '<tr><td colspan="5" class="text-center text-muted py-3">Sin compras grupales registradas. Agrega arriba tus compras del lote (ej: 28 panes, carne para 36, salsas, cajas = $420.000).</td></tr>';
  } else {
    tbody.innerHTML = comprasGrupales.map(cg => {
      const cat = cg.categoria || 'ingrediente';
      const badge = cat === 'empaque'
        ? '<span class="badge bg-info text-dark">Empaque</span>'
        : cat === 'otro'
          ? '<span class="badge bg-secondary">Otro</span>'
          : '<span class="badge bg-warning text-dark">Insumo</span>';
      return `
        <tr>
          <td>${badge}</td>
          <td class="fw-semibold">${escaparHTML(cg.concepto)}</td>
          <td class="text-muted">${escaparHTML(cg.cantidad_desc || cg.fecha || '')}</td>
          <td class="text-end" style="width:125px;">
            <input type="number" class="form-control form-control-sm text-end py-0 px-1 fw-semibold"
              value="${Number(cg.costo_total || 0)}" min="0" step="500"
              onchange="actualizarCostoCompraGrupal(${cg.id}, this.value)">
          </td>
          <td class="text-end">
            <button type="button" class="btn btn-outline-danger btn-sm py-0 px-1" onclick="eliminarCompraGrupal(${cg.id})">✕</button>
          </td>
        </tr>
      `;
    }).join('');
  }

  const { grpIng, grpEmp, grpOtro, grpTotal } = getTotalesComprasGrupales();
  document.getElementById('tfootGrpIng').textContent = formatearPesos(grpIng);
  document.getElementById('tfootGrpEmp').textContent = formatearPesos(grpEmp);
  document.getElementById('tfootGrpOtro').textContent = formatearPesos(grpOtro);
  document.getElementById('tfootGrpTotal').textContent = formatearPesos(grpTotal);

  const alcance = document.getElementById('estAlcance').value;
  const jAct = jornadas.find(x => String(x.id) === String(jornadaActual));
  document.getElementById('grpBadgeAlcance').textContent = (alcance === 'actual' && jAct)
    ? `Jornada: ${formatearFechaBonita(jAct.fecha)}`
    : 'Todas las jornadas';

  recalcularEstadisticasYFinanzas('datos');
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

window.actualizarCostoCompraGrupal = async function(id, nuevoValor) {
  const cg = comprasGrupales.find(x => Number(x.id) === Number(id));
  if (!cg) return;
  const costo = Math.max(0, parseFloat(nuevoValor) || 0);
  try {
    await apiRequest('save_compra_grupal', 'POST', {
      id: cg.id,
      jornada_id: cg.jornada_id,
      fecha: cg.fecha,
      categoria: cg.categoria || 'ingrediente',
      concepto: cg.concepto,
      cantidad_desc: cg.cantidad_desc || '',
      costo_total: costo
    });
    await cargarComprasGrupales();
  } catch (e) {
    alert('Error al actualizar compra grupal: ' + e.message);
  }
};

window.eliminarCompraGrupal = async function(id) {
  try {
    await apiRequest('delete_compra_grupal', 'POST', { id });
    await cargarComprasGrupales();
  } catch (e) {
    alert('Error al eliminar compra grupal: ' + e.message);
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

document.getElementById('formCompraGrupal').addEventListener('submit', async (e) => {
  e.preventDefault();
  const categoria = document.getElementById('cgCategoria').value;
  const concepto = document.getElementById('cgConcepto').value.trim();
  const cantidad_desc = document.getElementById('cgCantidadDesc').value.trim();
  const costo_total = parseFloat(document.getElementById('cgCostoTotal').value);
  if (!concepto || isNaN(costo_total) || costo_total < 0) return;

  const alcance = document.getElementById('estAlcance').value;
  const jAct = jornadas.find(x => String(x.id) === String(jornadaActual));
  const jId = (alcance === 'actual' && jornadaActual !== 'todas') ? jornadaActual : (jornadaActual !== 'todas' ? jornadaActual : null);
  const fecha = jAct ? jAct.fecha : new Date().toISOString().split('T')[0];

  try {
    await apiRequest('save_compra_grupal', 'POST', {
      jornada_id: jId,
      fecha,
      categoria,
      concepto,
      cantidad_desc,
      costo_total
    });
    document.getElementById('cgConcepto').value = '';
    document.getElementById('cgCantidadDesc').value = '';
    document.getElementById('cgCostoTotal').value = '';
    await cargarComprasGrupales();
  } catch (err) {
    alert('Error al guardar compra grupal: ' + err.message);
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
  await cargarComprasGrupales();
}

function getMetricasBase() {
  const lista = pedidosEstadisticas || [];
  let personasCount = 0;
  let totalUnidades = 0;
  let totalIngresos = 0;
  let totalCobrado = 0;

  lista.forEach(p => {
    const esGrupal = Number(p.es_grupal) === 1 && Array.isArray(p.compradores) && p.compradores.length > 0;
    personasCount += esGrupal ? p.compradores.length : 1;
    totalUnidades += Number(p.cantidad || 0);
    totalIngresos += Number(p.total || 0);
    totalCobrado += Number(p.monto_pagado || 0);
  });

  const { subIng, subEmp, totalVar } = getTotalesVariables();
  const { grpIng, grpEmp, grpOtro, grpTotal } = getTotalesComprasGrupales();
  const totalFijos = getTotalGastosFijos();

  // Métricas Individuales (Receta)
  const fijoPorUnidad = totalUnidades > 0 ? totalFijos / totalUnidades : totalFijos;
  const costoTotalUnit = totalVar + fijoPorUnidad;
  const costosTotalesInd = (totalUnidades * totalVar) + totalFijos;
  const gananciaInd = totalIngresos - costosTotalesInd;
  const margenInd = totalIngresos > 0 ? (gananciaInd / totalIngresos) * 100 : 0;
  const precioPromReal = totalUnidades > 0 ? totalIngresos / totalUnidades : 0;

  // Métricas Grupales (Compra real del lote)
  const inversionTotalGrupal = grpTotal + totalFijos;
  const gananciaNetaGrupal = totalIngresos - inversionTotalGrupal;
  const cajaRealGrupal = totalCobrado - inversionTotalGrupal;
  const costoRealPorUnidad = totalUnidades > 0 ? (inversionTotalGrupal / totalUnidades) : 0;

  return {
    lista,
    clientesCount: personasCount,
    totalPedidos: lista.length,
    totalUnidades,
    totalIngresos,
    totalCobrado,
    porCobrar: Math.max(0, totalIngresos - totalCobrado),
    subIng,
    subEmp,
    costoVarUnit: totalVar,
    totalFijos,
    fijoPorUnidad,
    costoTotalUnit,
    costosTotales: costosTotalesInd,
    gananciaReal: gananciaInd,
    margenReal: margenInd,
    precioPromReal,
    grpIng,
    grpEmp,
    grpOtro,
    grpTotal,
    inversionTotalGrupal,
    gananciaNetaGrupal,
    cajaRealGrupal,
    costoRealPorUnidad
  };
}

function recalcularEstadisticasYFinanzas(origenCambio = 'datos') {
  const m = getMetricasBase();

  // ---- PANEL INDIVIDUAL ----
  document.getElementById('estUnidades').textContent = m.totalUnidades;
  document.getElementById('estClientes').textContent = `${m.clientesCount} pers. / ${m.totalPedidos} pts`;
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

  // ---- PANEL GRUPAL (COMPRA REAL DEL LOTE) ----
  document.getElementById('grpCompraTotal').textContent = formatearPesos(m.grpTotal);
  document.getElementById('grpCompraDesglose').textContent = `Ing: ${formatearPesos(m.grpIng)} | Emp: ${formatearPesos(m.grpEmp)}`;
  document.getElementById('grpFijosTotal').textContent = formatearPesos(m.totalFijos);
  document.getElementById('grpTotalFijosMirror').textContent = `Total: ${formatearPesos(m.totalFijos)}`;
  document.getElementById('grpInversionTotal').textContent = formatearPesos(m.inversionTotalGrupal);
  document.getElementById('grpVentasTotal').textContent = formatearPesos(m.totalIngresos);
  document.getElementById('grpVentasCobrado').textContent = `Cobrado: ${formatearPesos(m.totalCobrado)}`;

  const cardRes = document.getElementById('cardGrpResultado');
  const lblRes = document.getElementById('grpResultadoLabel');
  const valRes = document.getElementById('grpResultadoValor');
  const eqEl = document.getElementById('grpPuntoEquilibrio');

  const precioRef = precioSim > 0 ? precioSim : (m.precioPromReal > 0 ? m.precioPromReal : 25000);
  const udsBreakeven = precioRef > 0 ? Math.ceil(m.inversionTotalGrupal / precioRef) : 0;
  const udsFaltan = Math.max(0, udsBreakeven - m.totalUnidades);

  if (m.gananciaNetaGrupal >= 0) {
    cardRes.style.background = '#e8f5e9';
    lblRes.className = 'fw-semibold text-success';
    lblRes.textContent = 'Ganancia Neta Real';
    valRes.className = 'fs-5 fw-bold text-success';
    valRes.textContent = '+' + formatearPesos(m.gananciaNetaGrupal);
    eqEl.className = 'fw-semibold text-success';
    eqEl.textContent = 'Inversión recuperada ✓';
  } else {
    cardRes.style.background = '#fdecea';
    lblRes.className = 'fw-semibold text-danger';
    lblRes.textContent = 'Pérdida Neta Real';
    valRes.className = 'fs-5 fw-bold text-danger';
    valRes.textContent = formatearPesos(m.gananciaNetaGrupal);
    eqEl.className = 'fw-semibold text-danger';
    eqEl.textContent = udsFaltan > 0 ? `Faltan ${udsFaltan} uds para cubrir` : 'Revisar precios';
  }

  const cajaEl = document.getElementById('grpCajaReal');
  cajaEl.textContent = (m.cajaRealGrupal >= 0 ? '+' : '') + formatearPesos(m.cajaRealGrupal);
  cajaEl.className = `fs-5 fw-bold ${m.cajaRealGrupal >= 0 ? 'text-success' : 'text-danger'}`;
  document.getElementById('grpCostoRealUnit').textContent = m.totalUnidades > 0
    ? `Real: ${formatearPesos(m.costoRealPorUnidad)}/u`
    : 'Sin ventas aún';

  // Comparativa Individual vs Grupal
  document.getElementById('compPrecioBase').textContent = formatearPesos(precioRef);
  document.getElementById('compCostoIndUnit').textContent = formatearPesos(m.costoTotalUnit);
  document.getElementById('compCostoRealUnit').textContent = m.totalUnidades > 0 ? formatearPesos(m.costoRealPorUnidad) : '$0';
  const difUnit = m.totalUnidades > 0 ? (m.costoRealPorUnidad - m.costoTotalUnit) : 0;
  const elDif = document.getElementById('compDifUnit');
  elDif.textContent = (difUnit > 0 ? '+' : '') + formatearPesos(difUnit);
  elDif.className = `text-end fw-bold ${difUnit > 0 ? 'text-danger' : 'text-success'}`;
  document.getElementById('compBreakevenUds').textContent = `${udsBreakeven} hamburguesa(s)`;
  document.getElementById('compPorCobrar').textContent = formatearPesos(m.porCobrar);

  const resumenTxt = document.getElementById('compResumenTexto');
  if (m.inversionTotalGrupal === 0) {
    resumenTxt.innerHTML = 'Agrega tus compras reales del lote a la izquierda (por ejemplo <strong>$420.000</strong> en insumos/empaques) para ver tu ganancia o pérdida neta frente a las ventas del día.';
  } else if (m.gananciaNetaGrupal >= 0) {
    resumenTxt.innerHTML = `Con <strong>${m.totalUnidades} hamburguesas</strong> vendidas (${formatearPesos(m.totalIngresos)}), ya cubriste los <strong>${formatearPesos(m.inversionTotalGrupal)}</strong> invertidos y tienes una <strong>ganancia neta real de ${formatearPesos(m.gananciaNetaGrupal)}</strong>.`;
  } else {
    resumenTxt.innerHTML = `Invertiste <strong>${formatearPesos(m.inversionTotalGrupal)}</strong> (Compra ${formatearPesos(m.grpTotal)} + Fijos ${formatearPesos(m.totalFijos)}). Con ${m.totalUnidades} vendidas (${formatearPesos(m.totalIngresos)}) llevas un saldo de <strong class="text-danger">${formatearPesos(m.gananciaNetaGrupal)}</strong>. Necesitas vender <strong>${udsFaltan} hamburguesa(s) más</strong> a ${formatearPesos(precioRef)} para quedar en cero.`;
  }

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

function actualizarFijosDesde(origen) {
  if (origen === 'ind') {
    finanzas.gasto_agua = Math.max(0, parseFloat(document.getElementById('finAgua').value) || 0);
    finanzas.gasto_luz = Math.max(0, parseFloat(document.getElementById('finLuz').value) || 0);
    finanzas.gasto_gas = Math.max(0, parseFloat(document.getElementById('finGas').value) || 0);
    finanzas.gasto_otros = Math.max(0, parseFloat(document.getElementById('finOtros').value) || 0);
    document.getElementById('grpFinAgua').value = Math.round(finanzas.gasto_agua);
    document.getElementById('grpFinLuz').value = Math.round(finanzas.gasto_luz);
    document.getElementById('grpFinGas').value = Math.round(finanzas.gasto_gas);
    document.getElementById('grpFinOtros').value = Math.round(finanzas.gasto_otros);
  } else {
    finanzas.gasto_agua = Math.max(0, parseFloat(document.getElementById('grpFinAgua').value) || 0);
    finanzas.gasto_luz = Math.max(0, parseFloat(document.getElementById('grpFinLuz').value) || 0);
    finanzas.gasto_gas = Math.max(0, parseFloat(document.getElementById('grpFinGas').value) || 0);
    finanzas.gasto_otros = Math.max(0, parseFloat(document.getElementById('grpFinOtros').value) || 0);
    document.getElementById('finAgua').value = Math.round(finanzas.gasto_agua);
    document.getElementById('finLuz').value = Math.round(finanzas.gasto_luz);
    document.getElementById('finGas').value = Math.round(finanzas.gasto_gas);
    document.getElementById('finOtros').value = Math.round(finanzas.gasto_otros);
  }
  recalcularEstadisticasYFinanzas('fijos');
  programarAutoGuardadoFinanzas();
}

document.querySelectorAll('.input-gasto-fijo').forEach(el => {
  el.addEventListener('input', () => actualizarFijosDesde('ind'));
});
document.querySelectorAll('.input-gasto-fijo-grp').forEach(el => {
  el.addEventListener('input', () => actualizarFijosDesde('grp'));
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
    metaExtra = semanas.map(s => `${s.pedidos} pts | Ventas: ${formatearPesos(s.ingresos)}`);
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
    metaExtra = entradas.map(e => `${e[1].ped} pts | Ventas: ${formatearPesos(e[1].ing)}`);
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
    metaExtra = entradas.map(e => `${e[1].ped} pts | Ventas: ${formatearPesos(e[1].ing)}`);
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

  // Hoja 1: Resumen y Rentabilidad (Individual + Grupal)
  const resumenRows = [
    ['Métrica Financiera / Operativa', 'Valor'],
    ['Fecha de exportación', new Date().toLocaleString('es-CO')],
    ['Alcance del reporte', document.getElementById('estAlcance').value === 'todas' ? 'Todas las jornadas' : 'Jornada actual'],
    ['Total personas compradoras', m.clientesCount],
    ['Total puntos de entrega / recogida', m.totalPedidos],
    ['Total hamburguesas vendidas', m.totalUnidades],
    ['Ventas registradas totales (COP)', m.totalIngresos],
    ['Dinero ya recaudado en caja (COP)', m.totalCobrado],
    ['Saldo pendiente por cobrar (COP)', m.porCobrar],
    ['Precio promedio real vendido (COP)', Math.round(m.precioPromReal)],
    ['', ''],
    ['--- MODO INDIVIDUAL (COSTO RECETA / U) ---', ''],
    ['Costo Ingredientes por hamburguesa (COP)', m.subIng],
    ['Costo Empaques por hamburguesa (COP)', m.subEmp],
    ['Total Costo Variable por hamburguesa (COP)', m.costoVarUnit],
    ['Total Gastos Fijos Netos (Agua+Luz+Gas+Otros) (COP)', m.totalFijos],
    ['Gasto Fijo prorrateado por hamburguesa (COP)', Math.round(m.fijoPorUnidad)],
    ['Costo Total individual por hamburguesa (COP)', Math.round(m.costoTotalUnit)],
    ['Costos Teóricos Totales (COP)', Math.round(m.costosTotales)],
    ['Utilidad Teórica Individual (COP)', Math.round(m.gananciaReal)],
    ['Retail / Margen Individual (%)', Number(m.margenReal.toFixed(2))],
    ['Precio de venta configurado (COP)', Math.round(precioSim)],
    ['Retail configurado (%)', Number(retailSim.toFixed(2))],
    ['Utilidad proyectada con precio configurado (COP)', Math.round(utilidadProy)],
    ['', ''],
    ['--- MODO GRUPAL (COMPRA REAL DEL LOTE) ---', ''],
    ['Compra Grupal Insumos/Ingredientes (COP)', m.grpIng],
    ['Compra Grupal Empaques (COP)', m.grpEmp],
    ['Compra Grupal Otros del lote (COP)', m.grpOtro],
    ['Total Compra Grupal del Lote (COP)', m.grpTotal],
    ['Costos Fijos Netos (COP)', m.totalFijos],
    ['INVERSIÓN / COSTO TOTAL REAL DEL LOTE (COP)', m.inversionTotalGrupal],
    ['GANANCIA / PÉRDIDA NETA REAL (Ventas - Inversión) (COP)', Math.round(m.gananciaNetaGrupal)],
    ['CAJA REAL (Ya Cobrado - Inversión) (COP)', Math.round(m.cajaRealGrupal)],
    ['Costo real por hamburguesa vendida (COP)', Math.round(m.costoRealPorUnidad)]
  ];
  const wsResumen = XLSX.utils.aoa_to_sheet(resumenRows);
  wsResumen['!cols'] = [{ wch: 54 }, { wch: 24 }];
  XLSX.utils.book_append_sheet(wb, wsResumen, 'Resumen_Rentabilidad');

  // Hoja 2: Ingredientes y Empaques (Individual)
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
  XLSX.utils.book_append_sheet(wb, wsIng, 'Costo_Individual_Receta');

  // Hoja 3: Compras Grupales del Lote
  const cgRows = [
    ['Fecha', 'Categoría', 'Concepto', 'Detalle / Cantidad', 'Costo Total (COP)'],
    ...comprasGrupales.map(c => [
      c.fecha || '',
      c.categoria || 'ingrediente',
      c.concepto,
      c.cantidad_desc || '',
      Number(c.costo_total || 0)
    ]),
    ['', '', 'Subtotal Insumos', '', m.grpIng],
    ['', '', 'Subtotal Empaques', '', m.grpEmp],
    ['', '', 'Subtotal Otros', '', m.grpOtro],
    ['', '', 'TOTAL COMPRA GRUPAL', '', m.grpTotal],
    ['', '', 'TOTAL GASTOS FIJOS NETOS', '', m.totalFijos],
    ['', '', 'INVERSIÓN TOTAL REAL', '', m.inversionTotalGrupal]
  ];
  const wsCG = XLSX.utils.aoa_to_sheet(cgRows);
  wsCG['!cols'] = [{ wch: 12 }, { wch: 14 }, { wch: 34 }, { wch: 18 }, { wch: 20 }];
  XLSX.utils.book_append_sheet(wb, wsCG, 'Compras_Grupales_Lote');

  // Hoja 4: Gastos Fijos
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

  // Hoja 5: Ventas por Semana
  const semRows = [
    ['Semana ISO', 'Rango de Fechas', 'Puntos', 'Hamburguesas Vendidas', 'Ingresos (COP)', 'Costo Variable Individual (COP)', 'Margen Bruto (COP)'],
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
  wsSem['!cols'] = [{ wch: 14 }, { wch: 26 }, { wch: 10 }, { wch: 22 }, { wch: 18 }, { wch: 26 }, { wch: 20 }];
  XLSX.utils.book_append_sheet(wb, wsSem, 'Ventas_Por_Semana');

  // Hoja 6: Detalle por Persona / Comprador
  const personasRows = [];
  m.lista.forEach(p => {
    const tipoStr = p.tipo_entrega === 'recogida' ? 'Recogida en local' : 'Domicilio';
    if (Number(p.es_grupal) === 1 && Array.isArray(p.compradores) && p.compradores.length > 0) {
      p.compradores.forEach(c => {
        personasRows.push({
          Pedido_ID: p.id,
          Fecha: p.fecha_pedido,
          Tipo_Entrega: tipoStr,
          Punto: p.cliente_nombre,
          Codigo: c.codigo || '',
          Comprador: c.nombre,
          Barrio: p.barrio,
          Direccion: p.direccion,
          Cantidad: Number(c.cantidad || 0),
          Pagadas: Number(c.unidades_pagadas || 0),
          Total: Number(c.total || 0),
          Monto_Pagado: Number(c.monto_pagado || 0),
          Saldo_Pendiente: Math.max(0, Number(c.total || 0) - Number(c.monto_pagado || 0)),
          Estado_Pago: c.estado_pago || 'pendiente',
          Metodos: c.metodo_pago || 'Pendiente',
          Entregado: Number(c.entregado) === 1 ? 'Sí' : 'No',
          Observaciones: c.observaciones || ''
        });
      });
    } else {
      personasRows.push({
        Pedido_ID: p.id,
        Fecha: p.fecha_pedido,
        Tipo_Entrega: tipoStr,
        Punto: p.cliente_nombre,
        Codigo: generarIniciales(p.cliente_nombre),
        Comprador: p.cliente_nombre,
        Barrio: p.barrio,
        Direccion: p.direccion,
        Cantidad: Number(p.cantidad || 0),
        Pagadas: Number(p.unidades_pagadas || 0),
        Total: Number(p.total || 0),
        Monto_Pagado: Number(p.monto_pagado || 0),
        Saldo_Pendiente: Math.max(0, Number(p.total || 0) - Number(p.monto_pagado || 0)),
        Estado_Pago: p.estado_pago || 'pendiente',
        Metodos: p.metodo_pago || 'Pendiente',
        Entregado: Number(p.entregado) === 1 ? 'Sí' : 'No',
        Observaciones: p.observaciones || ''
      });
    }
  });
  const wsPer = XLSX.utils.json_to_sheet(personasRows);
  XLSX.utils.book_append_sheet(wb, wsPer, 'Detalle_Personas_y_Pagos');

  const fechaHoy = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `Reporte_Hamburguesas_Rentabilidad_${fechaHoy}.xlsx`);
});

// ================= INICIO =================
cargarCocina();
cargarJornadas('todas');
cargarFinanzas();