export class ErrorPortal extends Error {
  constructor(mensaje, estado, codigo) {
    super(mensaje);
    this.estado = estado;
    this.codigo = codigo;
  }
}

export function apiPortal(url, clave, cliente) {
  return async (accion, datos = {}, signal) => {
    if (!navigator.onLine) throw new ErrorPortal("No hay conexión a internet.");
    const { data, error } = await cliente.auth.getSession();
    if (error || !data.session) throw new ErrorPortal("Iniciá sesión nuevamente.", 401);
    const respuesta = await fetch(new URL("/functions/v1/administracion", url), {
      method: "POST", cache: "no-store", credentials: "omit", signal,
      headers: { "Content-Type": "application/json", apikey: clave,
        Authorization: `Bearer ${data.session.access_token}` },
      body: JSON.stringify({ accion, datos }),
    });
    const resultado = await respuesta.json().catch(() => ({}));
    if (!respuesta.ok) throw new ErrorPortal(resultado.error ?? "El servicio no está disponible.",
      respuesta.status, resultado.code);
    return resultado;
  };
}

export async function perfilActual(api, cliente, usuario) {
  try {
    const perfil = await api("contexto");
    if (perfil.cambiar_clave) return perfil;
    const permiso = await cliente.rpc("permiso_cobro_portal");
    if (permiso.error && permiso.error.code !== "PGRST202") throw new ErrorPortal("No se pudo verificar el permiso de Cobros.");
    return { ...perfil, cobro_web: permiso.error ?
      (["admin", "operador"].includes(perfil.rol) ? "general" : null) : permiso.data };
  } catch (error) {
    // The older project still authorizes the existing Cobros UI through RLS.
    // Some gateways omit CORS on a missing Edge Function. The profile must still
    // be from the legacy schema; a migrated account always requires Edge validation.
    const ausente = error.estado === 404 && error.codigo === "NOT_FOUND";
    if (!ausente && !(error instanceof TypeError)) throw error;
    const r = await cliente.from("usuarios").select("*").eq("id", usuario.id).maybeSingle();
    if (r.error || !r.data?.activo || r.data.rol_acceso || !["admin", "operador"].includes(r.data.rol)) {
      throw new ErrorPortal("Tu cuenta no está habilitada para el portal.", 403);
    }
    return { id: r.data.id, nombre: r.data.nombre, rol: r.data.rol,
      anterior: true, consultas: [], cobro_web: "general" };
  }
}
