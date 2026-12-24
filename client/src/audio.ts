/**
 * Sound effects, synthesised with WebAudio so the game ships no audio files.
 */

const MUTE_KEY = 'opencivilizations_muted';

type SoundName =
  | 'click' | 'place' | 'collect' | 'error' | 'done' | 'upgrade'
  | 'deploy' | 'hit' | 'shot' | 'boom' | 'collapse' | 'victory' | 'defeat' | 'star';

class Sounds {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private lastPlayed = new Map<SoundName, number>();
  muted = localStorage.getItem(MUTE_KEY) === '1';

  /** Browsers only allow audio after a user gesture; call this from one. */
  unlock(): void {
    if (this.context) {
      if (this.context.state === 'suspended') void this.context.resume();
      return;
    }
    try {
      this.context = new AudioContext();
      this.master = this.context.createGain();
      this.master.gain.value = this.muted ? 0 : 0.5;
      this.master.connect(this.context.destination);
    } catch {
      this.context = null;
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
    if (this.master) this.master.gain.value = muted ? 0 : 0.5;
  }

  private tone(
    frequency: number,
    duration: number,
    options: { type?: OscillatorType; volume?: number; delay?: number; slideTo?: number } = {}
  ): void {
    if (!this.context || !this.master) return;
    const { type = 'sine', volume = 0.3, delay = 0, slideTo } = options;
    const start = this.context.currentTime + delay;
    const oscillator = this.context.createOscillator();
    const gain = this.context.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, start);
    if (slideTo) oscillator.frequency.exponentialRampToValueAtTime(slideTo, start + duration);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(volume, start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    oscillator.connect(gain).connect(this.master);
    oscillator.start(start);
    oscillator.stop(start + duration + 0.02);
  }

  private noise(duration: number, options: { volume?: number; delay?: number; lowpass?: number } = {}): void {
    if (!this.context || !this.master) return;
    const { volume = 0.3, delay = 0, lowpass = 1200 } = options;
    const start = this.context.currentTime + delay;
    const length = Math.max(1, Math.floor(this.context.sampleRate * duration));
    const buffer = this.context.createBuffer(1, length, this.context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length);
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    const filter = this.context.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = lowpass;
    const gain = this.context.createGain();
    gain.gain.setValueAtTime(volume, start);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    source.connect(filter).connect(gain).connect(this.master);
    source.start(start);
  }

  /** Play a sound. `minGap` (ms) stops rapid repeats from piling up. */
  play(name: SoundName, minGap = 40): void {
    if (this.muted || !this.context) return;
    const now = performance.now();
    if (now - (this.lastPlayed.get(name) ?? 0) < minGap) return;
    this.lastPlayed.set(name, now);

    switch (name) {
      case 'click':
        this.tone(520, 0.06, { type: 'triangle', volume: 0.18 });
        break;
      case 'place':
        this.tone(160, 0.14, { type: 'triangle', volume: 0.4, slideTo: 90 });
        this.noise(0.1, { volume: 0.18, lowpass: 900 });
        break;
      case 'collect':
        this.tone(880, 0.08, { type: 'triangle', volume: 0.22 });
        this.tone(1320, 0.14, { type: 'triangle', volume: 0.22, delay: 0.06 });
        break;
      case 'error':
        this.tone(190, 0.16, { type: 'square', volume: 0.12, slideTo: 140 });
        break;
      case 'done':
        this.tone(523, 0.12, { type: 'triangle', volume: 0.25 });
        this.tone(659, 0.12, { type: 'triangle', volume: 0.25, delay: 0.1 });
        this.tone(784, 0.22, { type: 'triangle', volume: 0.25, delay: 0.2 });
        break;
      case 'upgrade':
        this.tone(392, 0.1, { type: 'triangle', volume: 0.22 });
        this.tone(587, 0.2, { type: 'triangle', volume: 0.22, delay: 0.09 });
        break;
      case 'deploy':
        this.tone(300, 0.09, { type: 'triangle', volume: 0.2, slideTo: 420 });
        break;
      case 'hit':
        this.noise(0.05, { volume: 0.14, lowpass: 1800 });
        break;
      case 'shot':
        this.tone(700, 0.07, { type: 'sawtooth', volume: 0.07, slideTo: 300 });
        break;
      case 'boom':
        this.noise(0.3, { volume: 0.35, lowpass: 500 });
        this.tone(90, 0.28, { type: 'sine', volume: 0.4, slideTo: 40 });
        break;
      case 'collapse':
        this.noise(0.5, { volume: 0.4, lowpass: 700 });
        this.tone(70, 0.4, { type: 'sine', volume: 0.35, slideTo: 35 });
        break;
      case 'star':
        this.tone(988, 0.1, { type: 'triangle', volume: 0.25 });
        this.tone(1319, 0.25, { type: 'triangle', volume: 0.25, delay: 0.08 });
        break;
      case 'victory':
        [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.28, { type: 'triangle', volume: 0.26, delay: i * 0.13 }));
        break;
      case 'defeat':
        [392, 330, 262].forEach((f, i) => this.tone(f, 0.35, { type: 'triangle', volume: 0.24, delay: i * 0.18 }));
        break;
    }
  }
}

export const sounds = new Sounds();
