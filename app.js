const API_GASTOS = 'https://appgestiongastos.onrender.com//api/gastos';
const API_CATEGORIAS = 'https://appgestiongastos.onrender.com//api/categorias';
const TOKEN_KEY = 'gastos_jwt_token';
const USER_KEY = 'gastos_auth_username';

const tokenInicial = localStorage.getItem(TOKEN_KEY);
if (!tokenInicial) {
  window.location.href = 'index.html';
}

const usuarioGuardado = localStorage.getItem(USER_KEY);
const usuarioActivoEl = document.getElementById('usuarioActivo');
if (usuarioActivoEl && usuarioGuardado) {
  usuarioActivoEl.textContent = `Usuario: ${usuarioGuardado}`;
}

function cerrarSesion() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
  window.location.href = 'index.html';
}

async function apiFetch(url, options = {}) {
  const token = localStorage.getItem(TOKEN_KEY);
  if (!token) {
    cerrarSesion();
    const err = new Error('Sesión no iniciada.');
    err.isAuthError = true;
    throw err;
  }

  const headers = {
    ...(options.headers || {}),
    Authorization: `Bearer ${token}`,
  };

  const res = await fetch(url, {
    ...options,
    headers,
  });

  if (res.status === 401 || res.status === 403) {
    cerrarSesion();
    const err = new Error('Sesión expirada o no autorizada.');
    err.isAuthError = true;
    throw err;
  }

  return res;
}

let modoEdicion = 'ID';
let comprobanteEdicion = '';
let categoriasCache = [];
let gastoOriginalEdicion = null;

function formatearMonto(monto) {
  return `S/ ${Number(monto || 0).toFixed(2)}`;
}

