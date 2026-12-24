-- Super admin: estadísticas, mensajeros en turno en vivo, registro de acciones y borrado de una empresa.
-- Las acciones sobre cuentas las hace la función "cuentas" (verifica el permiso y deja el registro).
-- Solo agrega: no modifica tablas ni filas existentes.

create table public.auditoria_plataforma (
  id bigint generated always as identity primary key,
  actor text not null,    -- correo del super admin
  accion text not null,
  objetivo text not null, -- correo o nombre; se guarda como texto para que sobreviva al borrado
  creada_en timestamptz not null default now()
);
alter table public.auditoria_plataforma enable row level security;
revoke all on public.auditoria_plataforma from anon, authenticated;
grant all on public.auditoria_plataforma to service_role;

create function privado.estadisticas_plataforma() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  r jsonb;
  hoy date := (now() at time zone 'America/Bogota')::date;
begin
  if not privado.es_superadmin() then
    raise exception 'No tienes permiso.';
  end if;
  select jsonb_build_object(
    'dias', (select jsonb_agg(jsonb_build_object('dia', d.dia,
        'entregas', (select count(*) from public.entregas e where (e.entregada_en at time zone 'America/Bogota')::date = d.dia),
        'registros', (select count(*) from auth.users u join public.perfiles p on p.id = u.id
          where (u.created_at at time zone 'America/Bogota')::date = d.dia)) order by d.dia)
      from (select hoy - n as dia from generate_series(0, 29) n) d),
    'empresas', coalesce((select jsonb_agg(to_jsonb(t) order by t.entregas desc, t.nombre) from (
        select e.nombre, count(x.id) as entregas from public.empresas e
        join public.entregas x on x.empresa_id = e.id and x.entregada_en > now() - interval '30 days'
        group by e.id, e.nombre order by count(x.id) desc, e.nombre limit 10) t), '[]'::jsonb),
    'inactivas', coalesce((select jsonb_agg(jsonb_build_object('nombre', p.nombre, 'correo', p.correo, 'rol', p.rol) order by p.nombre)
      from public.perfiles p where p.activo and p.rol <> 'admin'
        and not exists (select 1 from public.entregas e where e.usuario_id = p.id and e.entregada_en > now() - interval '30 days')), '[]'::jsonb),
    'turnos_abiertos', (select count(*) from public.turnos where fin is null),
    'acciones', coalesce((select jsonb_agg(to_jsonb(a) order by a.id desc)
      from (select * from public.auditoria_plataforma order by id desc limit 50) a), '[]'::jsonb)
  ) into r;
  return r;
end $$;

-- Última posición de los mensajeros con turno abierto, de todas las empresas. Sin recorridos ni direcciones.
create function privado.en_vivo() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not privado.es_superadmin() then
    raise exception 'No tienes permiso.';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'nombre', p.nombre, 'empresa', e.nombre,
      'lat', x.lat, 'lng', x.lng, 'total', x.total, 'entregadas', x.entregadas, 'actualizado', x.actualizado) order by e.nombre, p.nombre)
    from public.posiciones x
    join public.perfiles p on p.id = x.usuario_id and p.activo
    join public.empresas e on e.id = p.empresa_id
    where exists (select 1 from public.turnos t where t.usuario_id = p.id and t.fin is null)), '[]'::jsonb);
end $$;

create function public.estadisticas_plataforma() returns jsonb language sql stable security invoker set search_path = '' as
$$ select privado.estadisticas_plataforma() $$;
create function public.en_vivo() returns jsonb language sql stable security invoker set search_path = '' as
$$ select privado.en_vivo() $$;

-- Borra la empresa, sus ofertas y las cuentas de todo su equipo en una sola operación. Solo la llama el servidor.
create function public.eliminar_empresa(p_empresa bigint) returns void language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.superadmins s join public.perfiles p on p.id = s.usuario_id where p.empresa_id = p_empresa) then
    raise exception 'La empresa tiene un super admin.';
  end if;
  delete from public.postulaciones where oferta_id in (select id from public.ofertas where empresa_id = p_empresa);
  delete from public.ofertas where empresa_id = p_empresa;
  delete from auth.users where id in (select id from public.perfiles where empresa_id = p_empresa); -- cascada
  delete from public.empresas where id = p_empresa;
end $$;

revoke all on function privado.estadisticas_plataforma(), privado.en_vivo(), public.estadisticas_plataforma(), public.en_vivo() from public, anon;
grant execute on function privado.estadisticas_plataforma(), privado.en_vivo(), public.estadisticas_plataforma(), public.en_vivo() to authenticated;
revoke all on function public.eliminar_empresa(bigint) from public, anon, authenticated;
grant execute on function public.eliminar_empresa(bigint) to service_role;
