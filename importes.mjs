const moneda = new Intl.NumberFormat("es-AR", {
  style: "currency", currency: "ARS", currencyDisplay: "narrowSymbol",
});

export const mostrarImporte = centavos => moneda.format(centavos / 100);

export function leerImporte(texto) {
  const entrada = texto.trim().replace(/^(\d+)\.(\d{1,2})$/, "$1,$2");
  if (!/^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?$/.test(entrada)) return null;
  const [entero, decimales = ""] = entrada.replaceAll(".", "").split(",");
  const centavos = Number(entero) * 100 + Number(decimales.padEnd(2, "0"));
  return Number.isSafeInteger(centavos) && centavos <= 999_999_999_999 ? centavos : null;
}

export function importeApi(centavos) {
  return (centavos / 100).toFixed(2);
}
