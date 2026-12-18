import { apiPortal, ErrorPortal, perfilActual } from "./api-portal.mjs";
import { abrirCobros, limpiarCobros, cobroEnCurso } from "./cobros.js";
import { elemento as e, boton, enlace, cifras, fecha, medios, mesActual, monto, periodo,
  perspectivas, rutaValida, rutasDe, tarjeta } from "./interfaz.mjs";
import { economia, listadoGrupos, resumenInicio, tarjetaCobro, tarjetaCuota } from "./vistas-portal.mjs";

const nodo = id => document.getElementById(id);
const panel = nodo("portal");
const nav = nodo("navegacion");
const login = nodo("login");
const estado = nodo("estado-portal");
const nombres = { inicio: "Inicio", grupos: "Grupos", cobros: "Cobros",
  "mis-cobros": "Mis cobros", liquidaciones: "Liquidaciones", perfil: "Perfil" };
let cliente, api, perfil, usuario;
let periodoElegido = mesActual(), perspectiva, disciplina;
let solicitud, actualizacion, rutaActiva, ultimaVista, generacion = 0;

function informar(texto = "", error = false) {
  estado.textContent = texto;
  estado.classList.toggle("error", error);
  estado.hidden = !texto;
}
function validarVigencia(signal) {
  if (signal.aborted) throw new DOMException("Consulta cancelada", "AbortError");
}

function borrarSesion() {
  generacion++;
  solicitud?.abort();
  const anterior = usuario?.id;
  if (anterior) sessionStorage.removeItem(`tribu:cobro:${anterior}`);
  limpiarCobros();
  perfil = usuario = rutaActiva = ultimaVista = null;
  perspectiva = disciplina = undefined;
  periodoElegido = mesActual();
  panel.replaceChildren();
  nav.replaceChildren();
  panel.hidden = nav.hidden = nodo("operacion").hidden = nodo("salir").hidden = true;
  nodo("acceso").hidden = false;
  aplicarTema();
}

function aplicarTema(tema = undefined) {
  const clave = usuario ? `tribu:tema:${usuario.id}` : null;
  if (clave && tema) localStorage.setItem(clave, tema);
  document.documentElement.dataset.tema = clave ? (localStorage.getItem(clave) || "sistema") : "sistema";
}

async function cargarPerfil(authUser) {
  const turno = ++generacion;
  try {
    const datos = await perfilActual(api, cliente, authUser);
    if (turno !== generacion) return;
    usuario = authUser;
    perfil = datos;
    nodo("acceso").hidden = true;
    nodo("salir").hidden = false;
    aplicarTema();
    await mostrarRuta();
  } catch (error) {
    if (turno !== generacion) return;
    borrarSesion();
    if (error.estado === 401 || error.estado === 403) await cliente.auth.signOut({ scope: "local" });
    informar(error instanceof ErrorPortal ? error.message : "No se pudo verificar tu sesión.", true);
  }
}

async function verificarSesion() {
  if (!usuario || !navigator.onLine || cobroEnCurso()) return;
  const id = usuario.id;
  const turno = generacion;
  try {
    const actualizado = await perfilActual(api, cliente, usuario);
    if (usuario?.id !== id || turno !== generacion) return;
    if (JSON.stringify(actualizado) !== JSON.stringify(perfil)) {
      perfil = actualizado;
      limpiarCobros();
      rutaActiva = ultimaVista = null;
      await mostrarRuta();
    }
  } catch (error) {
    if (usuario?.id !== id || turno !== generacion) return;
    if (error.estado === 403 || error.estado === 401) {
      borrarSesion();
      informar("Tu sesión ya no está habilitada. Contactá a Administración.", true);
      await cliente.auth.signOut({ scope: "local" });
    } else {
      solicitud?.abort();
      panel.replaceChildren();
      rutaActiva = ultimaVista = null;
      limpiarCobros();
      nodo("operacion").hidden = true;
      informar("No se pudo verificar el acceso. Volvé a intentar.", true);
    }
  }
}

