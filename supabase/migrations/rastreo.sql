-- Rastreo desde la app Android con la pantalla apagada: el servicio del celular no usa la sesión
-- del mensajero, sino una llave que solo sirve para reportar su posición durante un turno.
-- Solo agrega: no modifica tablas ni filas existentes.

create table privado.llaves_rastreo (
  llave_hash bytea primary key, -- sha256; la llave no se guarda
  usuario_id uuid not null references public.perfiles (id) on delete cascade,
  creada timestamptz not null default now()
);
create index on privado.llaves_rastreo (usuario_id);
alter table privado.llaves_rastreo enable row level security;
revoke all on privado.llaves_rastreo from public, anon, authenticated;

create function privado.crear_llave_rastreo() returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  llave uuid := gen_random_uuid();
begin
  if privado.mi_rol() is distinct from 'mensajero' then
    raise exception 'No tienes permiso.';
  end if;
  delete from privado.llaves_rastreo where usuario_id = auth.uid() and creada < now() - interval '2 days';
  insert into privado.llaves_rastreo (llave_hash, usuario_id)
  values (sha256(convert_to(llave::text, 'UTF8')), auth.uid());
  return llave;
end $$;

-- false: la llave no vale o no hay turno abierto; el celular deja de enviar.
create function privado.reportar_posicion(llave uuid, lat double precision, lng double precision, total int, entregadas int)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  p public.perfiles;
begin
  select perfiles.* into p from privado.llaves_rastreo l join public.perfiles on perfiles.id = l.usuario_id
  where l.llave_hash = sha256(convert_to(reportar_posicion.llave::text, 'UTF8'))
    and perfiles.activo and perfiles.rol = 'mensajero';
  if p.id is null or not privado.en_turno(p.id) then
    return false;
  end if;
  insert into public.posiciones as actual (usuario_id, empresa_id, lat, lng, total, entregadas, actualizado)
  values (p.id, p.empresa_id, reportar_posicion.lat, reportar_posicion.lng,
    reportar_posicion.total, reportar_posicion.entregadas, now())
  on conflict (usuario_id) do update set
    lat = excluded.lat, lng = excluded.lng, total = excluded.total,
    entregadas = excluded.entregadas, actualizado = excluded.actualizado;
  return true;
end $$;

create function public.crear_llave_rastreo() returns uuid
language sql security invoker set search_path = '' as $$ select privado.crear_llave_rastreo() $$;

create function public.reportar_posicion(llave uuid, lat double precision, lng double precision, total int default 0, entregadas int default 0)
returns boolean language sql security invoker set search_path = '' as
$$ select privado.reportar_posicion(llave, lat, lng, total, entregadas) $$;

revoke all on function privado.crear_llave_rastreo(),
  privado.reportar_posicion(uuid, double precision, double precision, int, int) from public;
revoke all on function public.crear_llave_rastreo(),
  public.reportar_posicion(uuid, double precision, double precision, int, int) from public, anon, authenticated;
grant execute on function privado.crear_llave_rastreo(), public.crear_llave_rastreo() to authenticated;
-- El servicio de Android llama sin sesión (rol anon); lo único que puede ejecutar es este envío.
grant usage on schema privado to anon;
grant execute on function privado.reportar_posicion(uuid, double precision, double precision, int, int),
  public.reportar_posicion(uuid, double precision, double precision, int, int) to anon, authenticated;
