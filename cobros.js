import { importeApi, leerImporte, mostrarImporte } from "./importes.mjs";

const nodo = id => document.getElementById(id);
const formulario = nodo("cobrar");
const recibido = formulario.elements.recibido;
const aviso = nodo("aviso");
const confirmacion = nodo("confirmacion");
let cliente;
let usuario;
let alumno;
let solicitud;
let lineas = [];
let recibidoManual = false;
let ocupado = false;
let version = 0;
let confirmar;
let notificarCobro;
let buscarEstado;

function informar(texto = "", error = false) {
  aviso.textContent = texto;
  aviso.hidden = !texto;
  aviso.classList.toggle("error", error);
}

function vista(id) {
  for (const nombre of ["alumnos", "cobrar", "reintento", "comprobante"]) {
    nodo(nombre).hidden = nombre !== id;
  }
}

function centavosApi(valor) {
  return Math.round(Number(valor) * 100);
}

function guardarSolicitud(datos) {
  solicitud = datos;
  const clave = `tribu:cobro:${usuario.id}`;
  if (datos) sessionStorage.setItem(clave, JSON.stringify(datos));
  else sessionStorage.removeItem(clave);
}

async function ejecutar(boton, operacion) {
  if (ocupado || !usuario) return;
  if (!navigator.onLine) return informar("Sin conexión. No se puede registrar un cobro.", true);
  const generacion = version;
  ocupado = true;
  boton.disabled = true;
  informar();
  try {
    await operacion();
  } catch (error) {
    if (version === generacion) informar(error instanceof Error ? error.message : "No se pudo completar la operación.", true);
  } finally {
    ocupado = false;
    boton.disabled = false;
  }
}

export async function abrirCobros(conexion, perfil, alConfirmar, consultarEstado) {
  cliente = conexion;
  usuario = perfil;
  notificarCobro = alConfirmar;
  buscarEstado = consultarEstado;
  const generacion = version;
  const medios = await cliente.rpc("medios_cobro_habilitados");
  if (generacion !== version) return;
  if (medios.error && medios.error.code !== "PGRST202") throw new Error("No se pudieron consultar los medios de cobro.");
  const selectorMedio = formulario.elements.medio;
  for (const opcion of selectorMedio.options) {
    opcion.disabled = Array.isArray(medios.data) && !medios.data.includes(opcion.value);
  }
  const primera = [...selectorMedio.options].find(opcion => !opcion.disabled);
  const seleccion = selectorMedio.selectedOptions[0];
  const medioInicial = seleccion && !seleccion.disabled ? seleccion : primera;
  if (medioInicial) {
    for (const opcion of selectorMedio.options) opcion.defaultSelected = opcion === medioInicial;
    selectorMedio.value = medioInicial.value;
  }
  try {
    solicitud = JSON.parse(sessionStorage.getItem(`tribu:cobro:${usuario.id}`) || "null");
  } catch {
    solicitud = null;
  }
  vista(solicitud ? "reintento" : "alumnos");
}

export function limpiarCobros() {
  version++;
  usuario = null;
  solicitud = null;
  alumno = null;
  lineas = [];
  confirmacion.close();
  confirmar = null;
  nodo("resultados").replaceChildren();
  nodo("cargos").replaceChildren();
  nodo("buscar").reset();
  formulario.reset();
  nodo("confirmado").textContent = "";
  informar();
}

export const cobroEnCurso = () => ocupado || confirmacion.open;

function botonAlumno(fila) {
  const item = document.createElement("li");
  const boton = document.createElement("button");
  boton.type = "button";
  boton.className = "secundario";
  boton.textContent = fila.dni ? `${fila.nombre} · DNI ${fila.dni}` : fila.nombre;
  boton.addEventListener("click", () => ejecutar(boton, () => cargarCargos(fila)));
  item.append(boton);
  return item;
}

function entradaMonetaria(campo) {
  campo.addEventListener("focus", () => campo.select());
  campo.addEventListener("blur", () => {
    const valor = leerImporte(campo.value);
    if (valor !== null) campo.value = (valor / 100).toLocaleString("es-AR", {
      minimumFractionDigits: 2, maximumFractionDigits: 2,
    });
  });
}