function navegacion(ruta) {
  nav.replaceChildren(...rutasDe(perfil).map(id => {
    const link = enlace(nombres[id], id, id === "cobros" ? "accion-cobro" : undefined);
    if (id === ruta) link.setAttribute("aria-current", "page");
    return link;
  }));
  nav.hidden = ruta === "cobros" || perfil.cambiar_clave;
}

async function mostrarRuta() {
  if (!perfil) return;
  let ruta = rutaValida(location.hash, perfil);
  if (cobroEnCurso()) {
    if (rutaActiva === "cobros" && ruta !== "cobros") history.replaceState(null, "", "#cobros");
    return;
  }

  solicitud?.abort();
  const controlador = new AbortController();
  solicitud = controlador;
  const signal = controlador.signal;
  const anterior = rutaActiva;
  rutaActiva = ruta;
  navegacion(ruta);
  if (location.hash !== `#${ruta}`) history.replaceState(null, "", `#${ruta}`);
  panel.hidden = ruta === "cobros";
  nodo("operacion").hidden = true;
  panel.replaceChildren();
  if (anterior === "cobros" && ruta !== "cobros") limpiarCobros();
  informar("Cargando…");
  try {
    if (!navigator.onLine) throw new ErrorPortal("Sin conexión. Conectate para consultar tus datos.");
    if (ruta === "cobros") {
      if (!navigator.onLine) throw new ErrorPortal("No hay conexión. No se puede registrar un cobro.");
      await abrirCobros(cliente, perfil, () => { ultimaVista = null; }, async id => {
        try {
          return await api("estado_cobro", { solicitud: id });
        } catch (error) {
          // The original RPC already returns the result for the same UUID.
          if (perfil?.anterior && error.estado === 404) return null;
          throw error;
        }
      });
      validarVigencia(signal);
      nodo("operacion").hidden = false;
    } else if (ruta === "perfil") {
      mostrarPerfil();
    } else if (ruta === "mis-cobros") {
      mostrarMisCobros(signal);
    } else if (ruta === "liquidaciones") {
      await mostrarLiquidaciones(signal);
    } else {
      await mostrarInicio(ruta, signal);
    }
    validarVigencia(signal);
    informar();
  } catch (error) {
    if (signal.aborted) return;
    if (error.estado === 401) {
      borrarSesion();
      informar("La sesión terminó. Volvé a ingresar.", true);
      return;
    }
    panel.hidden = false;
    panel.replaceChildren(tarjeta("Consulta no disponible", boton("Reintentar", mostrarRuta)));
    informar(error instanceof ErrorPortal ? error.message : "No se pudo obtener la información. Verificá la conexión.", true);
    if (error.estado === 403) void verificarSesion();
  }
}

function parametrosInicio() {
  return { canal: "web", periodo: periodoElegido + "-01",
    ...(perspectiva ? { perspectiva } : {}), ...(perspectiva === "disciplina" && disciplina ? { disciplina } : {}) };
}

