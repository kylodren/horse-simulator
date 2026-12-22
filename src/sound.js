// Hoofbeats and breath, synthesised. Nothing plays until the listener turns sound on.
export function makeSound() {
  let ac = null, out, noise, on = false;
  const start = () => {
    ac = new (window.AudioContext || window.webkitAudioContext)(); out = ac.createGain(); out.gain.value = 0; const c = ac.createDynamicsCompressor(); out.connect(c).connect(ac.destination);
    noise = ac.createBuffer(1, ac.sampleRate, ac.sampleRate); const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  };
  const burst = (t, freq, q, gain, dur, type = 'bandpass', pan = 0) => {
    const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(), p = ac.createStereoPanner(); s.buffer = noise; f.type = type; f.frequency.value = freq; f.Q.value = q; p.pan.value = pan;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); s.connect(f).connect(g).connect(p).connect(out); s.start(t, Math.random() * 0.7, dur + 0.05);
  };
  return {
    get on() { return on; },
    toggle(v = !on) { on = v; if (on && !ac) start(); if (ac) { ac.resume(); out.gain.setTargetAtTime(on ? 0.9 : 0, ac.currentTime, 0.05); } return on; },
    hoof(e, hard, pan) {
      if (!on || !ac) return; const t = ac.currentTime + 0.002, k = 0.25 + 0.75 * Math.min(1, e.speed / 12), v = 0.9 + 0.2 * Math.random();
      const o = ac.createOscillator(), g = ac.createGain(), p = ac.createStereoPanner(); p.pan.value = pan; o.frequency.setValueAtTime((hard ? 170 : 95) * v, t); o.frequency.exponentialRampToValueAtTime(hard ? 85 : 42, t + 0.09);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.62 * k, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t + (hard ? 0.1 : 0.17)); o.connect(g).connect(p).connect(out); o.start(t); o.stop(t + 0.25);
      if (hard) { burst(t, 1250 * v, 5, 0.75 * k, 0.045, 'bandpass', pan); burst(t, 2600 * v, 7, 0.26 * k, 0.03, 'bandpass', pan); } else { burst(t, 520 * v, 0.9, 0.42 * k, 0.09, 'bandpass', pan); burst(t + 0.012, 2600, 0.6, 0.05 * k, 0.12, 'bandpass', pan); }
    },
    breath(effort) { if (on && ac && effort > 0.12) { const t = ac.currentTime; burst(t, 900, 0.8, 0.1 * effort, 0.26); burst(t + 0.01, 2400, 0.7, 0.045 * effort, 0.22); } },
  };
}
