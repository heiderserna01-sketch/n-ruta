-- Vuelve a las reglas de horario y de 8 a 10 horas. Los turnos abiertos de más de 10 horas pasan a 10.
update public.turnos set minutos = 600 where minutos > 600;
update public.turnos set minutos = 480 where minutos < 480;
alter table public.turnos drop constraint turnos_minutos_check;
alter table public.turnos add constraint turnos_minutos_check check (minutos between 480 and 600);
alter table public.perfiles add constraint turno_de_8_a_10_horas check (
  (turno_entrada is null and turno_salida is null)
  or (turno_entrada is not null and turno_salida is not null
    and ((extract(epoch from (turno_salida - turno_entrada))::int / 60) + 1440) % 1440 between 480 and 600));

create or replace function privado.marcar_turno(accion text, mensajero uuid) returns public.turnos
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