function dibujarCargo(cargo) {
  const saldo = centavosApi(cargo.saldo);
  const fila = document.createElement("div");
  fila.className = "cargo";
  const descripcion = document.createElement("label");
  const seleccionar = document.createElement("input");
  seleccionar.type = "checkbox";
  const periodo = cargo.mes ? `${String(cargo.mes).padStart(2, "0")}/${cargo.anio}` : cargo.anio;
  descripcion.append(seleccionar, document.createTextNode(`${cargo.concepto} · ${periodo}`));
  const saldoTexto = document.createElement("small");
  saldoTexto.textContent = `Saldo ${mostrarImporte(saldo)}`;
  const importe = document.createElement("label");
  importe.hidden = true;
  const campo = document.createElement("input");
  campo.inputMode = "decimal";
  campo.disabled = true;
  campo.value = importeApi(saldo).replace(".", ",");
  importe.append("Importe a cobrar", campo);
  entradaMonetaria(campo);
  seleccionar.addEventListener("change", () => {
    campo.disabled = !seleccionar.checked;
    importe.hidden = !seleccionar.checked;
    actualizarTotales();
  });
  campo.addEventListener("input", actualizarTotales);
  fila.append(descripcion, saldoTexto, importe);
  lineas.push({ cargo: cargo.cargo_id, saldo, seleccionar, campo });
  return fila;
}

async function cargarCargos(fila) {
  const generacion = version;
  const { data, error } = await cliente.rpc(usuario.cobro_web === "propio" ? "consultar_cargos_cobro_portal" : "consultar_cargos_cobro",
    { p_alumno_id: fila.id });
  if (version !== generacion) return;
  if (error) throw new Error("No se pudieron consultar los cargos.");
  alumno = fila;
  recibidoManual = false;
  formulario.reset();
  lineas = [];
  nodo("nombre").textContent = fila.nombre;
  nodo("cargos").replaceChildren(...data.map(dibujarCargo));
  if (!data.length) nodo("cargos").textContent = "Este alumno no tiene cargos con saldo.";
  vista("cobrar");
  actualizarTotales();
  nodo("cambiar").focus();
}

function asignaciones() {
  return lineas.filter(linea => linea.seleccionar.checked)
    .map(({ cargo, saldo, campo }) => ({ cargo, saldo, monto: leerImporte(campo.value) }));
}

function calcularCobro() {
  const cargos = asignaciones();
  const total = cargos.reduce((suma, cargo) => suma + (cargo.monto ?? 0), 0);
  const valor = leerImporte(recibido.value);
  const valido = (usuario?.cobro_web !== "propio" || cargos.length > 0) && valor > 0 && valor >= total && cargos.every(c => c.monto > 0 && c.monto <= c.saldo);
  return { cargos, total, valor, valido };
}

function actualizarTotales() {
  let { total, valor, valido } = calcularCobro();
  if (!recibidoManual) recibido.value = total ? importeApi(total).replace(".", ",") : "";
  if (!recibidoManual) ({ valor, valido } = calcularCobro());
  const excedente = (valor ?? 0) - total;
  nodo("asignado").textContent = mostrarImporte(total);
  nodo("excedente").textContent = mostrarImporte(Math.max(0, excedente));
  nodo("revision").hidden = excedente <= 0;
  nodo("registrar").disabled = !valido || ocupado;
}

async function enviar() {
  vista("reintento");
  const generacion = version;
  const { data, error } = await cliente.rpc("registrar_cobro_web", solicitud);
  if (generacion !== version) return;
  if (error) {
    // Sin respuesta de PostgreSQL, el mismo identificador permite confirmar el resultado.
    if (error.code === "PGRST202" || (/^[A-Z0-9]{5}$/.test(error.code ?? "") && !error.code.startsWith("08"))) {
      guardarSolicitud(null);
      vista(alumno ? "cobrar" : "alumnos");
      if (error.code === "PGRST202") throw new Error("Falta instalar la migración de Cobros web.");
      throw new Error(["P0001", "22023", "42501", "23505"].includes(error.code)
        ? error.message : "El servidor rechazó el cobro. Revisá los datos e intentá nuevamente.");
    }
    vista("reintento");
    throw new Error("No se pudo confirmar el resultado del cobro.");
  }
  mostrarResultado(data);
}

