// Every instrument, built from oscillators and noise. Works the same on a live
// AudioContext and on an OfflineAudioContext, which is how saving to WAV works.

const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);

function noise(ctx, seconds) {
  const buf = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * seconds), ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return buf;
}

/** A stone church: noise that decays and loses its top end as it goes. */
function church(ctx, seconds = 3.6) {
  const buf = ctx.createBuffer(2, Math.ceil(ctx.sampleRate * seconds), ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let low = 0;
    for (let i = 0; i < d.length; i++) {
      const t = i / d.length;
      low += (Math.random() * 2 - 1 - low) * (0.55 * (1 - t) ** 2 + 0.05);
      d[i] = low * (1 - t) ** 2.8;
    }
  }
  return buf;
}

export function createSynth(ctx, destination = ctx.destination) {
  const out = ctx.createGain();
  const limiter = ctx.createDynamicsCompressor();
  Object.entries({ threshold: -14, knee: 12, ratio: 5, attack: 0.004, release: 0.22 }).forEach(([k, v]) => { limiter[k].value = v; });
  out.gain.value = 0.62;
  out.connect(limiter).connect(destination);

  const reverb = ctx.createConvolver();
  reverb.buffer = church(ctx);
  const wet = ctx.createGain();
  wet.gain.value = 0.85;
  reverb.connect(wet).connect(out);

  const hiss = noise(ctx, 2);
  const strings = new Map();

  const wave = (partials) => {
    const imag = new Float32Array(partials.length + 1);
    partials.forEach((p, i) => { imag[i + 1] = p; });
    return ctx.createPeriodicWave(new Float32Array(imag.length), imag);
  };
  const ORGAN = wave([1, 0.62, 0.34, 0.3, 0.06, 0.16, 0.02, 0.12]);
  const PEDAL = wave([1, 0.4, 0.5, 0.18, 0.2, 0.08, 0.1]);

  // The choir shares one throat: three formants of an open "ah".
  const throat = ctx.createGain();
  for (const [f, q, g] of [[640, 7, 1], [1090, 9, 0.55], [2500, 11, 0.24]]) {
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = f;
    band.Q.value = q;
    const gain = ctx.createGain();
    gain.gain.value = g * 2.6;
    throat.connect(band).connect(gain);
    gain.connect(out);
    gain.connect(reverb);
  }

  // Notes that sit in the same place share one mixer strip.
  const strips = new Map();
  function channel(pan, dry, send) {
    const at = Math.round(Math.max(-1, Math.min(1, pan || 0)) * 5) / 5;
    const key = `${at}/${dry}/${send}`;
    if (!strips.has(key)) {
      const panner = ctx.createStereoPanner();
      const a = ctx.createGain();
      const b = ctx.createGain();
      panner.pan.value = at;
      a.gain.value = dry;
      b.gain.value = send;
      panner.connect(a).connect(out);
      panner.connect(b).connect(reverb);
      strips.set(key, panner);
    }
    return strips.get(key);
  }

  function osc(type, freq, start, stop, target, detune = 0) {
    const o = ctx.createOscillator();
    if (typeof type === 'string') o.type = type;
    else o.setPeriodicWave(type);
    o.frequency.setValueAtTime(freq, start);
    o.detune.value = detune;
    o.connect(target);
    o.start(start);
    o.stop(stop);
    return o;
  }

  function envelope(target, at, peak, attack, hold, release) {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.linearRampToValueAtTime(peak, at + attack);
    g.gain.setValueAtTime(peak, at + Math.max(attack, hold));
    g.gain.exponentialRampToValueAtTime(0.0001, at + Math.max(attack, hold) + release);
    g.connect(target);
    return g;
  }

  /** Karplus-Strong: a burst of noise chasing its own tail. */
  function pluckedString(midi) {
    if (!strings.has(midi)) {
      const f = hz(midi);
      const n = Math.max(2, Math.round(ctx.sampleRate / f));
      const buf = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * 1.7), ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * 0.9;
      const keep = 0.9975 - Math.max(0, midi - 60) * 0.00012;
      for (let i = n + 1; i < d.length; i++) d[i] = keep * 0.5 * (d[i - n] + d[i - n - 1]);
      strings.set(midi, { buf, rate: (f * (n + 0.5)) / ctx.sampleRate });
    }
    return strings.get(midi);
  }

  function burst(target, at, seconds, type, freq, q, peak) {
    const src = ctx.createBufferSource();
    src.buffer = hiss;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = freq;
    filter.Q.value = q;
    const g = envelope(target, at, peak, 0.002, 0.004, seconds);
    src.connect(filter).connect(g);
    src.start(at, Math.random() * 1.5);
    src.stop(at + seconds + 0.1);
    return filter;
  }

  function partials(target, at, f, list, seconds, peak) {
    for (const [ratio, level, life] of list) {
      const g = envelope(target, at, peak * level, 0.003, 0.004, seconds * life);
      osc('sine', f * ratio, at, at + seconds * life + 0.1, g);
    }
  }

  const voices = {
    organ(n, at, len) {
      const g = envelope(channel(n.pan, 0.5, 0.42), at, n.gain * 0.145, 0.05, len * 0.94, 0.22);
      osc(ORGAN, hz(n.midi), at, at + len + 0.4, g, -3);
      osc(ORGAN, hz(n.midi), at, at + len + 0.4, g, 4);
    },
    bass(n, at, len) {
      const g = envelope(channel(n.pan, 0.8, 0.2), at, n.gain * 0.3, 0.012, len * 0.5, 0.35);
      osc(PEDAL, hz(n.midi), at, at + len + 0.6, g);
    },
    cadence(n, at, len) {
      const g = envelope(channel(n.pan, 0.7, 0.45), at, n.gain * 0.24, 0.02, len, 0.9);
      for (const up of [0, 7, 12]) osc(PEDAL, hz(n.midi + up), at, at + len + 1.1, g);
    },
    pluck(n, at) {
      const { buf, rate } = pluckedString(n.midi);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = rate;
      const tone = ctx.createBiquadFilter();
      tone.type = 'lowpass';
      tone.frequency.setValueAtTime(5200, at);
      tone.frequency.exponentialRampToValueAtTime(1300, at + 0.7);
      const g = envelope(channel(n.pan, 0.85, 0.34), at, n.gain * 1.2, 0.002, 0.7, 0.7);
      src.connect(tone).connect(g);
      src.start(at);
      src.stop(at + 1.5);
    },
    bell(n, at) {
      partials(channel(n.pan, 0.5, 0.6), at, hz(n.midi), [[1, 1, 1], [2.76, 0.42, 0.5], [5.4, 0.2, 0.25], [8.93, 0.08, 0.12]], 1.5, n.gain * 0.58);
    },
    toll(n, at) {
      partials(channel(n.pan, 0.6, 0.7), at, hz(n.midi + 12), [[0.5, 0.8, 1], [1, 0.75, 0.8], [1.19, 0.6, 0.7], [1.56, 0.32, 0.5], [2, 0.42, 0.45], [2.51, 0.2, 0.3], [3.01, 0.16, 0.2], [4.17, 0.1, 0.12]], 4.6, n.gain * 0.24);
    },
    choir(n, at, len) {
      const g = envelope(throat, at, n.gain * 0.15, 0.16, len, 0.5);
      const trill = ctx.createOscillator();
      const depth = ctx.createGain();
      trill.frequency.value = 5.1;
      depth.gain.setValueAtTime(0, at);
      depth.gain.linearRampToValueAtTime(11, at + Math.min(len, 0.8));
      trill.connect(depth);
      for (const cents of [-9, 2, 8]) depth.connect(osc('sawtooth', hz(n.midi), at, at + len + 0.7, g, cents).detune);
      trill.start(at);
      trill.stop(at + len + 0.7);
    },
    whisper(n, at, len) {
      const target = channel(n.pan, 0.5, 0.6);
      for (let i = 0; i < 3; i++) {
        const f = burst(target, at + (i * len) / 3.4, len * 0.42, 'bandpass', 1500 + i * 700, 5, n.gain * 1.3);
        f.frequency.linearRampToValueAtTime(3200 - i * 600, at + len);
      }
    },
    tick(n, at) {
      burst(channel(n.pan, 0.9, 0.12), at, 0.035, 'bandpass', 2600 + (n.midi % 5) * 420, 7, n.gain * 2.8);
    },
    drum(n, at) {
      const target = channel(n.pan, 0.95, 0.25);
      const g = envelope(target, at, n.gain * 0.72, 0.004, 0.03, 0.34);
      const o = osc('sine', 112, at, at + 0.45, g);
      o.frequency.exponentialRampToValueAtTime(42, at + 0.13);
      burst(target, at, 0.04, 'lowpass', 700, 1, n.gain * 0.5);
    },
    /** A mistake: two pipes a semitone apart, sagging as they lose air. */
    sour(n, at, len) {
      const soft = ctx.createBiquadFilter();
      soft.type = 'lowpass';
      soft.frequency.value = 1900;
      soft.connect(channel(n.pan, 0.6, 0.35));
      const g = envelope(soft, at, n.gain * 0.17, 0.03, len * 0.75, 0.35);
      for (const semis of [0, 1, 6.4]) {
        const o = osc('sawtooth', hz(n.midi + semis), at, at + len + 0.5, g);
        o.detune.setValueAtTime(0, at + len * 0.25);
        o.detune.linearRampToValueAtTime(-190 - semis * 25, at + len);
      }
    },
    drone(n, at, len) {
      const soft = ctx.createBiquadFilter();
      soft.type = 'lowpass';
      soft.frequency.value = 520;
      soft.connect(channel(0, 0.8, 0.3));
      const g = envelope(soft, at, n.gain * 0.2, Math.min(2.5, len / 2), len * 0.96, 1);
      for (const cents of [-14, 0, 17]) osc('sawtooth', hz(n.midi), at, at + len + 1.2, g, cents);
    },
  };

  return {
    out,
    play(note, at, stepSeconds) { voices[note.voice](note, at, note.len * stepSeconds); },
    /** Fades to nothing and disconnects, so stopping never clicks. */
    silence() {
      const now = ctx.currentTime;
      out.gain.cancelScheduledValues(now);
      out.gain.setValueAtTime(out.gain.value, now);
      out.gain.linearRampToValueAtTime(0, now + 0.12);
      setTimeout(() => { out.disconnect(); limiter.disconnect(); }, 220);
    },
  };
}

