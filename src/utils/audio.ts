// Lightweight Web Audio ambient synth player so Bio Song & Spotify activity widgets
// produce real, pleasant looping audio when toggled without relying on external MP3 URLs.

class AmbientPlayer {
  private ctx: AudioContext | null = null;
  private timer: number | null = null;
  private activeId: string | null = null;

  start(id: 'bio' | 'spotify') {
    this.stop();
    this.activeId = id;
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      if (!this.ctx) {
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }

      const cityPopChords = [
        [261.63, 329.63, 392.0, 493.88], // Cmaj7
        [293.66, 349.23, 440.0, 523.25], // Dm7
        [246.94, 293.66, 369.99, 440.0], // Bm7
        [220.0, 261.63, 329.63, 392.0],  // Am7
      ];

      const darkRnbChords = [
        [220.0, 261.63, 329.63, 392.0],  // Am7
        [174.61, 220.0, 261.63, 329.63], // Fmaj7
        [196.0, 246.94, 293.66, 349.23], // G7
        [164.81, 196.0, 246.94, 293.66], // Em7
      ];

      const chords = id === 'bio' ? cityPopChords : darkRnbChords;
      let step = 0;

      const playChord = () => {
        if (!this.ctx || this.activeId !== id) return;
        const now = this.ctx.currentTime;
        const notes = chords[step % chords.length];
        step += 1;

        notes.forEach((freq, idx) => {
          if (!this.ctx) return;
          const osc = this.ctx.createOscillator();
          const gain = this.ctx.createGain();
          const filter = this.ctx.createBiquadFilter();

          osc.type = id === 'bio' ? 'triangle' : 'sine';
          osc.frequency.setValueAtTime(freq, now);

          filter.type = 'lowpass';
          filter.frequency.setValueAtTime(id === 'bio' ? 920 : 640, now);

          gain.gain.setValueAtTime(0.0001, now);
          gain.gain.exponentialRampToValueAtTime(0.018 / (idx * 0.35 + 1), now + 0.16);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.55);

          osc.connect(filter);
          filter.connect(gain);
          gain.connect(this.ctx.destination);

          osc.start(now + idx * 0.03);
          osc.stop(now + 1.65);
        });
      };

      playChord();
      this.timer = window.setInterval(playChord, 1600);
    } catch {
      // AudioContext blocked or unavailable; UI playback state still runs cleanly
    }
  }

  stop() {
    this.activeId = null;
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}

export const ambientPlayer = new AmbientPlayer();
