-- Deshace la migración de rastreo. La app Android vuelve a enviar ubicación solo con la app en pantalla.
drop function public.reportar_posicion(uuid, double precision, double precision, int, int);
drop function public.crear_llave_rastreo();
drop function privado.reportar_posicion(uuid, double precision, double precision, int, int);
drop function privado.crear_llave_rastreo();
drop table privado.llaves_rastreo;
revoke usage on schema privado from anon;
