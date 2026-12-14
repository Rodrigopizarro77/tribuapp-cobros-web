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
  if (ocupado) return;
  ocupado = true;
  boton.disabled = true;
  informar();
  try {
    await operacion();
  } catch (error) {
    informar(error instanceof Error ? error.message : "No se pudo completar la operación.", true);
  } finally {
    ocupado = false;
    boton.disabled = false;
  }
}

async function iniciar(user) {
  const { data, error } = await cliente.from("usuarios").select("id, rol, activo").eq("id", user.id).maybeSingle();
  if (error || !data?.activo || !["admin", "operador"].includes(data.rol)) {
    await cliente.auth.signOut({ scope: "local" });
    throw new Error("Tu usuario no está habilitado para Cobros.");
  }
  usuario = data;
  solicitud = JSON.parse(sessionStorage.getItem(`tribu:cobro:${usuario.id}`) || "null");
  nodo("acceso").hidden = true;
  nodo("operacion").hidden = false;
  nodo("salir").hidden = false;
  vista(solicitud ? "reintento" : "alumnos");
}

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
  const { data, error } = await cliente.rpc("consultar_cargos_cobro", { p_alumno_id: fila.id });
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
  const valido = valor > 0 && valor >= total && cargos.every(c => c.monto > 0 && c.monto <= c.saldo);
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
  const { data, error } = await cliente.rpc("registrar_cobro_web", solicitud);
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
  guardarSolicitud(null);
  formulario.reset();
  alumno = null;
  lineas = [];
  const estado = data.estado_revision === "pendiente" ? " · Pendiente de revisión" : "";
  nodo("confirmado").textContent = `Pago #${data.pago_id} · ${mostrarImporte(centavosApi(data.monto_recibido))}${estado}`;
  vista("comprobante");
  nodo("otro").focus();
}

nodo("login").addEventListener("submit", evento => {
  evento.preventDefault();
  const login = evento.currentTarget;
  ejecutar(evento.submitter, async () => {
    if (!cliente) throw new Error("Falta configurar la conexión a Supabase.");
    try {
      const { data, error } = await cliente.auth.signInWithPassword({
        email: login.elements.email.value.trim(),
        password: login.elements.password.value,
      });
      if (error || !data.user) throw new Error("No se pudo iniciar sesión. Verificá tus datos y la conexión.");
      await iniciar(data.user);
      nodo("buscar").elements.busqueda.focus();
    } finally {
      login.elements.password.value = "";
    }
  });
});

nodo("salir").addEventListener("click", evento => ejecutar(evento.currentTarget, async () => {
  const { error } = await cliente.auth.signOut({ scope: "local" });
  if (error) throw new Error("No se pudo cerrar la sesión. Intentá nuevamente.");
  usuario = null;
  solicitud = null;
  alumno = null;
  lineas = [];
  nodo("resultados").replaceChildren();
  nodo("cargos").replaceChildren();
  nodo("buscar").reset();
  formulario.reset();
  nodo("confirmado").textContent = "";
  nodo("operacion").hidden = true;
  nodo("salir").hidden = true;
  nodo("acceso").hidden = false;
  nodo("login").elements.email.focus();
}));

nodo("buscar").addEventListener("submit", evento => {
  evento.preventDefault();
  const busqueda = evento.currentTarget.elements.busqueda.value.trim();
  ejecutar(evento.submitter, async () => {
    nodo("resultados").replaceChildren();
    const { data, error } = await cliente.rpc("buscar_alumnos_cobro_web", { p_busqueda: busqueda });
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
  confirmacion.addEventListener("close", () => {
    if (confirmacion.returnValue !== "confirmar") return;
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
  }, { once: true });
  confirmacion.showModal();
});

nodo("reintentar").addEventListener("click", evento => ejecutar(evento.currentTarget, enviar));

try {
  const { supabaseUrl, supabasePublishableKey } = await import("./config.js");
  if (!supabaseUrl || !supabasePublishableKey) throw new Error("Configuración incompleta.");
  const { createClient } = await import("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/+esm");
  cliente = createClient(supabaseUrl, supabasePublishableKey);
  const { data } = await cliente.auth.getSession();
  if (data.session) await iniciar(data.session.user);
} catch (error) {
  informar(cliente ? error.message : "No se pudo configurar Cobros. Verificá la conexión y la configuración.", true);
}
