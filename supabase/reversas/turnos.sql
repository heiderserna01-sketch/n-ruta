-- Deshace la migración de turnos. BORRA el registro de turnos y los horarios asignados: haz copia antes.
drop trigger if exists cerrar_turno_al_desactivar on public.perfiles;

alter policy crear_mi_posicion on public.posiciones
  with check (usuario_id = (select auth.uid()) and (select privado.mi_rol()) = 'mensajero'
    and empresa_id = (select privado.mi_empresa()));
alter policy mover_mi_posicion on public.posiciones
  with check (usuario_id = (select auth.uid()) and (select privado.mi_rol()) = 'mensajero'
    and empresa_id = (select privado.mi_empresa()));
alter policy borrar_mi_posicion on public.posiciones
  using (usuario_id = (select auth.uid()));

drop function public.marcar_turno(text, uuid);
drop function public.asignar_turno(uuid, time, time);
drop function privado.marcar_turno(text, uuid);
drop function privado.asignar_turno(uuid, time, time);
drop function privado.cerrar_al_desactivar();
drop function privado.cerrar_vencidos(uuid);
drop table public.turnos;
drop function privado.en_turno(uuid);
alter table public.perfiles drop constraint turno_de_8_a_10_horas, drop column turno_entrada, drop column turno_salida;
drop function privado.minutos_turno(time, time);
