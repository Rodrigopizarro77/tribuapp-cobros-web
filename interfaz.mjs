const pesos = new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS" });
const dia = new Intl.DateTimeFormat("es-AR", { dateStyle: "short", timeZone: "UTC" });
const mes = new Intl.DateTimeFormat("es-AR", { month: "long", year: "numeric", timeZone: "UTC" });

export const monto = valor => valor == null ? "—" : pesos.format(valor);
export const fecha = valor => valor ? dia.format(new Date(valor.slice(0, 10) + "T12:00:00Z")) : "—";
export const periodo = valor => mes.format(new Date(valor.slice(0, 7) + "-01T12:00:00Z"));
export const perspectivas = { administracion: "Administración", supervision: "Supervisión",
  actividad: "Mi actividad", disciplina: "Mi disciplina" };
export const medios = { efectivo: "Efectivo", transferencia: "Transferencia", tarjeta: "Tarjeta",
  mercadopago: "Mercado Pago", otro: "Otro" };

export function mesActual() {
  return new Intl.DateTimeFormat("sv-SE", { year: "numeric", month: "2-digit",
    timeZone: "America/Argentina/Buenos_Aires" }).format(new Date()).slice(0, 7);
}

export function rutasDe(perfil) {
  if (!perfil || perfil.cambiar_clave) return ["perfil"];
  const rutas = ["inicio"];
  if (!perfil.anterior && (["admin", "operador"].includes(perfil.rol) || perfil.consultas?.includes("grupos"))) rutas.push("grupos");
  if (perfil.cobro_web) {
    rutas.push("cobros");
    if (!perfil.anterior) rutas.push("mis-cobros");
  }
  if (perfil.profesor_id && (perfil.rol === "admin" || perfil.consultas?.includes("liquidaciones"))) {
    rutas.push("liquidaciones");
  }
  rutas.push("perfil");
  return rutas;
}

export function rutaValida(hash, perfil) {
  const ruta = hash.replace(/^#/, "").split("/")[0] || "inicio";
  const disponibles = rutasDe(perfil);
  return disponibles.includes(ruta) ? ruta : disponibles[0];
}

export function elemento(etiqueta, texto, clase) {
  const nodo = document.createElement(etiqueta);
  if (texto != null) nodo.textContent = texto;
  if (clase) nodo.className = clase;
  return nodo;
}

export function boton(texto, accion, clase = "secundario") {
  const control = elemento("button", texto, clase);
  control.type = "button";
  control.addEventListener("click", accion);
  return control;
}

export function enlace(texto, destino, clase) {
  const a = elemento("a", texto, clase);
  a.href = "#" + destino;
  return a;
}

export function tarjeta(titulo, ...contenido) {
  const panel = elemento("section", null, "panel tarjeta");
  panel.append(elemento("h2", titulo), ...contenido);
  return panel;
}

export function cifras(valores) {
  const lista = elemento("dl", null, "cifras");
  for (const [nombre, valor] of valores) {
    if (valor == null) continue;
    const item = elemento("div");
    item.append(elemento("dt", nombre), elemento("dd", valor));
    lista.append(item);
  }
  return lista;
}

export function progreso(cantidad, total) {
  const caja = elemento("div", null, "avance");
  const descripcion = elemento("p", total ? `${cantidad} de ${total} cuotas pagadas` : "Sin cuotas");
  caja.append(descripcion);
  if (total) {
    const barra = elemento("progress");
    barra.value = cantidad;
    barra.max = total;
    barra.setAttribute("aria-label", descripcion.textContent);
    caja.append(barra);
  }
  return caja;
}
