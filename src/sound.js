// Hoofbeats, breath and sleigh bells, synthesised. Nothing plays until the listener turns sound on.
export function makeSound() {
  let ac = null, out, noise, bells, on = false;
  const start = () => {
    ac = new (window.AudioContext || window.webkitAudioContext)(); out = ac.createGain(); out.gain.value = 0; const c = ac.createDynamicsCompressor(); out.connect(c).connect(ac.destination);
    noise = ac.createBuffer(1, ac.sampleRate, ac.sampleRate); const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const R = ac.sampleRate, n = Math.floor(R * 0.4); bells = ac.createBuffer(1, n, R); const b = bells.getChannelData(0); // a handful of small bells, each struck a moment apart
    for (let k = 0; k < 9; k++) { const at = Math.floor(R * 0.09 * Math.random()), f = 2300 + 2100 * Math.random(), a = 0.08 + 0.09 * Math.random(); for (const [m, g, s] of [[1, 1, 13], [1.52, 0.6, 19], [2.37, 0.35, 28]]) for (let i = at; i < n; i++) { const t = (i - at) / R; b[i] += a * g * Math.exp(-t * s) * Math.sin(2 * Math.PI * f * m * t); } }
    for (let i = 0; i < 600; i++) b[n - 1 - i] *= i / 600;
  };
  const burst = (t, freq, q, gain, dur, type = 'bandpass', pan = 0) => {
    const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(), p = ac.createStereoPanner(); s.buffer = noise; f.type = type; f.frequency.value = freq; f.Q.value = q; p.pan.value = pan;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); s.connect(f).connect(g).connect(p).connect(out); s.start(t, Math.random() * 0.7, dur + 0.05);
  };
  return {
    get on() { return on; },
    toggle(v = !on) { on = v; if (on && !ac) start(); if (ac) { ac.resume(); out.gain.setTargetAtTime(on ? 0.9 : 0, ac.currentTime, 0.05); } return on; },
    hoof(e, hard, pan, near = 1) {
      if (!on || !ac) return; const t = ac.currentTime + 0.002, k = near * (0.25 + 0.75 * Math.min(1, e.speed / 12)), v = 0.9 + 0.2 * Math.random();
      const o = ac.createOscillator(), g = ac.createGain(), p = ac.createStereoPanner(); p.pan.value = pan; o.frequency.setValueAtTime((hard ? 170 : 95) * v, t); o.frequency.exponentialRampToValueAtTime(hard ? 85 : 42, t + 0.09);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.62 * k, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t + (hard ? 0.1 : 0.17)); o.connect(g).connect(p).connect(out); o.start(t); o.stop(t + 0.25);
      if (hard) { burst(t, 1250 * v, 5, 0.75 * k, 0.045, 'bandpass', pan); burst(t, 2600 * v, 7, 0.26 * k, 0.03, 'bandpass', pan); } else { burst(t, 520 * v, 0.9, 0.42 * k, 0.09, 'bandpass', pan); burst(t + 0.012, 2600, 0.6, 0.05 * k, 0.12, 'bandpass', pan); }
    },
    jingle(speed, pan, near = 1) {
      if (!on || !ac) return; const s = ac.createBufferSource(), g = ac.createGain(), p = ac.createStereoPanner(); s.buffer = bells; s.playbackRate.value = 0.94 + 0.14 * Math.random(); g.gain.value = near * (0.1 + 0.2 * Math.min(1, speed / 9)); p.pan.value = pan; s.connect(g).connect(p).connect(out); s.start();
    },
    breath(effort) { if (on && ac && effort > 0.12) { const t = ac.currentTime; burst(t, 900, 0.8, 0.1 * effort, 0.26); burst(t + 0.01, 2400, 0.7, 0.045 * effort, 0.22); } },
  };
}