async function mostrarInicio(ruta, signal) {
  if (perfil.anterior) {
    const entidades = [["alumnos", "activo", "Alumnos activos"], ["grupos", "activo", "Grupos activos"],
      ["profesores", "activo", "Profesores activos"], ["disciplinas", "activa", "Disciplinas activas"]];
    const valores = await Promise.all(entidades.map(async ([tabla, campo, nombre]) => {
      const r = await cliente.from(tabla).select("id", { count: "exact", head: true }).eq(campo, true);
      return [nombre, r.error ? null : r.count];
    }));
    validarVigencia(signal);
    panel.append(e("h1", `¡Hola, ${perfil.nombre}!`), tarjeta("Indicadores actuales", cifras(valores)),
      tarjeta("Cobros", enlace("Registrar cobro", "cobros", "principal")),
      e("p", "Las perspectivas personalizadas se habilitan al publicar el backend de Inicio.", "muted"));
    return;
  }

  let datos;
  try {
    datos = await api("inicio_dashboard", parametrosInicio(), signal);
  } catch (error) {
    if (error.estado !== 403 || !perspectiva) throw error;
    perspectiva = disciplina = undefined;
    datos = await api("inicio_dashboard", parametrosInicio(), signal);
  }
  validarVigencia(signal);
  ultimaVista = datos;
  perspectiva = datos.perspectiva ?? undefined;
  disciplina = datos.disciplina ?? undefined;
  const cabecera = e("section", null, "hero");
  cabecera.append(e("p", perspectivas[perspectiva] ?? "Inicio", "contexto"),
    e("h1", ruta === "grupos" ? "Grupos" : `¡Hola, ${perfil.nombre}!`),
    e("p", periodo(datos.periodo)));
  if (datos.actualizado_en) {
    cabecera.append(e("small", `Actualizado ${new Intl.DateTimeFormat("es-AR", {
      dateStyle: "short", timeStyle: "short",
    }).format(new Date(datos.actualizado_en))}`));
  }
  const controles = e("div", null, "controles");
  const fecha = e("input");
  fecha.type = "month";
  fecha.max = mesActual();
  fecha.min = "1900-01";
  fecha.value = periodoElegido;
  fecha.setAttribute("aria-label", "Período");
  fecha.addEventListener("change", () => {
    if (!fecha.validity.valid || !fecha.value) return;
    periodoElegido = fecha.value;
    disciplina = undefined;
    void mostrarRuta();
  });
  controles.append(fecha, boton("Actualizar", mostrarRuta));
  if (datos.perspectivas.length > 1) {
    const selector = opciones(datos.perspectivas.map(k => [k, perspectivas[k]]), perspectiva, "Perspectiva");
    selector.addEventListener("change", async () => {
      perspectiva = selector.value;
      disciplina = undefined;
      if (datos.preferencia?.recordar) {
        try { await api("guardar_preferencia_inicio", { ...parametrosInicio(), recordar: true }); }
        catch { informar("No se pudo recordar la perspectiva.", true); }
      }
      await mostrarRuta();
    });
    controles.prepend(selector);
  }
  if (perspectiva === "disciplina" && datos.disciplinas_disponibles?.length) {
    const selector = opciones(datos.disciplinas_disponibles.map(d => [d.id, d.nombre]), disciplina, "Disciplina");
    selector.addEventListener("change", () => { disciplina = Number(selector.value); void mostrarRuta(); });
    controles.append(selector);
  }
  cabecera.append(controles);
  if (ruta === "inicio" && rutasDe(perfil).includes("cobros")) {
    cabecera.append(enlace("Registrar cobro", "cobros", "principal"));
  }
  panel.append(cabecera, ruta === "inicio" ? resumenInicio(datos, perfil) :
    listadoGrupos(datos.detalle_grupos ?? [], g => mostrarGrupo(g, signal)));
}

function opciones(pares, valor, nombre) {
  const selector = e("select");
  selector.setAttribute("aria-label", nombre);
  for (const [id, titulo] of pares) {
    const opcion = e("option", titulo);
    opcion.value = id;
    selector.append(opcion);
  }
  if (valor != null) selector.value = valor;
  return selector;
}

function mostrarGrupo(grupo, signal) {
  panel.replaceChildren(boton("Volver a grupos", mostrarRuta), e("h1", grupo.nombre), e("p", grupo.disciplina));
  const lista = e("div");
  const filtro = opciones([["", "Todas"], ["pagada", "Pagadas"], ["parcial", "Parciales"],
    ["pendiente", "Pendientes"], ["anulada", "Anuladas"]], "", "Estado");
  const buscar = e("input");
  buscar.type = "search";
  buscar.placeholder = "Buscar en las cuotas cargadas";
  buscar.setAttribute("aria-label", buscar.placeholder);
  const filas = [];
  let cursor;
  function pintar() {
    lista.replaceChildren(...filas.filter(f => (!filtro.value || f.estado === filtro.value) &&
      f.alumno.toLocaleLowerCase().includes(buscar.value.trim().toLocaleLowerCase())).map(tarjetaCuota));
    if (!lista.childElementCount) lista.append(e("p", "No hay cuotas para mostrar."));
  }
  buscar.addEventListener("input", pintar);
  filtro.addEventListener("change", pintar);
  const parametros = parametrosInicio();
  const mas = boton("Cargar más", cargar);
  panel.append(buscar, filtro, lista, mas);
  async function cargar() {
    mas.disabled = true;
    try {
      const r = await api("inicio_detalle_grupo", { ...parametros, grupo: grupo.id, despues: cursor }, signal);
      validarVigencia(signal);
      filas.push(...r.filas);
      cursor = r.filas.at(-1)?.id;
      pintar();
      mas.hidden = r.filas.length < 50;
      informar();
    } catch (error) {
      if (!signal.aborted) informar(error instanceof ErrorPortal ? error.message : "No se pudieron cargar las cuotas.", true);
    } finally { mas.disabled = false; }
  }
  void cargar();
}

