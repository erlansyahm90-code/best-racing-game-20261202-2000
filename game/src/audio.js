// Suara sintetis WebAudio — tanpa file audio eksternal, tanpa request jaringan.
// Mesin (osilator mengikuti kecepatan), rem (noise), tabrakan (dentum), dan musik
// sederhana (arpeggio senja) yang dijadwalkan dari osilator.
export function createAudio() {
  let ctx = null;
  let engineOsc = null;
  let engineOsc2 = null;
  let engineGain = null;
  let muted = false;
  let musicTimer = null;
  let musicOn = false;

  function ensure() {
    if (ctx) return true;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      ctx = new AC();
      engineOsc = ctx.createOscillator();
      engineOsc.type = 'sawtooth';
      engineOsc2 = ctx.createOscillator();
      engineOsc2.type = 'square';
      engineGain = ctx.createGain();
      engineGain.gain.value = 0;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 900;
      engineOsc.connect(filter);
      engineOsc2.connect(filter);
      filter.connect(engineGain);
      engineGain.connect(ctx.destination);
      engineOsc.start();
      engineOsc2.start();
      return true;
    } catch {
      return false;
    }
  }

  function resume() {
    if (ensure() && ctx.state === 'suspended') ctx.resume().catch(() => {});
  }

  function setEngine(speedKmh, throttle, racing) {
    if (!ctx || muted || !racing) {
      if (engineGain) engineGain.gain.value = 0;
      return;
    }
    const rpm = 55 + speedKmh * 1.9;
    engineOsc.frequency.value = rpm;
    engineOsc2.frequency.value = rpm * 1.5 + 3;
    engineGain.gain.value = 0.02 + throttle * 0.05 + (speedKmh > 5 ? 0.015 : 0);
  }

  function noiseBurst(duration, freq, gainVal, type = 'bandpass') {
    if (!ctx || muted) return;
    try {
      const len = Math.floor(ctx.sampleRate * duration);
      const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < len; i += 1) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      const filter = ctx.createBiquadFilter();
      filter.type = type;
      filter.frequency.value = freq;
      const g = ctx.createGain();
      g.gain.value = gainVal;
      src.connect(filter); filter.connect(g); g.connect(ctx.destination);
      src.start();
    } catch { /* suara opsional */ }
  }

  function beep(freq, duration, gainVal = 0.12) {
    if (!ctx || muted) return;
    try {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = freq;
      const g = ctx.createGain();
      g.gain.value = gainVal;
      o.connect(g); g.connect(ctx.destination);
      o.start();
      o.stop(ctx.currentTime + duration);
    } catch { /* suara opsional */ }
  }

  // Arpeggio senja: Am – F – C – G, satu not per 0,28 dtk, volume rendah.
  const MELODY = [220, 261.6, 329.6, 392, 329.6, 261.6, 174.6, 220];
  let noteIndex = 0;
  function startMusic() {
    if (!ensure() || musicOn) return;
    musicOn = true;
    musicTimer = window.setInterval(() => {
      if (muted || !ctx) return;
      const f = MELODY[noteIndex % MELODY.length];
      noteIndex += 1;
      try {
        const o = ctx.createOscillator();
        o.type = 'triangle';
        o.frequency.value = f;
        const g = ctx.createGain();
        g.gain.value = 0.035;
        g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.26);
        o.connect(g); g.connect(ctx.destination);
        o.start();
        o.stop(ctx.currentTime + 0.28);
      } catch { /* abaikan */ }
    }, 280);
  }

  function stopMusic() {
    musicOn = false;
    if (musicTimer !== null) { window.clearInterval(musicTimer); musicTimer = null; }
  }

  function toggleMute() {
    muted = !muted;
    if (engineGain) engineGain.gain.value = 0;
    return muted;
  }

  return {
    resume, setEngine, startMusic, stopMusic, toggleMute,
    brakeScreech: () => noiseBurst(0.35, 1400, 0.08),
    collide: () => noiseBurst(0.18, 220, 0.2, 'lowpass'),
    countdownBeep: () => beep(440, 0.15),
    goBeep: () => beep(880, 0.4, 0.18),
    perfectBeep: () => { beep(660, 0.1); window.setTimeout(() => beep(990, 0.16), 90); },
    isMuted: () => muted,
  };
}
