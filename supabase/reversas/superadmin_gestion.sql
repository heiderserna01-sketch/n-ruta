-- Deshace 20261224150000_superadmin_gestion.sql. Borra el registro de acciones; no toca ninguna cuenta.
drop function public.eliminar_empresa(bigint);
drop function public.en_vivo();
drop function public.estadisticas_plataforma();
drop function privado.en_vivo();
drop function privado.estadisticas_plataforma();
drop table public.auditoria_plataforma;
