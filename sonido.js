'use strict';
// Sonidos de la entrega: una campana al completar cada una y una melodía de unos 5 segundos al terminar todas.
// Se generan con Web Audio (sin archivos de audio), así funcionan sin conexión.

const Sonido = (() => {
  const NOTAS = { do5: 523.25, mi5: 659.25, sol5: 783.99, la5: 880, si5: 987.77, do6: 1046.5, mi6: 1318.5 };
  // Parciales de una campana: no son múltiplos exactos, de ahí el timbre metálico.
  const PARCIALES = [[1, 1], [2.76, 0.45], [5.4, 0.25], [8.93, 0.12]];
  let ctx = null;

  // Un golpe de campana en el instante "cuando" (segundos del reloj de audio).
  function campana(c, destino, frecuencia, cuando, duracion = 1.4, volumen = 0.35) {
    for (const [razon, peso] of PARCIALES) {
      const osc = c.createOscillator();
      const ganancia = c.createGain();
      osc.type = 'sine';
      osc.frequency.value = frecuencia * razon;
      ganancia.gain.setValueAtTime(0.0001, cuando);
      ganancia.gain.exponentialRampToValueAtTime(volumen * peso, cuando + 0.01);
      ganancia.gain.exponentialRampToValueAtTime(0.0001, cuando + duracion / razon ** 0.35);
      osc.connect(ganancia).connect(destino);
      osc.start(cuando);
      osc.stop(cuando + duracion + 0.1);
    }
  }

  // Cada entrega: dos campanadas cortas, "ding-ding".
  function programarEntrega(c, destino, t0 = c.currentTime + 0.02) {
    campana(c, destino, NOTAS.mi6, t0, 1.1);
    campana(c, destino, NOTAS.la5, t0 + 0.16, 1.5);
    return 1.8;
  }

  // Pendiente: dos notas graves que bajan, distintas a la campana de entrega.
  function programarPendiente(c, destino, t0 = c.currentTime + 0.02) {
    campana(c, destino, NOTAS.sol5 / 2, t0, 0.9, 0.3);
    campana(c, destino, NOTAS.mi5 / 2, t0 + 0.22, 1.1, 0.3);
    return 1.4;
  }

  // Todas las entregas: arpegio ascendente, un giro y un acorde final que se apaga hacia los 5 segundos.
  function programarFinal(c, destino, t0 = c.currentTime + 0.02) {
    const melodia = [
      [NOTAS.do5, 0], [NOTAS.mi5, 0.32], [NOTAS.sol5, 0.64], [NOTAS.do6, 0.96],
      [NOTAS.sol5, 1.5], [NOTAS.la5, 1.82], [NOTAS.si5, 2.14], [NOTAS.do6, 2.46],
    ];
    for (const [f, t] of melodia) campana(c, destino, f, t0 + t, 1.3, 0.28);
    for (const f of [NOTAS.do5, NOTAS.mi5, NOTAS.sol5, NOTAS.do6, NOTAS.mi6]) campana(c, destino, f, t0 + 3.1, 2.0, 0.12);
    return 5.1;
  }

  function contexto() {
    if (!ctx) {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) return null;
      ctx = new Audio();
    }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  }

  function sonar(programar, vibracion) {
    try {
      const c = contexto();
      if (c) programar(c, c.destination);
      navigator.vibrate?.(vibracion);
    } catch { /* sin audio: la entrega se marca igual */ }
  }

  // El navegador solo deja sonar después de un toque: se prepara en el primero.
  document.addEventListener('pointerdown', () => contexto(), { once: true, capture: true });

  return {
    entrega: () => sonar(programarEntrega, [60, 40, 60]),
    pendiente: () => sonar(programarPendiente, [200]),
    final: () => sonar(programarFinal, [120, 80, 120, 80, 300]),
    programarEntrega,
    programarPendiente,
    programarFinal,
  };
})();