async function mostrarLiquidaciones(signal) {
  const lista = e("div", null, "tarjetas");
  const mas = boton("Más períodos", cargar);
  let antes;
  panel.append(e("h1", "Mis liquidaciones"), lista, mas);
  async function cargar() {
    mas.disabled = true;
    try {
      const filas = await api("liquidaciones_web", { antes }, signal);
      validarVigencia(signal);
      for (const l of filas) lista.append(tarjeta(periodo(l.periodo),
        cifras([["Liquidación", l.cerrada_en ? "Cerrada" : "Abierta"], ["Total", monto(l.total)],
          ["Pagado", monto(l.pagado)], ["Saldo", monto(l.saldo)]]),
        boton("Ver detalle", () => detalleLiquidacion(l.periodo, signal))));
      if (!lista.childElementCount) lista.append(e("p", "No hay liquidaciones registradas."));
      antes = filas.at(-1)?.periodo;
      mas.hidden = filas.length < 36;
    } finally { mas.disabled = false; }
  }
  await cargar();
}

async function detalleLiquidacion(periodoIso, signal) {
  try {
    const r = await api("detalle_liquidacion_web", { periodo: periodoIso }, signal);
    validarVigencia(signal);
    panel.replaceChildren(boton("Volver a liquidaciones", mostrarRuta), e("h1", periodo(periodoIso)));
    const reporte = e("article", null, "reporte");
    reporte.append(e("h2", `Liquidación · ${periodo(periodoIso)}`), ...economia(r.inicio));
    const pagos = r.pagos.map(p => e("p", `${fecha(p.fecha)} · ${monto(p.importe)}`));
    reporte.append(tarjeta("Pagos registrados", ...(pagos.length ? pagos : [e("p", "No hay pagos registrados.")])));
    if (r.lineas.length) reporte.append(tarjeta("Conceptos de la liquidación", ...r.lineas.map(l =>
      e("p", [l.concepto, monto(l.monto), l.porcentaje != null ? `${l.porcentaje} %` : null,
        l.horas != null ? `${l.horas} h` : null, l.tarifa_hora != null ? `${monto(l.tarifa_hora)} por hora` : null]
        .filter(Boolean).join(" · ")))));
    panel.append(reporte);
    if (r.inicio.liquidacion?.cerrada) panel.append(boton("Imprimir o guardar PDF", async () => {
      try {
        await api("detalle_liquidacion_web", { periodo: periodoIso }, signal);
        validarVigencia(signal);
        print();
      } catch (error) {
        if (!signal.aborted) informar(error instanceof ErrorPortal ? error.message : "No se pudo autorizar el reporte.", true);
      }
    }));
    informar();
  } catch (error) {
    if (!signal.aborted) informar(error instanceof ErrorPortal ? error.message : "No se pudo abrir la liquidación.", true);
  }
}