/** Seconds per sixteenth-note. */
export const stepSeconds = (tempo) => 60 / tempo / 4 * 1.5;

export async function renderWav(score, tempo, rate = 44100) {
  const step = stepSeconds(tempo);
  const seconds = score.length * step + 3;
  const ctx = new OfflineAudioContext(2, Math.ceil(seconds * rate), rate);
  await perform(ctx, score.notes, step, seconds);
  return encodeWav(await ctx.startRendering());
}

/** Queues notes a few seconds at a time. Queueing thousands up front makes rendering crawl. */
function perform(ctx, notes, step, seconds, chunk = 2) {
  const synth = createSynth(ctx);
  let i = 0;
  const until = (t) => { for (; i < notes.length && notes[i].step * step < t; i++) synth.play(notes[i], 0.05 + notes[i].step * step, step); };
  if (!ctx.suspend) return until(Infinity); // Firefox: slower, same result
  until(chunk * 1.5);
  for (let t = chunk; t < seconds; t += chunk) ctx.suspend(t).then(() => { until(t + chunk * 1.5); ctx.resume(); });
}

export function encodeWav(buffer) {
  const [L, R] = [buffer.getChannelData(0), buffer.getChannelData(buffer.numberOfChannels > 1 ? 1 : 0)];
  const view = new DataView(new ArrayBuffer(44 + L.length * 4));
  const text = (at, s) => { for (let i = 0; i < s.length; i++) view.setUint8(at + i, s.charCodeAt(i)); };
  text(0, 'RIFF');
  view.setUint32(4, 36 + L.length * 4, true);
  text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 2, true);
  view.setUint32(24, buffer.sampleRate, true);
  view.setUint32(28, buffer.sampleRate * 4, true);
  view.setUint16(32, 4, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, L.length * 4, true);
  for (let i = 0; i < L.length; i++) {
    view.setInt16(44 + i * 4, Math.max(-1, Math.min(1, L[i])) * 32767, true);
    view.setInt16(46 + i * 4, Math.max(-1, Math.min(1, R[i])) * 32767, true);
  }
  return new Blob([view], { type: 'audio/wav' });
}
