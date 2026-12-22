-- Turnos laborales: el administrador asigna el horario; el mensajero marca ingreso y, al cumplirlo, salida.
-- La ubicación solo se acepta durante un turno. Solo agrega: no modifica filas existentes.

create function privado.minutos_turno(entrada time, salida time) returns int language sql immutable set search_path = '' as
$$ select ((extract(epoch from (salida - entrada))::int / 60) + 1440) % 1440 $$; -- admite turnos nocturnos

alter table public.perfiles
  add column turno_entrada time,
  add column turno_salida time,
  add constraint turno_de_8_a_10_horas check (
    (turno_entrada is null and turno_salida is null)
    or (turno_entrada is not null and turno_salida is not null
      and ((extract(epoch from (turno_salida - turno_entrada))::int / 60) + 1440) % 1440 between 480 and 600));

create table public.turnos (
  id bigint generated always as identity primary key,
  usuario_id uuid not null references public.perfiles (id) on delete cascade,
  empresa_id bigint not null references public.empresas (id),
  inicio timestamptz not null default now(),
  minutos int not null check (minutos between 480 and 600), -- duración asignada al iniciar
  fin timestamptz,
  inicio_por text not null check (inicio_por in ('mensajero', 'admin')),
  fin_por text check (fin_por in ('mensajero', 'admin', 'automatico')),
  check ((fin is null) = (fin_por is null)),
  check (fin is null or fin >= inicio)
);
create unique index un_turno_abierto on public.turnos (usuario_id) where fin is null;
create index on public.turnos (empresa_id, inicio desc);
create index on public.turnos (usuario_id, inicio desc);

alter table public.turnos enable row level security;
revoke all on public.turnos from anon, authenticated;
grant select on public.turnos to authenticated; -- se escribe solo con las funciones
grant all on public.turnos to service_role;

create policy ver_turnos on public.turnos for select to authenticated
  using ((usuario_id = (select auth.uid()) and (select privado.mi_rol()) = 'mensajero')
    or ((select privado.mi_rol()) = 'admin' and empresa_id = (select privado.mi_empresa())));

-- Límite de seguridad: si nadie marca la salida, el turno vence 2 horas después de cumplido.
create function privado.en_turno(u uuid) returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.turnos
  where usuario_id = u and fin is null and now() < inicio + make_interval(mins => minutos + 120)) $$;

create function privado.cerrar_vencidos(u uuid) returns void language sql security definer set search_path = '' as $$
  update public.turnos set fin = inicio + make_interval(mins => minutos + 120), fin_por = 'automatico'
  where usuario_id = u and fin is null and now() >= inicio + make_interval(mins => minutos + 120);
  delete from public.posiciones where usuario_id = u and not privado.en_turno(u);
$$;

create function privado.marcar_turno(accion text, mensajero uuid) returns public.turnos
language plpgsql security definer set search_path = '' as $$
declare
  mi text := privado.mi_rol();
  quien text;
  objetivo uuid;
  p public.perfiles;
  t public.turnos;