function mostrarMisCobros(signal) {
  const form = e("form", null, "panel");
  const hoy = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Argentina/Buenos_Aires",
    year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const filtros = ["desde", "hasta"].map(id => {
    const label = e("label", id === "desde" ? "Desde" : "Hasta");
    const input = e("input");
    input.type = "date";
    input.name = id;
    input.required = true;
    input.max = input.value = hoy;
    label.append(input);
    return label;
  });
  const medio = opciones([["", "Todos los medios"], ...Object.entries(medios)], "", "Medio de pago");
  const filtrar = e("button", "Consultar");
  form.append(...filtros, medio, filtrar);
  const resumen = e("div");
  const lista = e("section", null, "tarjetas");
  const mas = boton("Más cobros", () => { void cargar(true); });
  mas.hidden = true;
  let ultimo, parametros, pendiente = false;
  panel.append(e("h1", "Mis cobros"), form, resumen, lista, mas);
  async function cargar(siguiente = false) {
    if (pendiente) return;
    pendiente = true;
    filtrar.disabled = mas.disabled = true;
    if (!siguiente) {
      ultimo = undefined;
      parametros = { desde: form.elements.desde.value, hasta: form.elements.hasta.value, medio: medio.value || null };
      lista.replaceChildren();
      resumen.replaceChildren();
    }
    informar("Consultando cobros…");
    try {
      const datos = await api("mis_cobros", {
        ...parametros, antes_fecha: ultimo?.fecha, antes_id: ultimo?.id,
      }, signal);
      validarVigencia(signal);
      ultimo = datos.filas.at(-1);
      if (!siguiente) resumen.replaceChildren(tarjeta("Resumen del rango", cifras([
        ["Cobros vigentes", datos.cantidad], ["Total registrado", monto(datos.total)],
        ...Object.entries(datos.medios ?? {}).map(([m, v]) => [medios[m] ?? m, monto(v)]),
      ])));
      lista.append(...datos.filas.map(tarjetaCobro));
      if (!datos.filas.length && !siguiente) lista.append(e("p", "No hay cobros para este rango."));
      mas.hidden = datos.filas.length < 50;
      informar();
    } catch (error) {
      if (!signal.aborted) informar(error instanceof ErrorPortal ? error.message : "No se pudo consultar el historial.", true);
    } finally {
      pendiente = false;
      filtrar.disabled = mas.disabled = false;
    }
  }
  form.addEventListener("submit", evento => { evento.preventDefault(); void cargar(); });
  void cargar();
}

function mostrarPerfil() {
  panel.append(e("h1", "Perfil"),
    tarjeta(perfil.nombre, e("p", perfil.rol_nombre ?? perfil.rol), e("small", "TribuApp Web · 2.0")));
  const tema = opciones([["sistema", "Tema del dispositivo"], ["claro", "Claro"], ["oscuro", "Nocturno"]],
    document.documentElement.dataset.tema, "Tema");
  tema.addEventListener("change", () => aplicarTema(tema.value));
  panel.append(tarjeta("Apariencia", tema));
  if (ultimaVista?.perspectivas?.length > 1) {
    const preferencia = ultimaVista.preferencia;
    const selector = opciones(ultimaVista.perspectivas.map(k => [k, perspectivas[k]]),
      preferencia?.perspectiva ?? perspectiva, "Perspectiva predeterminada");
    const recordar = e("input");
    recordar.type = "checkbox";
    recordar.checked = Boolean(preferencia?.recordar);
    const label = e("label", "Recordar última perspectiva");
    label.prepend(recordar);
    panel.append(tarjeta("Preferencias de Inicio", selector, label, boton("Guardar preferencia", async () => {
      try {
        await api("guardar_preferencia_inicio", { ...parametrosInicio(), disciplina: undefined,
          perspectiva: selector.value, recordar: recordar.checked });
        perspectiva = selector.value;
        disciplina = undefined;
        informar("Preferencia guardada.");
      } catch (error) { informar(error.message, true); }
    })));
  }
  if (!perfil.anterior) {
    const form = e("form");
    const campos = ["Contraseña actual", "Contraseña nueva", "Confirmar contraseña"].map((nombre, indice) => {
      const label = e("label", nombre);
      const input = e("input");
      input.type = "password";
      input.required = true;
      input.autocomplete = indice ? "new-password" : "current-password";
      label.append(input);
      form.append(label);
      return input;
    });
    const enviar = e("button", "Cambiar contraseña");
    form.append(enviar);
    form.addEventListener("submit", async evento => {
      evento.preventDefault();
      if (campos[1].value !== campos[2].value) return informar("Las contraseñas nuevas no coinciden.", true);
      enviar.disabled = true;
      try {
        await api("clave_propia", { clave_actual: campos[0].value, clave: campos[1].value });
        borrarSesion();
        await cliente.auth.signOut({ scope: "local" });
        informar("Contraseña actualizada. Ingresá nuevamente.");
      } catch (error) { informar(error.message, true); }
      finally { enviar.disabled = false; form.reset(); }
    });
    panel.append(tarjeta(perfil.cambiar_clave ? "Cambio de contraseña obligatorio" : "Contraseña", form));
  }
  panel.append(tarjeta("Instalar TribuApp Web",
    e("p", "En Android, buscá Instalar aplicación en el menú del navegador. En iPhone, elegí Agregar a pantalla de inicio desde Compartir.")));
}

