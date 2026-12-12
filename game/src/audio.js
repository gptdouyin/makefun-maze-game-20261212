// Tiny WebAudio synth for Lantern Thread. Every sound is generated with
// oscillators and noise buffers at runtime; the game ships no audio files
// and makes no network requests. Sounds are short and quiet so the maze
// stays calm, and all of them can be muted with the M key.

export class Synth {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.master = null;
  }

  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return true;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.5;
    this.master.connect(this.ctx.destination);
    return true;
  }

  tone(freq, dur, type, volume, slideTo) {
    if (this.muted || !this.ensure()) return;
    const t0 = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(volume || 0.12, t0 + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain);
    gain.connect(this.master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  }

  noiseBurst(dur, volume, freq) {
    if (this.muted || !this.ensure()) return;
    const t0 = this.ctx.currentTime;
    const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const buffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = freq || 900;
    filter.Q.value = 0.8;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(volume || 0.08, t0);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    src.start(t0);
  }

  step() {
    this.noiseBurst(0.07, 0.05, 700);
  }

  bump() {
    this.tone(95, 0.09, 'triangle', 0.1);
  }

  key() {
    this.tone(1318, 0.12, 'sine', 0.12);
    setTimeout(() => this.tone(1760, 0.2, 'sine', 0.12), 70);
    setTimeout(() => this.tone(2349, 0.28, 'sine', 0.09), 150);
  }

  locked() {
    this.tone(180, 0.16, 'square', 0.06, 120);
  }

  door() {
    this.tone(392, 0.18, 'triangle', 0.12);
    setTimeout(() => this.tone(587, 0.22, 'triangle', 0.12), 110);
    setTimeout(() => this.tone(784, 0.34, 'triangle', 0.11), 230);
  }

  win() {
    const notes = [523, 659, 784, 1046, 1318];
    notes.forEach((n, i) => setTimeout(() => this.tone(n, 0.32, 'triangle', 0.12), i * 110));
  }

  click() {
    this.tone(880, 0.06, 'sine', 0.08);
  }
}
