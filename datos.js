'use strict';
// Conexión con Supabase. La clave "publishable" es pública por diseño: el acceso lo controlan las reglas RLS.

// El enlace del correo de recuperación trae la sesión en la dirección; supabase-js la borra al leerla, así que se mira antes.
const ENLACE_CLAVE = { recuperando: /[#&]type=recovery/.test(location.hash), vencido: /[#&]error_code=otp_expired/.test(location.hash) };

const sb = supabase.createClient(NR_CONFIG.supabaseUrl, NR_CONFIG.supabaseKey);

// Conserva el código del error: permite distinguir un rechazo definitivo de un corte de señal.
const fallo = (error) => Object.assign(new Error(error.message), { code: error.code });

async function resultado(consulta) {
  const { data, error } = await consulta;
  if (error) throw fallo(error);
  return data;
}

async function funcion(cuerpo) {
  const { error } = await sb.functions.invoke('cuentas', { body: cuerpo });
  if (!error) return;
  const detalle = await error.context?.json?.().catch(() => null);
  throw new Error(detalle?.error || 'No hay conexión con el servidor.');
}

async function miPerfil() {
  const { data } = await sb.auth.getSession();
  if (!data.session) throw new Error('Inicia sesión.');
  const perfil = await resultado(sb.from('perfiles').select('*, empresas(nombre)').eq('id', data.session.user.id).maybeSingle());
  if (!perfil?.activo) {
    await sb.auth.signOut();
    throw new Error('Tu cuenta no está activa.');
  }
  return { ...perfil, empresa: perfil.empresas?.nombre || '' };
}

async function entrarCon(correo, clave) {
  const { error } = await sb.auth.signInWithPassword({ email: correo, password: clave });
  if (error) throw new Error(error.status === 429 ? 'Demasiados intentos. Espera unos minutos.' : 'Correo o contraseña incorrectos.');
}

async function mensajeros() {
  const yo = await miPerfil();
  const [personas, posiciones, turnos] = await Promise.all([
    resultado(sb.from('perfiles').select('*').eq('rol', 'mensajero').eq('empresa_id', yo.empresa_id).order('nombre')),
    resultado(sb.from('posiciones').select('*').eq('empresa_id', yo.empresa_id)),
    resultado(sb.from('turnos').select('*').eq('empresa_id', yo.empresa_id)
      .or(`fin.is.null,inicio.gte.${new Date().toLocaleDateString('en-CA', { timeZone: 'America/Bogota' })}T00:00:00-05:00`)
      .order('inicio', { ascending: false })),
  ]);
  const turnoDe = new Map(turnos.filter((t) => !t.fin).map((t) => [t.usuario_id, t]));
  const hoyDe = new Map(); // ingresos y salidas de hoy, el más reciente primero
  for (const t of turnos) hoyDe.set(t.usuario_id, [...(hoyDe.get(t.usuario_id) || []), t]);
  const porId = new Map(posiciones.map((p) => [p.usuario_id, p]));
  return personas
    .map((m) => {
      const p = porId.get(m.id);
      const turno = turnoDe.get(m.id) || null;
      const turnosHoy = hoyDe.get(m.id) || [];
      return p ? { ...m, ...p, actualizado: Date.parse(p.actualizado), turno, turnosHoy } : { ...m, turno, turnosHoy };
    })
    .sort((a, b) => b.activo - a.activo);
}

function validarClave(clave) {
  const motivo = NR.errorClave(clave);
  if (motivo) throw new Error(motivo);
}

// Traduce las operaciones de la app a Supabase.
async function pedir(metodo, url, datos = {}) {
  const [, recurso, id, extra] = url.split('/').filter(Boolean);
  const operacion = `${metodo} ${recurso}${id ? ' :id' : ''}${extra ? ` ${extra}` : ''}`;
  switch (operacion) {
    case 'POST registro':
      validarClave(datos.clave);
      await funcion({ ...datos, accion: 'registro' });
      return entrarCon(datos.correo, datos.clave);
    case 'POST recuperar':
      return funcion({ correo: datos.correo, accion: 'recuperar' });
    case 'POST nueva-clave': {
      const { data } = await sb.auth.getSession();
      if (!data.session) throw new Error('El enlace venció. Pide uno nuevo.');
      validarClave(datos.nueva);
      const { error } = await sb.auth.updateUser({ password: datos.nueva });
      if (error) throw new Error('No se pudo cambiar. Usa una contraseña distinta, de mínimo 8 caracteres.');
      return;
    }
    case 'POST entrar':
      return entrarCon(datos.correo, datos.clave);
    case 'POST eliminar-cuenta':
      await funcion({ accion: 'eliminar-cuenta', clave: datos.clave });
      await sb.auth.signOut({ scope: 'local' }); // la cuenta ya no existe: solo se olvida la sesión de este equipo
      return;
    case 'POST salir':
      return sb.auth.signOut();
    case 'GET yo': {
      const yo = await miPerfil();
      // Solo existe la fila si la base le dio el permiso de super admin.
      const permiso = await resultado(sb.from('superadmins').select('usuario_id').maybeSingle());
      return { ...yo, superadmin: Boolean(permiso) };
    }
    case 'GET cuentas':
      return resultado(sb.rpc('todas_las_cuentas'));
    case 'GET estadisticas':
      return resultado(sb.rpc('estadisticas_plataforma'));
    case 'GET en-vivo':
      return resultado(sb.rpc('en_vivo'));
    case 'PATCH cuentas :id':
      if (datos.clave !== undefined) validarClave(datos.clave);
      return funcion({ ...datos, id, accion: 'plataforma-editar' });
    case 'DELETE cuentas :id':
      return funcion({ ...datos, id, accion: 'plataforma-eliminar' });
    case 'DELETE empresas :id':
      return funcion({ ...datos, empresa: id, accion: 'plataforma-eliminar-empresa' });
    case 'POST clave': {
      const yo = await miPerfil();
      await entrarCon(yo.correo, datos.actual).catch(() => { throw new Error('La contraseña actual no es correcta.'); });
      validarClave(datos.nueva);
      const { error } = await sb.auth.updateUser({ password: datos.nueva });
      if (error) throw new Error('No se pudo cambiar. Usa una contraseña distinta, de mínimo 8 caracteres.');
      return;
    }
    case 'GET mensajeros':
      return mensajeros();
    case 'POST mensajeros':
      validarClave(datos.clave);
      return funcion({ ...datos, accion: 'crear-mensajero' });
    case 'PATCH mensajeros :id':
      return funcion({ ...datos, id, accion: 'editar-mensajero' });
    case 'POST posicion': {
      const yo = await miPerfil();
      return resultado(sb.from('posiciones').upsert({
        usuario_id: yo.id, empresa_id: yo.empresa_id, lat: datos.lat, lng: datos.lng,
        total: datos.total, entregadas: datos.entregadas, actualizado: new Date().toISOString(),
      }));
    }
    case 'DELETE posicion': {
      const yo = await miPerfil();
      return resultado(sb.from('posiciones').delete().eq('usuario_id', yo.id));
    }
    case 'GET turno': {
      const yo = await miPerfil();
      const [turno] = await resultado(sb.from('turnos').select('*').eq('usuario_id', yo.id)
        .order('inicio', { ascending: false }).limit(1));
      return { turno: turno || null };
    }
    case 'POST turno':
      return resultado(sb.rpc('marcar_turno', datos));
    case 'GET entregas': {
      // Supabase entrega máximo 1000 filas por consulta: se piden por páginas.
      const todas = [];
      for (let desde = 0; ; desde += 1000) {
        const pagina = await resultado(sb.from('entregas').select('*').gte('entregada_en', datos.desde)
          .order('entregada_en', { ascending: false }).order('id').range(desde, desde + 999));
        todas.push(...pagina);
        if (pagina.length < 1000) return todas;
      }
    }
    case 'POST entregas': {
      const yo = await miPerfil();
      const { error } = await sb.from('entregas').insert({ ...datos, empresa_id: yo.empresa_id });
      // 23505: ya estaba registrada (se reintentó un envío).
      if (error && error.code !== '23505') throw fallo(error);
      return;
    }
    case 'GET pendientes': {
      const todas = [];
      for (let desde = 0; ; desde += 1000) {
        const pagina = await resultado(sb.from('pendientes').select('*').gte('creada_en', datos.desde)
          .order('creada_en', { ascending: false }).order('id').range(desde, desde + 999));
        todas.push(...pagina);
        if (pagina.length < 1000) return todas;
      }
    }
    case 'POST pendientes': {
      const yo = await miPerfil();
      const { error } = await sb.from('pendientes').insert({ ...datos, empresa_id: yo.empresa_id });
      if (error && error.code !== '23505') throw fallo(error); // ya estaba registrado
      return;
    }
    case 'DELETE pendientes :id':
      return resultado(sb.from('pendientes').delete().eq('clave', id));
    case 'GET ruta-activa':
      return resultado(sb.from('ruta_activa').select('*'));
    case 'PUT ruta-activa': {
      const yo = await miPerfil();
      const { error } = await sb.from('ruta_activa').upsert(
        { empresa_id: yo.empresa_id, ...datos, actualizada: new Date().toISOString() }, { onConflict: 'usuario_id' });
      if (error) throw fallo(error);
      return;
    }
    case 'DELETE ruta-activa': {
      const yo = await miPerfil();
      return resultado(sb.from('ruta_activa').delete().eq('usuario_id', yo.id));
    }
    case 'POST rutas': {
      const { error } = await sb.from('rutas').insert(datos);
      if (error && error.code !== '23505') throw fallo(error); // ya estaba registrada
      return;
    }
    case 'GET rutas':
      return resultado(sb.from('rutas').select('*').gte('creada_en', datos.desde).order('creada_en', { ascending: false }).limit(1000));
    case 'DELETE entregas :id':
      return resultado(sb.from('entregas').delete().eq('clave', id));
    case 'GET ofertas':
      return resultado(sb.rpc('contratos'));
    case 'POST ofertas': {
      const yo = await miPerfil();
      return resultado(sb.from('ofertas').insert({
        empresa_id: yo.empresa_id, titulo: datos.titulo.trim(), descripcion: datos.descripcion.trim(),
        zona: datos.zona, fecha: datos.fecha, pago: datos.pago.trim(), cupos: Number(datos.cupos),
      }));
    }
    case 'PATCH ofertas :id':
      return resultado(sb.from('ofertas').update({ estado: 'cerrada' }).eq('id', id));
    case 'POST ofertas :id postular':
      return resultado(sb.from('postulaciones').insert({ oferta_id: Number(id), mensaje: datos.mensaje?.trim() || '' }));
    case 'PATCH postulaciones :id':
      return resultado(sb.from('postulaciones').update({ estado: datos.estado }).eq('id', id));
    default:
      throw new Error(`Operación desconocida: ${operacion}`);
  }
}
