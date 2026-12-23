-- Turno sin horario: el mensajero marca ingreso y salida cuando quiera y el administrador ve las horas reales.
-- Se quita el límite de 8 a 10 horas. Solo relaja reglas: no modifica ni borra ningún dato.
-- Seguridad: si nadie marca la salida, el turno se cierra solo a las 16 horas (14 h + 2 h de margen).

alter table public.perfiles drop constraint turno_de_8_a_10_horas;
alter table public.turnos drop constraint turnos_minutos_check;
alter table public.turnos add constraint turnos_minutos_check check (minutos between 1 and 1440);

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
    insert into public.turnos (usuario_id, empresa_id, minutos, inicio_por)
    values (objetivo, p.empresa_id, 840, quien)
    returning * into t;
  elsif accion = 'salida' then
    if t.id is null then
      raise exception 'No hay un turno abierto.';
    end if;
    update public.turnos set fin = now(), fin_por = quien where id = t.id returning * into t;
    delete from public.posiciones where usuario_id = objetivo;
  else
    raise exception 'Acción no válida.';
  end if;
  return t;
end $$;