begin
  if mi = 'mensajero' and coalesce(mensajero, auth.uid()) = auth.uid() then
    objetivo := auth.uid();
    quien := 'mensajero';
  elsif mi = 'admin' then
    objetivo := mensajero;
    quien := 'admin';
  else
    raise exception 'No tienes permiso.';
  end if;
  -- "for update" evita que dos ingresos simultáneos se crucen.
  select * into p from public.perfiles
    where id = objetivo and rol = 'mensajero' and activo and empresa_id = privado.mi_empresa() for update;
  if not found then
    raise exception 'Mensajero no encontrado o desactivado.';
  end if;
  perform privado.cerrar_vencidos(objetivo);
  select * into t from public.turnos where usuario_id = objetivo and fin is null;

  if accion = 'ingreso' then
    if t.id is not null then
      raise exception 'Ya hay un turno abierto.';
    end if;
    if quien = 'mensajero' then
      if p.turno_entrada is null then
        raise exception 'Tu empresa aún no te ha asignado turno laboral.';
      end if;
      if exists (select 1 from public.turnos where usuario_id = objetivo
          and (inicio at time zone 'America/Bogota')::date = (now() at time zone 'America/Bogota')::date) then
        raise exception 'Ya marcaste tu turno de hoy. Si debes volver, lo marca tu empresa.';
      end if;
    end if;
    insert into public.turnos (usuario_id, empresa_id, minutos, inicio_por)
    values (objetivo, p.empresa_id, coalesce(privado.minutos_turno(p.turno_entrada, p.turno_salida), 480), quien)
    returning * into t;
  elsif accion = 'salida' then
    if t.id is null then
      raise exception 'No hay un turno abierto.';
    end if;
    if quien = 'mensajero' and now() < t.inicio + make_interval(mins => t.minutos) then
      raise exception 'Aún no has cumplido el turno completo.';
    end if;
    update public.turnos set fin = now(), fin_por = quien where id = t.id returning * into t;
    delete from public.posiciones where usuario_id = objetivo;
  else
    raise exception 'Acción no válida.';
  end if;
  return t;
end $$;

create function privado.asignar_turno(mensajero uuid, entrada time, salida time) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if privado.mi_rol() is distinct from 'admin' then
    raise exception 'No tienes permiso.';
  end if;
  if entrada is not null and salida is not null and privado.minutos_turno(entrada, salida) not between 480 and 600 then
    raise exception 'El turno debe durar entre 8 y 10 horas.';
  end if;
  update public.perfiles set turno_entrada = entrada, turno_salida = salida
  where id = mensajero and rol = 'mensajero' and empresa_id = privado.mi_empresa();
  if not found then
    raise exception 'Mensajero no encontrado.';
  end if;
end $$;

create function public.marcar_turno(accion text, mensajero uuid default null) returns public.turnos
language sql security invoker set search_path = '' as $$ select * from privado.marcar_turno(accion, mensajero) $$;

create function public.asignar_turno(mensajero uuid, entrada time, salida time) returns void
language sql security invoker set search_path = '' as $$ select privado.asignar_turno(mensajero, entrada, salida) $$;

revoke all on function privado.minutos_turno(time, time), privado.en_turno(uuid), privado.cerrar_vencidos(uuid),
  privado.marcar_turno(text, uuid), privado.asignar_turno(uuid, time, time) from public;
revoke all on function public.marcar_turno(text, uuid), public.asignar_turno(uuid, time, time) from public, anon;
grant execute on function privado.en_turno(uuid), privado.marcar_turno(text, uuid), privado.asignar_turno(uuid, time, time),
  public.marcar_turno(text, uuid), public.asignar_turno(uuid, time, time) to authenticated;

-- La ubicación solo se escribe durante el turno, y no se puede borrar mientras dure.
alter policy crear_mi_posicion on public.posiciones
  with check (usuario_id = (select auth.uid()) and (select privado.mi_rol()) = 'mensajero'
    and empresa_id = (select privado.mi_empresa()) and privado.en_turno((select auth.uid())));
alter policy mover_mi_posicion on public.posiciones
  with check (usuario_id = (select auth.uid()) and (select privado.mi_rol()) = 'mensajero'
    and empresa_id = (select privado.mi_empresa()) and privado.en_turno((select auth.uid())));
alter policy borrar_mi_posicion on public.posiciones
  using (usuario_id = (select auth.uid()) and not privado.en_turno((select auth.uid())));

-- Desactivar a un mensajero cierra su turno.
create function privado.cerrar_al_desactivar() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.turnos set fin = now(), fin_por = 'admin' where usuario_id = new.id and fin is null;
  return new;
end $$;
revoke all on function privado.cerrar_al_desactivar() from public;
create trigger cerrar_turno_al_desactivar after update of activo on public.perfiles
  for each row when (old.activo and not new.activo) execute function privado.cerrar_al_desactivar();

alter publication supabase_realtime add table public.turnos;