login.addEventListener("submit", async evento => {
  evento.preventDefault();
  const b = evento.submitter;
  if (!cliente) return informar("Falta configurar Supabase.", true);
  b.disabled = true;
  informar("Ingresando…");
  try {
    const { data, error } = await cliente.auth.signInWithPassword({
      email: login.elements.email.value.trim(), password: login.elements.password.value,
    });
    if (error) throw new Error("Revisá tu correo y contraseña.");
    await cargarPerfil(data.user);
  } catch (error) { informar(error.message, true); }
  finally { login.elements.password.value = ""; b.disabled = false; }
});
nodo("ver-clave").addEventListener("click", evento => {
  const campo = login.elements.password;
  const visible = campo.type === "password";
  campo.type = visible ? "text" : "password";
  evento.currentTarget.textContent = visible ? "Ocultar contraseña" : "Mostrar contraseña";
  evento.currentTarget.setAttribute("aria-pressed", String(visible));
});
nodo("salir").addEventListener("click", async () => {
  if (cobroEnCurso()) return informar("Terminá la operación de cobro antes de cerrar sesión.", true);
  borrarSesion();
  await cliente.auth.signOut({ scope: "local" });
  informar("Sesión cerrada.");
});
addEventListener("hashchange", () => void mostrarRuta());
addEventListener("offline", () => {
  nodo("red").hidden = false;
  solicitud?.abort();
  panel.replaceChildren();
  nodo("operacion").hidden = true;
  limpiarCobros();
  rutaActiva = ultimaVista = null;
});
addEventListener("online", async () => {
  nodo("red").hidden = true;
  await verificarSesion();
  if (perfil) await mostrarRuta();
});
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") void verificarSesion();
});

try {
  const { supabaseUrl, supabasePublishableKey } = await import("./config.js");
  const { createClient } = await import("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/+esm");
  cliente = createClient(supabaseUrl, supabasePublishableKey);
  api = apiPortal(supabaseUrl, supabasePublishableKey, cliente);
  const { data } = await cliente.auth.getSession();
  if (data.session) await cargarPerfil(data.session.user);
  cliente.auth.onAuthStateChange((evento, sesion) => {
    if (evento === "SIGNED_OUT" || !sesion) {
      if (usuario) borrarSesion();
    } else if (usuario && usuario.id !== sesion.user.id) {
      borrarSesion();
      setTimeout(() => void cargarPerfil(sesion.user), 0);
    }
  });
  setInterval(() => {
    if (document.visibilityState === "visible") void verificarSesion();
  }, 60_000);
} catch {
  informar("No se pudo conectar con Supabase. Revisá la configuración y la conexión.", true);
}

if ("serviceWorker" in navigator) {
  void navigator.serviceWorker.register("./sw.js").then(registro => {
    const mostrar = () => { nodo("actualizar-app").hidden = !registro.waiting; };
    mostrar();
    registro.addEventListener("updatefound", () => registro.installing?.addEventListener("statechange", mostrar));
    nodo("actualizar-app").addEventListener("click", () => {
      if (cobroEnCurso() || rutaActiva === "cobros") {
        informar("Volvé al Inicio antes de actualizar.");
        return;
      }
      navigator.serviceWorker.addEventListener("controllerchange", () => location.reload(), { once: true });
      registro.waiting?.postMessage("activar");
    });
  }).catch(() => {});
}
