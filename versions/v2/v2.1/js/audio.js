// Procedural Contemplative Web Audio Soundscape (zero external audio files)

export class CosmicAudio {
  constructor() {
    this.ctx = null;
    this.enabled = false;
    this.masterGain = null;
    this.padFilter = null;
    this.windGain = null;
    this.windFilter = null;
    this.oscillators = [];
  }

  init() {
    if (this.ctx) return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = 0.0;
    this.masterGain.connect(this.ctx.destination);

    // Warm pentatonic cosmic drone pad (D2, A2, E3, F#3, A3)
    this.padFilter = this.ctx.createBiquadFilter();
    this.padFilter.type = "lowpass";
    this.padFilter.frequency.value = 520;
    this.padFilter.Q.value = 0.8;
    this.padFilter.connect(this.masterGain);

    const freqs = [73.42, 110.0, 164.81, 185.0, 220.0];
    freqs.forEach((f, idx) => {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = idx < 2 ? "sine" : "triangle";
      osc.frequency.value = f;
      osc.detune.value = (idx - 2) * 3.5;
      gain.gain.value = idx < 2 ? 0.055 : 0.022;
      osc.connect(gain);
      gain.connect(this.padFilter);
      osc.start();
      this.oscillators.push(osc);
    });

    // Soft filtered pink-ish noise for ocean swell & airy gliding wind
    const bufLen = this.ctx.sampleRate * 3;
    const noiseBuf = this.ctx.createBuffer(1, bufLen, this.ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < bufLen; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.950 * b2 + white * 0.048;
      data[i] = (b0 + b1 + b2) * 0.45;
    }

    const noiseSrc = this.ctx.createBufferSource();
    noiseSrc.buffer = noiseBuf;
    noiseSrc.loop = true;

    this.windFilter = this.ctx.createBiquadFilter();
    this.windFilter.type = "bandpass";
    this.windFilter.frequency.value = 340;
    this.windFilter.Q.value = 0.7;

    this.windGain = this.ctx.createGain();
    this.windGain.gain.value = 0.06;

    noiseSrc.connect(this.windFilter);
    this.windFilter.connect(this.windGain);
    this.windGain.connect(this.masterGain);
    noiseSrc.start();
  }

  setEnabled(on) {
    this.enabled = on;
    if (on) {
      this.init();
      if (this.ctx && this.ctx.state === "suspended") {
        this.ctx.resume();
      }
    }
    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(on ? 0.55 : 0.0, now, 0.25);
    }
  }

  update(altitude, speed, gliding) {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    const submerged = altitude <= 0;

    // Underwater muffle vs open cosmic sky shimmer
    const targetCutoff = submerged ? 260 : (540 + Math.min(altitude, 10) * 65 + (gliding ? 280 : 0));
    this.padFilter.frequency.setTargetAtTime(targetCutoff, now, 0.18);

    const windFreq = submerged ? 190 : (380 + speed * 28 + (gliding ? 240 : 0));
    const windAmt = submerged ? 0.05 : (0.045 + (gliding ? 0.065 : 0.025));
    this.windFilter.frequency.setTargetAtTime(windFreq, now, 0.15);
    this.windGain.gain.setTargetAtTime(windAmt, now, 0.18);
  }

  playSplashChime(isBreach) {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;

    // Delicate crystalline pentatonic chime on water breach / plunge
    const notes = isBreach ? [440.0, 554.37, 659.25, 880.0] : [293.66, 329.63, 440.0];
    const freq = notes[Math.floor(Math.random() * notes.length)];

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(freq * (isBreach ? 1.03 : 0.96), now + 1.4);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(isBreach ? 0.065 : 0.05, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.5);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 1.55);
  }
}