function mostrarResultado(data) {
  const medio = [...formulario.elements.medio.options].find(o => o.value === solicitud.p_medio)?.textContent;
  const origen = alumno?.nombre;
  guardarSolicitud(null);
  formulario.reset();
  alumno = null;
  lineas = [];
  const estado = data.estado_revision === "pendiente" ? " · Pendiente de revisión" : "";
  nodo("confirmado").textContent = [origen, `Pago #${data.pago_id}`, mostrarImporte(centavosApi(data.monto_recibido)),
    medio, data.fecha, estado].filter(Boolean).join(" · ");
  vista("comprobante");
  nodo("otro").focus();
  notificarCobro?.();
}

nodo("buscar").addEventListener("submit", evento => {
  evento.preventDefault();
  const busqueda = evento.currentTarget.elements.busqueda.value.trim();
  ejecutar(evento.submitter, async () => {
    nodo("resultados").replaceChildren();
    const generacion = version;
    const { data, error } = await cliente.rpc(usuario.cobro_web === "propio" ? "buscar_alumnos_cobro_portal" : "buscar_alumnos_cobro_web",
      { p_busqueda: busqueda });
    if (generacion !== version) return;
    if (error) throw new Error("No se pudieron buscar alumnos.");
    nodo("resultados").replaceChildren(...data.map(botonAlumno));
    if (!data.length) informar("No se encontraron alumnos para esa búsqueda.");
  });
});

for (const id of ["cambiar", "otro"]) {
  nodo(id).addEventListener("click", () => {
    informar();
    vista("alumnos");
    nodo("buscar").elements.busqueda.focus();
  });
}

recibido.addEventListener("input", () => {
  recibidoManual = true;
  actualizarTotales();
});
entradaMonetaria(recibido);
formulario.elements.medio.addEventListener("wheel", evento => {
  if (document.activeElement === evento.currentTarget) evento.currentTarget.blur();
}, { passive: true });

formulario.addEventListener("submit", evento => {
  evento.preventDefault();
  const { cargos, valor, total, valido } = calcularCobro();
  if (ocupado) return;
  if (!valido) {
    informar("Verificá los importes. Cada asignación debe ser positiva y estar dentro del saldo; el recibido debe cubrir el total asignado.", true);
    return;
  }
  informar();
  const excedente = valor - total;
  nodo("detalle").textContent = `${alumno.nombre} · ${mostrarImporte(valor)} recibidos · ${total ? mostrarImporte(total) + " asignados." : "Sin cargos asignados."}`
    + (excedente ? ` Excedente de ${mostrarImporte(excedente)} pendiente de revisión.` : "");
  confirmacion.returnValue = "";
  confirmar = () => {
    if (!usuario || !alumno || !navigator.onLine) return informar("Sin conexión o sesión vencida.", true);
    ejecutar(nodo("registrar"), async () => {
      guardarSolicitud({
        p_alumno_id: alumno.id,
        p_recibido: importeApi(valor),
        p_medio: formulario.elements.medio.value,
        p_lineas: cargos.map(c => ({ cargo_id: c.cargo, monto: importeApi(c.monto) })),
        p_solicitud: crypto.randomUUID(),
      });
      await enviar();
    });
  };
  confirmacion.showModal();
});

confirmacion.addEventListener("close", () => {
  const accion = confirmar;
  confirmar = null;
  if (confirmacion.returnValue === "confirmar") accion?.();
});

nodo("reintentar").addEventListener("click", evento => ejecutar(evento.currentTarget, async () => {
  if (!solicitud) return;
  const generacion = version;
  const registrado = await buscarEstado?.(solicitud.p_solicitud);
  if (generacion !== version) return;
  if (registrado?.id) {
    if (registrado.estado === "anulado") {
      guardarSolicitud(null);
      vista("alumnos");
      throw new Error("El cobro se registró y luego fue anulado en escritorio.");
    }
    mostrarResultado({ pago_id: registrado.id, monto_recibido: registrado.importe,
      estado_revision: registrado.revision, fecha: registrado.fecha });
  } else {
    await enviar();
  }
}));
