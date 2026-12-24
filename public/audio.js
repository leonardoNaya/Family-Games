(function () {
  let ctx = null;
  let muted = localStorage.getItem('mafia_muted') === '1';

  function ensureContext() {
    if (muted) return null;
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
    }
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  function playTone(freq, duration = 0.18, type = 'sine', volume = 0.12, delay = 0, endFreq = null) {
    const c = ensureContext();
    if (!c) return;
    const now = c.currentTime + delay;
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(endFreq, now + duration);
    }
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(c.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  window.MafiaAudio = {
    isMuted() {
      return muted;
    },
    toggleMute() {
      muted = !muted;
      localStorage.setItem('mafia_muted', muted ? '1' : '0');
      if (!muted) this.click();
      return muted;
    },
    click() {
      playTone(520, 0.06, 'triangle', 0.06, 0, 420);
    },
    night() {
      playTone(220, 0.5, 'sine', 0.1, 0, 165);
      playTone(165, 0.65, 'sine', 0.09, 0.18, 130);
    },
    dawn() {
      playTone(392, 0.3, 'triangle', 0.1, 0);
      playTone(523.25, 0.35, 'triangle', 0.1, 0.12);
      playTone(659.25, 0.5, 'triangle', 0.11, 0.25);
    },
    elim() {
      playTone(140, 0.45, 'sawtooth', 0.09, 0, 65);
      playTone(95, 0.5, 'triangle', 0.11, 0.08, 48);
    },
    clue() {
      playTone(660, 0.12, 'sine', 0.09, 0);
      playTone(880, 0.22, 'sine', 0.09, 0.1);
    },
    correct() {
      playTone(523.25, 0.1, 'triangle', 0.09, 0);
      playTone(659.25, 0.16, 'triangle', 0.1, 0.08);
    },
    wrong() {
      playTone(220, 0.16, 'sawtooth', 0.07, 0, 165);
    },
    tick() {
      playTone(880, 0.05, 'sine', 0.05, 0);
    },
    win() {
      playTone(523.25, 0.18, 'triangle', 0.11, 0);
      playTone(659.25, 0.18, 'triangle', 0.11, 0.14);
      playTone(783.99, 0.18, 'triangle', 0.11, 0.28);
      playTone(1046.5, 0.55, 'triangle', 0.13, 0.42);
    }
  };
})();