function escaparHTML(valor) {
  return String(valor ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function badgeEstado(estado) {
  const clases = {
    PENDIENTE: 'badge-pendiente',
    PAGADO: 'badge-pagado',
    ANULADO: 'badge-anulado',
  };
  const clase = clases[estado] || 'badge-pendiente';
  return `<span class="badge ${clase}">${escaparHTML(estado)}</span>`;
}

function extraerData(json) {
  return json && json.data !== undefined ? json.data : json;
}

async function leerError(respuesta, mensajePorDefecto) {
  try {
    const json = await respuesta.json();
    if (json && json.error) {
      const err = json.error;
      if (
        err.detalles &&
        Array.isArray(err.detalles) &&
        err.detalles.length > 0
      ) {
        const detallesStr = err.detalles
          .map((d) => `• ${d.campo}: ${d.mensaje}`)
          .join('\n');
        return `${err.mensaje || 'Error de validación'}:\n${detallesStr}`;
      }
      if (err.mensaje) return err.mensaje;
    }
    if (json && json.message) return json.message;
  } catch (_) {
    try {
      const texto = await respuesta.text();
      if (texto) return texto;
    } catch (__) {}
  }
  return mensajePorDefecto;
}

function hoy() {
  return new Date().toISOString().split('T')[0];
}

function parsearFechaParaInput(fechaStr) {
  if (!fechaStr) return hoy();
  if (fechaStr.includes('-')) return fechaStr;
  const [dia, mes, anio] = fechaStr.split('/');
  return `${anio}-${mes}-${dia}`;
}

async function cargarCategoriasEnSelect() {
  try {
    const res = await apiFetch(API_CATEGORIAS);
    if (!res.ok) return;
    const json = await res.json();
    const categorias = extraerData(json) || [];
    categoriasCache = categorias;
    const select = document.getElementById('categoriaId');
    const valorActual = select.value;
    select.innerHTML =
      '<option value="">-- Selecciona una categoría --</option>';
    categorias.forEach((cat) => {
      const opt = document.createElement('option');
      opt.value = cat.id;
      opt.textContent = cat.nombre;
      select.appendChild(opt);
    });
    if (valorActual) select.value = valorActual;
  } catch (e) {
    if (!e.isAuthError) {
      console.error('Error al cargar categorías:', e);
    }
  }
}

async function asignarCategoriaEnSelect(
  nombreCategoria,
  categoriaId = null,
  categoriaActiva = true,
) {
  const select = document.getElementById('categoriaId');
  const opciones = Array.from(select.options);
  const opcion = opciones.find(
    (o) =>
      (categoriaId !== null && Number(o.value) === Number(categoriaId)) ||
      o.textContent === nombreCategoria,
  );
  if (opcion) {
    select.value = opcion.value;
  } else if (categoriaId !== null && categoriaActiva === false) {
    const optInactiva = document.createElement('option');
    optInactiva.value = categoriaId;
    optInactiva.textContent = `${nombreCategoria} (Inactiva)`;
    select.appendChild(optInactiva);
    select.value = String(categoriaId);
  }
}

async function cargarTodos() {
  try {
    limpiarFiltros();
    await cargarCategoriasEnSelect();

    const res = await apiFetch(API_GASTOS);
    if (!res.ok) {
      throw new Error(
        await leerError(res, 'No se pudieron cargar los gastos.'),
      );
    }

    const json = await res.json();
    const gastos = extraerData(json) || [];
    const totalMeta = json.meta ? json.meta.total_registros : null;

    renderizarTabla(gastos);
    actualizarResumen(gastos, totalMeta);
  } catch (error) {
    if (error.isAuthError) return;
    console.error('Error al listar gastos:', error);
    alert(error.message);
  }
}

function actualizarResumen(gastos, totalRegistrosMeta = null) {
  const total = gastos.reduce((acc, g) => acc + Number(g.monto || 0), 0);
  document.getElementById('totalGastado').textContent = formatearMonto(total);
  document.getElementById('totalRegistros').textContent =
    totalRegistrosMeta !== null ? totalRegistrosMeta : gastos.length;
}

function renderizarTabla(lista) {
  const tbody = document.getElementById('tablaGastos');
  tbody.innerHTML = '';

  if (!lista || lista.length === 0) {
    tbody.innerHTML =
      '<tr><td colspan="8" class="mensaje-vacio">No se encontraron gastos</td></tr>';
    return;
  }

  lista.forEach((gasto) => {
    const excede = Boolean(gasto.excedePresupuesto);
    const inactiva = gasto.categoriaActiva === false;
    const celdaComprobante = gasto.numeroComprobante
      ? `<a href="javascript:void(0)" class="enlace-comprobante" onclick="cargarPorComprobanteEnFormulario('${escaparHTML(gasto.numeroComprobante)}')" title="Clic para cargar y editar por comprobante">${escaparHTML(gasto.numeroComprobante)}</a>`
      : '—';

    tbody.innerHTML += `
      <tr class="${excede ? 'fila-exceso' : ''}">
        <td>${escaparHTML(gasto.id)}</td>
        <td>${escaparHTML(gasto.descripcion)}</td>
        <td class="${excede ? 'monto-exceso' : ''}">${formatearMonto(gasto.monto)}</td>
        <td>${escaparHTML(gasto.fechaGasto ?? '')}</td>
        <td>${badgeEstado(gasto.estado)}</td>
        <td>${celdaComprobante}</td>
        <td>${escaparHTML(gasto.categoria)}${inactiva ? '<span class="badge-inactiva">Inactiva</span>' : ''}</td>
        <td>
          <div class="acciones-tabla">
            <button type="button" class="btn-info btn-sm"    onclick="verDetalle(${Number(gasto.id)})">Detalle</button>
            <button type="button" class="btn-editar btn-sm"  onclick="editarGasto(${Number(gasto.id)})">Editar</button>
            <button type="button" class="btn-peligro btn-sm" onclick="eliminarGasto(${Number(gasto.id)})">Eliminar</button>
          </div>
        </td>
      </tr>`;
  });
}

function limpiarFiltros() {
  document.getElementById('inputBuscarId').value = '';
  document.getElementById('inputBuscarDescripcion').value = '';
  document.getElementById('inputAvanzadoDescripcion').value = '';
  document.getElementById('inputAvanzadoEstado').value = '';
  document.getElementById('inputOrden').value = 'desc';
  document.getElementById('inputEliminarFecha').value = '';
}

function obtenerPayloadGasto() {
  const descripcion = document.getElementById('descripcion').value.trim();
  const monto = Number(document.getElementById('monto').value);
  const fechaGasto = document.getElementById('fechaGasto').value;
  const estado = document.getElementById('estado').value;
  const categoriaId = Number(document.getElementById('categoriaId').value);
  const numeroComprobante =
    document.getElementById('numeroComprobante').value.trim() || null;

  if (!descripcion) {
    alert('La descripción es obligatoria.');
    return null;
  }
  if (!monto || monto <= 0) {
    alert('El monto debe ser mayor a cero.');
    return null;
  }
  if (!fechaGasto) {
    alert('La fecha es obligatoria.');
    return null;
  }
  if (!categoriaId) {
    alert('Selecciona una categoría.');
    return null;
  }

  return {
    descripcion,
    monto,
    fechaGasto,
    estado,
    categoriaId,
    numeroComprobante,
  };
}

document.getElementById('formGasto').addEventListener('submit', async (e) => {
  e.preventDefault();

  const id = document.getElementById('idGasto').value;
  const payload = obtenerPayloadGasto();
  if (!payload) return;

  await cargarCategoriasEnSelect();
  const catSeleccionada = categoriasCache.find(
    (c) => Number(c.id) === payload.categoriaId,
  );
  if (catSeleccionada) {
    const presupuesto = Number(catSeleccionada.presupuesto || 0);
    let baseGastada = Number(catSeleccionada.totalGastado || 0);

    if (
      gastoOriginalEdicion &&
      gastoOriginalEdicion.categoria === catSeleccionada.nombre
    ) {
      baseGastada = Math.max(0, baseGastada - gastoOriginalEdicion.monto);
    }

    const nuevoTotal = baseGastada + payload.monto;
    if (nuevoTotal > presupuesto) {
      const exceso = nuevoTotal - presupuesto;
      const continuar = confirm(
        `⚠️ Advertencia: Este gasto excede el presupuesto de la categoría "${catSeleccionada.nombre}".\n\n` +
          `• Presupuesto definido: ${formatearMonto(presupuesto)}\n` +
          `• Acumulado actual: ${formatearMonto(baseGastada)}\n` +
          `• Nuevo acumulado: ${formatearMonto(nuevoTotal)} (Exceso: ${formatearMonto(exceso)})\n\n` +
          `¿Deseas guardar el gasto de todos modos?`,
      );
      if (!continuar) return;
    }
  }

  let metodo = 'POST';
  let url = API_GASTOS;

  if (modoEdicion === 'COMPROBANTE' && comprobanteEdicion) {
    metodo = 'PUT';
    url = `${API_GASTOS}/comprobante/${encodeURIComponent(comprobanteEdicion)}`;
  } else if (id) {
    metodo = 'PUT';
    url = `${API_GASTOS}/${id}`;
  }

  try {
    const res = await apiFetch(url, {
      method: metodo,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      throw new Error(await leerError(res, 'No se pudo guardar el gasto.'));
    }

    const mensajeExito =
      modoEdicion === 'COMPROBANTE'
        ? `Gasto con comprobante "${comprobanteEdicion}" actualizado correctamente.`
        : id
          ? 'Gasto actualizado correctamente.'
          : 'Gasto registrado correctamente.';

    alert(mensajeExito);
    cancelarEdicion();
    await cargarTodos();
  } catch (error) {
    if (error.isAuthError) return;
    console.error(`Error en ${metodo}:`, error);
    alert(error.message);
  }
});

async function cargarPorComprobanteEnFormulario(comprobanteParam) {
  let comprobante = comprobanteParam;
  if (!comprobante) {
    comprobante = document.getElementById('numeroComprobante').value.trim();
  }

  if (!comprobante) {
    return alert(
      'Ingresa un N.° de comprobante para buscar y cargar sus datos.',
    );
  }

  try {
    const res = await apiFetch(
      `${API_GASTOS}/comprobante/${encodeURIComponent(comprobante)}`,
    );
    if (res.status === 404) {
      return alert(
        `No se encontró ningún gasto con el comprobante "${comprobante}".`,
      );
    }
    if (!res.ok) {
      throw new Error(
        await leerError(res, 'Error al consultar el comprobante.'),
      );
    }

    const json = await res.json();
    const gasto = extraerData(json);
    await cargarCategoriasEnSelect();

    document.getElementById('idGasto').value = gasto.id;
    document.getElementById('descripcion').value = gasto.descripcion;
    document.getElementById('monto').value = gasto.monto;
    document.getElementById('fechaGasto').value = parsearFechaParaInput(
      gasto.fechaGasto,
    );
    document.getElementById('estado').value = gasto.estado;
    document.getElementById('numeroComprobante').value =
      gasto.numeroComprobante;
    document.getElementById('numeroComprobante').readOnly = true;

    await asignarCategoriaEnSelect(
      gasto.categoria,
      gasto.categoriaId,
      gasto.categoriaActiva,
    );

    modoEdicion = 'COMPROBANTE';
    comprobanteEdicion = gasto.numeroComprobante;
    gastoOriginalEdicion = {
      monto: Number(gasto.monto || 0),
      categoria: gasto.categoria,
    };

    document.getElementById('tituloFormulario').textContent =
      `✏️ Editando Gasto por Comprobante (${gasto.numeroComprobante})`;
    document.getElementById('btnGuardar').textContent =
      'Actualizar por Comprobante';
    document.getElementById('btnCancelar').classList.remove('oculto');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    document.getElementById('descripcion').focus();
  } catch (error) {
    if (error.isAuthError) return;
    console.error('Error al cargar por comprobante:', error);
    alert(error.message);
  }
}

async function editarGasto(id) {
  try {
    const res = await apiFetch(`${API_GASTOS}/${id}`);
    if (!res.ok) {
      throw new Error(await leerError(res, 'No se pudo cargar el gasto.'));
    }

    const json = await res.json();
    const gasto = extraerData(json);
    await cargarCategoriasEnSelect();

    document.getElementById('idGasto').value = gasto.id;
    document.getElementById('descripcion').value = gasto.descripcion;
    document.getElementById('monto').value = gasto.monto;
    document.getElementById('fechaGasto').value = parsearFechaParaInput(
      gasto.fechaGasto,
    );
    document.getElementById('estado').value = gasto.estado;
    document.getElementById('numeroComprobante').value =
      gasto.numeroComprobante ?? '';
    document.getElementById('numeroComprobante').readOnly = false;

    await asignarCategoriaEnSelect(
      gasto.categoria,
      gasto.categoriaId,
      gasto.categoriaActiva,
    );

    modoEdicion = 'ID';
    comprobanteEdicion = '';
    gastoOriginalEdicion = {
      monto: Number(gasto.monto || 0),
      categoria: gasto.categoria,
    };

    document.getElementById('tituloFormulario').textContent = 'Editar Gasto';
    document.getElementById('btnGuardar').textContent = 'Actualizar Gasto';
    document.getElementById('btnCancelar').classList.remove('oculto');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    document.getElementById('descripcion').focus();
  } catch (error) {
    if (error.isAuthError) return;
    console.error('Error al cargar gasto para editar:', error);
    alert(error.message);
  }
}

function cancelarEdicion() {
  document.getElementById('formGasto').reset();
  document.getElementById('idGasto').value = '';
  document.getElementById('numeroComprobante').readOnly = false;
  modoEdicion = 'ID';
  comprobanteEdicion = '';
  gastoOriginalEdicion = null;
  document.getElementById('tituloFormulario').textContent =
    'Registrar Nuevo Gasto';
  document.getElementById('btnGuardar').textContent = 'Guardar Gasto';
  document.getElementById('btnCancelar').classList.add('oculto');
  document.getElementById('fechaGasto').value = hoy();
  cargarCategoriasEnSelect();
}

async function eliminarGasto(id) {
  if (!confirm(`¿Deseas eliminar el gasto con ID ${id}?`)) return;
  try {
    const res = await apiFetch(`${API_GASTOS}/${id}`, { method: 'DELETE' });
    if (!res.ok) {
      throw new Error(await leerError(res, 'No se pudo eliminar.'));
    }
    await cargarTodos();
  } catch (error) {
    if (error.isAuthError) return;
    console.error('Error al eliminar gasto:', error);
    alert(error.message);
  }
}

async function eliminarPorFecha() {
  const fecha = document.getElementById('inputEliminarFecha').value;
  if (!fecha) {
    return alert('Selecciona una fecha para eliminar sus gastos.');
  }

  if (
    !confirm(`¿Estás seguro de eliminar TODOS los gastos de la fecha ${fecha}?`)
  ) {
    return;
  }

  try {
    const res = await apiFetch(`${API_GASTOS}/fecha/${fecha}`, {
      method: 'DELETE',
    });
    if (!res.ok) {
      throw new Error(
        await leerError(
          res,
          'No se pudieron eliminar los gastos de esa fecha.',
        ),
      );
    }

    const json = await res.json();
    const data = extraerData(json);
    alert(
      `Operación completada: se eliminaron ${data.cantidadEliminada} gasto(s) de la fecha ${fecha}.`,
    );
    await cargarTodos();
  } catch (error) {
    if (error.isAuthError) return;
    console.error('Error al eliminar por fecha:', error);
    alert(error.message);
  }
}

async function buscarPorId() {
  const id = document.getElementById('inputBuscarId').value;
  if (!id) return alert('Ingresa un ID para buscar.');
  try {
    const res = await apiFetch(`${API_GASTOS}/${id}`);
    if (res.status === 404) {
      renderizarTabla([]);
      document.getElementById('totalGastado').textContent = formatearMonto(0);
      document.getElementById('totalRegistros').textContent = 0;
      return;
    }
    if (!res.ok) {
      throw new Error(await leerError(res, 'No se pudo buscar el gasto.'));
    }
    const json = await res.json();
    const gasto = extraerData(json);
    renderizarTabla([gasto]);
    actualizarResumen([gasto], 1);
  } catch (error) {
    if (error.isAuthError) return;
    console.error('Error al buscar por ID:', error);
    alert(error.message);
  }
}

async function buscarPorDescripcion() {
  const descripcion = document
    .getElementById('inputBuscarDescripcion')
    .value.trim();
  if (!descripcion) return alert('Ingresa una descripción para buscar.');
  try {
    const res = await apiFetch(
      `${API_GASTOS}/buscar?descripcion=${encodeURIComponent(descripcion)}`,
    );
    if (!res.ok) {
      throw new Error(await leerError(res, 'Error al buscar por descripción.'));
    }
    const json = await res.json();
    const gastos = extraerData(json) || [];
    const totalMeta = json.meta ? json.meta.total_registros : null;

    renderizarTabla(gastos);
    actualizarResumen(gastos, totalMeta);
  } catch (error) {
    if (error.isAuthError) return;
    console.error('Error al buscar por descripción:', error);
    alert(error.message);
  }
}

async function buscarAvanzado() {
  const descripcion = document
    .getElementById('inputAvanzadoDescripcion')
    .value.trim();
  const estado = document.getElementById('inputAvanzadoEstado').value;

  const params = new URLSearchParams();
  if (descripcion) params.append('descripcion', descripcion);
  if (estado) params.append('estado', estado);

  try {
    const res = await apiFetch(
      `${API_GASTOS}/buscar/avanzado?${params.toString()}`,
    );
    if (!res.ok) {
      throw new Error(await leerError(res, 'Error en búsqueda avanzada.'));
    }
    const json = await res.json();
    const gastos = extraerData(json) || [];
    const totalMeta = json.meta ? json.meta.total_registros : null;

    renderizarTabla(gastos);
    actualizarResumen(gastos, totalMeta);
  } catch (error) {
    if (error.isAuthError) return;
    console.error('Error en búsqueda avanzada:', error);
    alert(error.message);
  }
}

async function listarOrdenados() {
  const orden = document.getElementById('inputOrden').value;
  try {
    const res = await apiFetch(`${API_GASTOS}/ordenados?orden=${orden}`);
    if (!res.ok) {
      throw new Error(await leerError(res, 'Error al ordenar gastos.'));
    }
    const json = await res.json();
    const gastos = extraerData(json) || [];
    const totalMeta = json.meta ? json.meta.total_registros : null;

    renderizarTabla(gastos);
    actualizarResumen(gastos, totalMeta);
  } catch (error) {
    if (error.isAuthError) return;
    console.error('Error al ordenar:', error);
    alert(error.message);
  }
}

async function verDetalle(id) {
  try {
    const res = await apiFetch(`${API_GASTOS}/${id}/detalle`);
    if (!res.ok) {
      throw new Error(await leerError(res, 'No se pudo cargar el detalle.'));
    }
    const json = await res.json();
    const d = extraerData(json);

    document.getElementById('modalDetalleContenido').innerHTML = `
      <div class="detalle-grid">
        <div class="detalle-seccion">
          <h4>Información del Gasto</h4>
          <table class="tabla-detalle">
            <tr><th>ID</th><td>${escaparHTML(d.id)}</td></tr>
            <tr><th>Descripción</th><td>${escaparHTML(d.descripcion)}</td></tr>
            <tr><th>Monto</th><td><strong>${formatearMonto(d.monto)}</strong></td></tr>
            <tr><th>Fecha</th><td>${escaparHTML(d.fechaGasto)}</td></tr>
            <tr><th>Estado</th><td>${badgeEstado(d.estado)}</td></tr>
            <tr><th>Comprobante</th><td>${escaparHTML(d.numeroComprobante ?? '—')}</td></tr>
            <tr><th>Categoría</th><td>${escaparHTML(d.categoria)}</td></tr>
          </table>
        </div>
        <div class="detalle-seccion">
          <h4>📊 Cálculos por Categoría "${escaparHTML(d.categoria)}"</h4>
          <div class="calculos-grid">
            <div class="calculo-item">
              <span class="calculo-label">Total gastado en categoría</span>
              <strong class="calculo-valor">${formatearMonto(d.totalCategoria)}</strong>
            </div>
            <div class="calculo-item">
              <span class="calculo-label">Promedio por gasto</span>
              <strong class="calculo-valor">${formatearMonto(d.promedioCategoria)}</strong>
            </div>
            <div class="calculo-item calculo-pct ${Number(d.porcentajePresupuesto) > 100 ? 'sobre-presupuesto' : ''}">
              <span class="calculo-label">% del presupuesto consumido</span>
              <strong class="calculo-valor">${Number(d.porcentajePresupuesto).toFixed(2)}%</strong>
            </div>
          </div>
          <div class="barra-presupuesto">
            <div class="barra-relleno" style="width: ${Math.min(Number(d.porcentajePresupuesto), 100)}%;
              background: ${Number(d.porcentajePresupuesto) > 100 ? '#dc2626' : '#2563eb'}">
            </div>
          </div>
        </div>
      </div>`;

    abrirModal('modalDetalle');
  } catch (error) {
    if (error.isAuthError) return;
    console.error('Error al ver detalle:', error);
    alert(error.message);
  }
}

function cerrarModalDetalle() {
  cerrarModal('modalDetalle');
}

async function abrirModalCategorias() {
  cambiarTabCategorias('activas');
  await Promise.all([
    cargarTablaCategorias(),
    cargarTablaCategoriasInactivas(),
  ]);
  abrirModal('modalCategorias');
}

function cambiarTabCategorias(tab) {
  const esActivas = tab === 'activas';
  document
    .getElementById('seccionCategoriasActivas')
    .classList.toggle('oculto', !esActivas);
  document
    .getElementById('seccionCategoriasInactivas')
    .classList.toggle('oculto', esActivas);
  document
    .getElementById('tabBtnActivas')
    .classList.toggle('activo', esActivas);
  document
    .getElementById('tabBtnInactivas')
    .classList.toggle('activo', !esActivas);
}

function cerrarModalCategorias() {
  cerrarModal('modalCategorias');
  cancelarEdicionCategoria();
}

async function cargarTablaCategorias() {
  try {
    const res = await apiFetch(API_CATEGORIAS);
    if (!res.ok) {
      throw new Error(await leerError(res, 'Error al cargar categorías.'));
    }
    const json = await res.json();
    const categorias = extraerData(json) || [];
    document.getElementById('contadorActivas').textContent = categorias.length;
    renderizarTablaCategorias(categorias);
  } catch (error) {
    if (error.isAuthError) return;
    console.error('Error al cargar categorías:', error);
    alert(error.message);
  }
}

async function cargarTablaCategoriasInactivas() {
  try {
    const res = await apiFetch(`${API_CATEGORIAS}/inactivas`);
    if (!res.ok) {
      throw new Error(
        await leerError(res, 'Error al cargar categorías eliminadas.'),
      );
    }
    const json = await res.json();
    const inactivas = extraerData(json) || [];
    document.getElementById('contadorInactivas').textContent = inactivas.length;
    renderizarTablaCategoriasInactivas(inactivas);
  } catch (error) {
    if (error.isAuthError) return;
    console.error('Error al cargar categorías inactivas:', error);
    alert(error.message);
  }
}

function renderizarTablaCategoriasInactivas(lista) {
  const tbody = document.getElementById('tablaCategoriasInactivas');
  tbody.innerHTML = '';
  if (!lista || lista.length === 0) {
    tbody.innerHTML =
      '<tr><td colspan="6" class="mensaje-vacio">No hay categorías eliminadas</td></tr>';
    return;
  }
  lista.forEach((cat) => {
    tbody.innerHTML += `
      <tr>
        <td>${escaparHTML(cat.id)}</td>
        <td>${escaparHTML(cat.nombre)} <span class="badge-inactiva">Inactiva</span></td>
        <td>${formatearMonto(cat.presupuesto)}</td>
        <td>${formatearMonto(cat.totalGastado)}</td>
        <td>${cat.cantidadGastos}</td>
        <td>
          <div class="acciones-tabla">
            <button type="button" class="btn-exito btn-sm" onclick="reactivarCategoria(${Number(cat.id)})">↺ Reactivar</button>
          </div>
        </td>
      </tr>`;
  });
}

async function reactivarCategoria(id) {
  try {
    const res = await apiFetch(`${API_CATEGORIAS}/${id}/reactivar`, {
      method: 'PUT',
    });
    if (!res.ok) {
      throw new Error(
        await leerError(res, 'No se pudo reactivar la categoría.'),
      );
    }
    await Promise.all([
      cargarTablaCategorias(),
      cargarTablaCategoriasInactivas(),
      cargarCategoriasEnSelect(),
    ]);
    await cargarTodos();
  } catch (error) {
    if (error.isAuthError) return;
    console.error('Error al reactivar categoría:', error);
    alert(error.message);
  }
}

function renderizarTablaCategorias(lista) {
  const tbody = document.getElementById('tablaCategorias');
  tbody.innerHTML = '';
  if (!lista || lista.length === 0) {
    tbody.innerHTML =
      '<tr><td colspan="6" class="mensaje-vacio">No hay categorías registradas</td></tr>';
    return;
  }
  lista.forEach((cat) => {
    tbody.innerHTML += `
      <tr>
        <td>${escaparHTML(cat.id)}</td>
        <td>${escaparHTML(cat.nombre)}</td>
        <td>${formatearMonto(cat.presupuesto)}</td>
        <td>${formatearMonto(cat.totalGastado)}</td>
        <td>${cat.cantidadGastos}</td>
        <td>
          <div class="acciones-tabla">
            <button type="button" class="btn-editar btn-sm" onclick="editarCategoria(${Number(cat.id)})">Editar</button>
            <button type="button" class="btn-peligro btn-sm" onclick="eliminarCategoria(${Number(cat.id)})">Eliminar</button>
          </div>
        </td>
      </tr>`;
  });
}

document
  .getElementById('formCategoria')
  .addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('idCategoria').value;
    const nombre = document.getElementById('nombreCategoria').value.trim();
    const presupuestoTexto = document
      .getElementById('presupuestoCategoria')
      .value.trim();

    if (!nombre) {
      return alert('El nombre de la categoría es obligatorio.');
    }

    if (
      presupuestoTexto === '' ||
      isNaN(presupuestoTexto) ||
      Number(presupuestoTexto) < 0
    ) {
      return alert(
        'El presupuesto es obligatorio y debe ser un número mayor o igual a 0.',
      );
    }

    const payload = {
      nombre: nombre,
      descripcion:
        document.getElementById('descripcionCategoria').value.trim() || null,
      presupuesto: Number(presupuestoTexto),
    };
    const metodo = id ? 'PUT' : 'POST';
    const url = id ? `${API_CATEGORIAS}/${id}` : API_CATEGORIAS;
    try {
      const res = await apiFetch(url, {
        method: metodo,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        throw new Error(
          await leerError(res, 'No se pudo guardar la categoría.'),
        );
      }
      cancelarEdicionCategoria();
      await Promise.all([
        cargarTablaCategorias(),
        cargarTablaCategoriasInactivas(),
        cargarCategoriasEnSelect(),
      ]);
      await cargarTodos();
    } catch (error) {
      if (error.isAuthError) return;
      console.error('Error al guardar categoría:', error);
      alert(error.message);
    }
  });

async function editarCategoria(id) {
  try {
    const res = await apiFetch(`${API_CATEGORIAS}/${id}`);
    if (!res.ok) {
      throw new Error(await leerError(res, 'No se pudo cargar la categoría.'));
    }
    const json = await res.json();
    const cat = extraerData(json);

    document.getElementById('idCategoria').value = cat.id;
    document.getElementById('nombreCategoria').value = cat.nombre;
    document.getElementById('descripcionCategoria').value =
      cat.descripcion ?? '';
    document.getElementById('presupuestoCategoria').value = cat.presupuesto;
    document.getElementById('btnGuardarCategoria').textContent =
      'Actualizar Categoría';
    document.getElementById('btnCancelarCategoria').classList.remove('oculto');
  } catch (error) {
    if (error.isAuthError) return;
    console.error('Error al editar categoría:', error);
    alert(error.message);
  }
}

async function eliminarCategoria(id) {
  if (
    !confirm(
      `¿Deseas eliminar la categoría con ID ${id}? Sus gastos ya registrados se conservarán en el historial.`,
    )
  )
    return;
  try {
    const res = await apiFetch(`${API_CATEGORIAS}/${id}`, { method: 'DELETE' });
    if (!res.ok) {
      throw new Error(
        await leerError(res, 'No se pudo eliminar la categoría.'),
      );
    }
    await Promise.all([
      cargarTablaCategorias(),
      cargarTablaCategoriasInactivas(),
      cargarCategoriasEnSelect(),
    ]);
    await cargarTodos();
  } catch (error) {
    if (error.isAuthError) return;
    console.error('Error al eliminar categoría:', error);
    alert(error.message);
  }
}

function cancelarEdicionCategoria() {
  document.getElementById('formCategoria').reset();
  document.getElementById('idCategoria').value = '';
  document.getElementById('btnGuardarCategoria').textContent =
    'Guardar Categoría';
  document.getElementById('btnCancelarCategoria').classList.add('oculto');
}

function abrirModal(id) {
  document.getElementById(id).classList.remove('oculto');
  document.getElementById('overlay').classList.remove('oculto');
  document.body.classList.add('modal-abierto');
}

function cerrarModal(id) {
  document.getElementById(id).classList.add('oculto');
  document.getElementById('overlay').classList.add('oculto');
  document.body.classList.remove('modal-abierto');
}

function cerrarTodosModales() {
  cerrarModal('modalDetalle');
  cerrarModal('modalCategorias');
  cancelarEdicionCategoria();
}

if (tokenInicial) {
  document.getElementById('fechaGasto').value = hoy();
  cargarTodos();
}
