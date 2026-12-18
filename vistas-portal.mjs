import { elemento as e, tarjeta, cifras, monto, fecha, periodo, progreso, perspectivas, medios, boton } from "./interfaz.mjs";

export function resumenInicio(datos, perfil) {
  const rejilla = e("div", null, "tarjetas");
  if (datos.caja) {
    const c = datos.caja;
    rejilla.append(tarjeta("Flujo de Caja", cifras([
      ["Entradas", monto(c.ingresos)], ["Salidas", monto(c.egresos)],
      ["Flujo neto", monto(c.flujo_neto)], ["Saldo", monto(c.saldo)],
    ])));
    if (c.serie?.length) {
      const lista = e("ul", null, "grafico");
      const maximo = Math.max(1, ...c.serie.flatMap(f => [Number(f.ingresos), Number(f.egresos)]));
      for (const fila of c.serie) {
        const li = e("li");
        li.append(e("strong", periodo(fila.periodo)));
        for (const [clave, nombre] of [["ingresos", "Entradas"], ["egresos", "Salidas"]]) {
          const barra = e("progress");
          barra.max = maximo;
          barra.value = Number(fila[clave]);
          barra.setAttribute("aria-label", `${nombre} de ${periodo(fila.periodo)}`);
          li.append(e("small", `${nombre} · ${monto(fila[clave])}`), barra);
        }
        lista.append(li);
      }
      rejilla.append(tarjeta("Caja · seis meses", lista));
    }
  }
  const indicadores = [["Alumnos", datos.alumnos], ["Grupos", datos.grupos],
    ["Profesores", datos.profesores], ["Disciplinas", datos.disciplinas]];
  if (indicadores.some(([, v]) => v != null)) rejilla.append(tarjeta("Indicadores operativos", cifras(indicadores)));
  if (datos.cuotas) {
    const c = datos.cuotas;
    const importes = c.importe == null ? [] : [
      ["Importe de cuotas", monto(c.importe)], ["Cobrado", monto(c.cobrado)], ["Pendiente", monto(c.saldo)],
    ];
    rejilla.append(tarjeta("Cuotas del período", progreso(c.pagadas, c.total),
      cifras([["Parciales", c.parciales], ["Pendientes", c.pendientes], ["Vencidas", c.vencidas], ...importes])));
  }
  if (datos.estimacion || datos.liquidacion) rejilla.append(...economia(datos));
  if (datos.historial?.length) {
    const lista = e("ul");
    for (const fila of datos.historial) lista.append(e("li", `${periodo(fila.periodo)} · ${monto(fila.total)}`));
    rejilla.append(tarjeta("Liquidaciones cerradas · seis meses", lista));
  }
  if (!rejilla.childElementCount) {
    rejilla.append(tarjeta("Resumen", e("p", datos.perspectiva ?
      "No hay indicadores disponibles para este período." : "Tu cuenta todavía no tiene un Inicio habilitado.")));
  }
  return rejilla;
}

export function economia(datos) {
  const tarjetas = [];
  if (datos.estimacion) {
    const v = datos.estimacion;
    tarjetas.push(tarjeta("Estimación actual", cifras([
      ["Bruto", monto(v.bruto)], ["Deducciones", monto(v.deducciones)],
      ["Neto estimado", monto(v.neto)], ["Horas computadas", v.horas],
    ]), e("small", "Puede variar antes del cierre.")));
  }
  if (datos.liquidacion) {
    const v = datos.liquidacion;
    tarjetas.push(tarjeta(v.cerrada ? "Liquidación cerrada" : "Liquidación abierta", cifras([
      ["Total registrado", monto(v.total)], ["Pagado", monto(v.pagado)], ["Saldo", monto(v.saldo)],
    ])));
  }
  return tarjetas;
}

export function listadoGrupos(grupos, abrir) {
  const contenedor = e("div");
  const campo = e("input");
  campo.type = "search";
  campo.placeholder = "Buscar grupo o disciplina";
  campo.setAttribute("aria-label", campo.placeholder);
  const lista = e("div", null, "tarjetas");
  const normalizar = s => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
  function pintar() {
    lista.replaceChildren();
    for (const g of grupos) {
      if (!normalizar(g.nombre + " " + g.disciplina).includes(normalizar(campo.value.trim()))) continue;
      const pie = [g.horario || "Sin horario registrado"];
      if (g.alumnos != null) pie.push(`${g.alumnos} alumnos`);
      const tarjetaGrupo = tarjeta(g.nombre, e("p", g.disciplina, "muted"), e("p", pie.join(" · ")));
      if (g.cuotas != null) tarjetaGrupo.append(progreso(g.pagadas, g.cuotas), boton("Ver cuotas", () => abrir(g)));
      lista.append(tarjetaGrupo);
    }
    if (!lista.childElementCount) lista.append(e("p", "No hay grupos que mostrar."));
  }
  campo.addEventListener("input", pintar);
  contenedor.append(campo, lista);
  pintar();
  return contenedor;
}

export function tarjetaCuota(fila) {
  const detalle = e("details", null, "panel");
  detalle.append(e("summary", `${fila.alumno} · ${fila.estado}`), cifras([
    ["Original", fila.original == null ? null : monto(fila.original)],
    ["Importe final", fila.total == null ? null : monto(fila.total)],
    ["Abonado", fila.abonado == null ? null : monto(fila.abonado)],
    ["Saldo", fila.saldo == null ? null : monto(fila.saldo)],
    ["Último pago", fila.fecha_pago ? fecha(fila.fecha_pago) : null],
  ]));
  return detalle;
}

export function tarjetaCobro(f) {
  return tarjeta(f.alumno, e("p", `${fecha(f.fecha)} · Pago #${f.id}`),
    cifras([["Importe", monto(f.importe)], ["Medio", medios[f.medio] ?? f.medio],
      ["Estado", f.estado === "anulado" ? "Anulado" : f.revision === "pendiente" ? "En revisión" : "Registrado"]]));
}
