'use strict';
// Turno laboral del mensajero de empresa. Con turno abierto la ubicación va siempre encendida.
// Sin horario: el mensajero marca ingreso y salida cuando quiera y la empresa ve las horas.

const Turno = (() => {
  let datos = null; // { turno }

  const hora = (ms) => new Date(ms).toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Bogota' });
  const diaColombia = (ms) => new Date(ms).toLocaleDateString('en-CA', { timeZone: 'America/Bogota' });
  const abierto = () => NR.estadoTurno(datos?.turno, Date.now()).abierto;

  function pintar() {
    if (!datos) return;
    const { turno } = datos;
    const e = NR.estadoTurno(turno, Date.now());
    const hoy = turno && diaColombia(Date.parse(turno.inicio)) === diaColombia(Date.now());

    $('turno-horario').textContent = 'Marca tu ingreso al empezar y tu salida al terminar. Tu empresa ve la hora de cada uno.';
    if (e.abierto) {
      $('turno-estado').textContent = `Ingreso marcado a las ${hora(e.inicio)}`;
    } else if (hoy && turno.fin) {
      $('turno-estado').textContent = `Ingreso ${hora(Date.parse(turno.inicio))} · Salida ${hora(Date.parse(turno.fin))}`;
    } else {
      $('turno-estado').textContent = 'Fuera de turno.';
    }
    $('turno-ingreso').hidden = $('turno-aviso').hidden = e.abierto;
    $('turno-salida').hidden = !e.abierto;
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
