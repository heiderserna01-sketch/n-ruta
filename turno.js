'use strict';
// Turno laboral del mensajero de empresa. Con turno abierto la ubicación va siempre encendida.
// Las reglas (horario y cuándo se puede marcar salida) las hace cumplir la base de datos.

const Turno = (() => {
  let datos = null; // { horario: { entrada, salida }, turno }

  const hora = (ms) => new Date(ms).toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit' });
  const reloj = (t) => { const [h, m] = t.split(':').map(Number); return hora(new Date(2000, 0, 1, h, m)); };
  const diaColombia = (ms) => new Date(ms).toLocaleDateString('en-CA', { timeZone: 'America/Bogota' });
  const abierto = () => NR.estadoTurno(datos?.turno, Date.now()).abierto;

  function pintar() {
    if (!datos) return;
    const { horario, turno } = datos;
    const e = NR.estadoTurno(turno, Date.now());
    const hechoHoy = !e.abierto && turno && diaColombia(Date.parse(turno.inicio)) === diaColombia(Date.now());

    $('turno-horario').textContent = horario.entrada
      ? `Tu horario: ${reloj(horario.entrada)} a ${reloj(horario.salida)}`
      : 'Tu empresa aún no te ha asignado turno laboral.';
    if (e.abierto) {
      $('turno-estado').textContent = `En turno desde las ${hora(e.inicio)} · ` +
        (e.cumplido ? 'turno cumplido, ya puedes marcar salida' : `la salida aparece a las ${hora(e.cumple)}`);
    } else {
      $('turno-estado').textContent = hechoHoy ? 'Turno de hoy terminado.' : 'Fuera de turno.';
    }
    $('turno-ingreso').hidden = $('turno-aviso').hidden = Boolean(e.abierto || hechoHoy || !horario.entrada);
    $('turno-salida').hidden = !(e.abierto && e.cumplido);
    $('turno-abierto-aviso').hidden = !e.abierto;
    if (e.abierto) Ubicacion.empezar();
    else Ubicacion.detener();
  }

  async function cargar() {
    try {
      datos = await pedir('GET', '/api/turno');
    } catch (error) {
      if (!datos) $('turno-estado').textContent = `No pude consultar tu turno: ${error.message}`;
    }
    pintar(); // sin señal también avanza la hora
  }

  async function marcar(accion, b) {
    b.disabled = true;
    try {
      // Sin permiso de ubicación no se puede empezar el turno.
      if (accion === 'ingreso') {
        await ubicacionActual().catch(() => { throw new Error('Para marcar ingreso debes permitir la ubicación.'); });
      }
      await pedir('POST', '/api/turno', { accion });
      await cargar();
    } catch (error) {
      await cargar();
      $('turno-estado').textContent = error.message;
    } finally {
      b.disabled = false;
    }
  }

  function iniciar(usuario) {
    $('turno').hidden = false;
    $('turno-ingreso').onclick = () => marcar('ingreso', $('turno-ingreso'));
    $('turno-salida').onclick = () => {
      if (confirm('¿Marcar salida y terminar tu turno?')) marcar('salida', $('turno-salida'));
    };
    // El administrador puede abrir o cerrar el turno en cualquier momento: llega al instante.
    sb.channel('mi-turno')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'turnos', filter: `usuario_id=eq.${usuario.id}` }, cargar)
      .subscribe();
    setInterval(cargar, 30000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) cargar(); });
    addEventListener('online', cargar);
    cargar();
  }

  return { iniciar, abierto };
})();
