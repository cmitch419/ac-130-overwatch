/* =====================================================================
   3. PROCEDURAL WEB AUDIO ENGINE (NO EXTERNAL AUDIO URLS)
   ===================================================================== */
export class TacticalAudio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.noiseBuf = null;
    this.droneGain = null;
    this.muted = false;
  }

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.42;
      this.master.connect(this.ctx.destination);

      const len = this.ctx.sampleRate * 2.5;
      this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = Math.random() * 2 - 1;
      }

      // Subtle AC-130 turboprop cabin drone
      const osc1 = this.ctx.createOscillator();
      const osc2 = this.ctx.createOscillator();
      const filter = this.ctx.createBiquadFilter();
      this.droneGain = this.ctx.createGain();

      osc1.type = 'sawtooth';
      osc1.frequency.value = 64;
      osc2.type = 'triangle';
      osc2.frequency.value = 96.5;

      filter.type = 'lowpass';
      filter.frequency.value = 145;
      this.droneGain.gain.value = 0.065;

      osc1.connect(filter);
      osc2.connect(filter);
      filter.connect(this.droneGain);
      this.droneGain.connect(this.master);
      osc1.start();
      osc2.start();
    } catch (err) {
      this.ctx = null;
    }
  }

  playFire(weaponId) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;

    if (weaponId === 0) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(118, t);
      osc.frequency.exponentialRampToValueAtTime(28, t + 0.48);
      g.gain.setValueAtTime(0.75, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
      osc.connect(g);
      g.connect(this.master);
      osc.start(t);
      osc.stop(t + 0.56);
      this._noiseBurst(0.28, 320, 0.45, t);
    } else if (weaponId === 1) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(175, t);
      osc.frequency.exponentialRampToValueAtTime(48, t + 0.16);
      g.gain.setValueAtTime(0.45, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
      osc.connect(g);
      g.connect(this.master);
      osc.start(t);
      osc.stop(t + 0.19);
      this._noiseBurst(0.11, 720, 0.28, t);
    } else if (weaponId === 3) {
      // Swarm carrier missile ignition whoosh (Slot 4)
      this._noiseBurst(0.48, 1200, 0.36, t);
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(160, t);
      osc.frequency.exponentialRampToValueAtTime(520, t + 0.22);
      osc.frequency.exponentialRampToValueAtTime(190, t + 0.48);
      g.gain.setValueAtTime(0.24, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.50);
      osc.connect(g);
      g.connect(this.master);
      osc.start(t);
      osc.stop(t + 0.52);
    } else if (weaponId === 4) {
      // Tactical Nuke release: deep bomb-bay clunk + descending whistle (Slot 5)
      const clunk = this.ctx.createOscillator();
      const cg = this.ctx.createGain();
      clunk.type = 'sine';
      clunk.frequency.setValueAtTime(140, t);
      clunk.frequency.exponentialRampToValueAtTime(34, t + 0.35);
      cg.gain.setValueAtTime(0.65, t);
      cg.gain.exponentialRampToValueAtTime(0.001, t + 0.4);
      clunk.connect(cg);
      cg.connect(this.master);
      clunk.start(t);
      clunk.stop(t + 0.42);

      const whistle = this.ctx.createOscillator();
      const wg = this.ctx.createGain();
      whistle.type = 'sine';
      whistle.frequency.setValueAtTime(1180, t + 0.06);
      whistle.frequency.exponentialRampToValueAtTime(240, t + 1.25);
      wg.gain.setValueAtTime(0.14, t + 0.06);
      wg.gain.exponentialRampToValueAtTime(0.001, t + 1.3);
      whistle.connect(wg);
      wg.connect(this.master);
      whistle.start(t + 0.06);
      whistle.stop(t + 1.32);
    } else {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(230 + Math.random() * 35, t);
      osc.frequency.exponentialRampToValueAtTime(95, t + 0.055);
      g.gain.setValueAtTime(0.22, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.06);
      osc.connect(g);
      g.connect(this.master);
      osc.start(t);
      osc.stop(t + 0.065);
      this._noiseBurst(0.045, 1400, 0.16, t);
    }
  }

  playImpact(weaponId) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    if (weaponId === 0) {
      this._noiseBurst(1.15, 240, 0.62, t);
      const sub = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(68, t);
      sub.frequency.exponentialRampToValueAtTime(20, t + 0.85);
      g.gain.setValueAtTime(0.55, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.9);
      sub.connect(g);
      g.connect(this.master);
      sub.start(t);
      sub.stop(t + 0.92);
    } else if (weaponId === 1) {
      this._noiseBurst(0.42, 460, 0.34, t);
    } else if (weaponId === 3) {
      // Punchy micro-missile warhead crack (Slot 4)
      this._noiseBurst(0.32, 680, 0.28, t);
    } else if (weaponId === 4) {
      // Massive nuclear detonation: seismic sub-drop + multi-stage shockwave roar (Slot 5)
      this._noiseBurst(2.4, 180, 0.95, t);
      this._noiseBurst(1.6, 520, 0.55, t + 0.08);
      const sub = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(56, t);
      sub.frequency.exponentialRampToValueAtTime(14, t + 2.2);
      g.gain.setValueAtTime(0.85, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 2.35);
      sub.connect(g);
      g.connect(this.master);
      sub.start(t);
      sub.stop(t + 2.4);
    } else {
      this._noiseBurst(0.12, 950, 0.12, t);
    }
  }

  playRelayClick() {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(1180, t);
    osc.frequency.exponentialRampToValueAtTime(480, t + 0.028);
    g.gain.setValueAtTime(0.12, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.032);
    osc.connect(g);
    g.connect(this.master);
    osc.start(t);
    osc.stop(t + 0.035);
  }

  playRadioChirp() {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    this._noiseBurst(0.06, 2200, 0.1, t);
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1520, t);
    osc.frequency.setValueAtTime(1840, t + 0.035);
    g.gain.setValueAtTime(0.08, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.085);
    osc.connect(g);
    g.connect(this.master);
    osc.start(t);
    osc.stop(t + 0.09);
  }

  playArcadeStinger(tier = 1) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const notes =
      tier >= 3 ? [523.25, 659.25, 783.99, 1046.5] :
      tier === 2 ? [440.0, 554.37, 659.25] :
      [587.33, 880.0];
    notes.forEach((freq, idx) => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = tier >= 3 ? 'sawtooth' : 'triangle';
      const start = t + idx * 0.065;
      osc.frequency.setValueAtTime(freq, start);
      g.gain.setValueAtTime(0.14, start);
      g.gain.exponentialRampToValueAtTime(0.001, start + 0.24);
      osc.connect(g);
      g.connect(this.master);
      osc.start(start);
      osc.stop(start + 0.26);
    });
  }

  playSwarmBurst() {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    // Rapid Macross-style 10-pod micro-missile ejection pop + rocket hiss cascade
    this._noiseBurst(0.55, 2100, 0.28, t);
    for (let i = 0; i < 6; i++) {
      const start = t + i * 0.032;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(520 + i * 95, start);
      osc.frequency.exponentialRampToValueAtTime(180, start + 0.09);
      g.gain.setValueAtTime(0.14, start);
      g.gain.exponentialRampToValueAtTime(0.001, start + 0.10);
      osc.connect(g);
      g.connect(this.master);
      osc.start(start);
      osc.stop(start + 0.11);
    }
  }

  playPowerupPickup(type = 'zeroSpread') {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const notes =
      type === 'nuke' ? [330, 440, 554.37, 659.25, 880] :
      type === 'swarm' ? [392.0, 523.25, 659.25, 987.77, 1318.51] :
      type === 'infiniteAmmo' ? [440, 554.37, 659.25, 880, 1108.73] :
      type === 'noCooldown' ? [440, 587.33, 783.99, 1174.66] :
      [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = type === 'nuke' ? 'sawtooth' : 'triangle';
      const start = t + idx * 0.055;
      osc.frequency.setValueAtTime(freq, start);
      g.gain.setValueAtTime(0.16, start);
      g.gain.exponentialRampToValueAtTime(0.001, start + 0.28);
      osc.connect(g);
      g.connect(this.master);
      osc.start(start);
      osc.stop(start + 0.30);
    });
  }

  playScoreCommit() {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    // Crisp ascending lock-in / register chime when a ballistic arc bonus commits
    const notes = [659.25, 880.0, 1318.51];
    notes.forEach((freq, idx) => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      const start = t + idx * 0.045;
      osc.frequency.setValueAtTime(freq, start);
      g.gain.setValueAtTime(0.15, start);
      g.gain.exponentialRampToValueAtTime(0.001, start + 0.22);
      osc.connect(g);
      g.connect(this.master);
      osc.start(start);
      osc.stop(start + 0.24);
    });
  }

  playBuildingCollapse() {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    // Deep masonry crumble + low structural thud + cascading debris noise
    this._noiseBurst(1.35, 320, 0.58, t);
    this._noiseBurst(0.85, 920, 0.24, t + 0.12);
    const sub = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    sub.type = 'triangle';
    sub.frequency.setValueAtTime(74, t);
    sub.frequency.exponentialRampToValueAtTime(22, t + 0.95);
    g.gain.setValueAtTime(0.45, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 1.05);
    sub.connect(g);
    g.connect(this.master);
    sub.start(t);
    sub.stop(t + 1.1);
  }

  playCutsceneDescend() {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    // Atmospheric cloud-deck rush + turboprop pitch swell during insertion descent
    this._noiseBurst(1.9, 520, 0.14, t);
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(92, t);
    osc.frequency.exponentialRampToValueAtTime(64, t + 2.4);
    g.gain.setValueAtTime(0.01, t);
    g.gain.linearRampToValueAtTime(0.09, t + 0.6);
    g.gain.exponentialRampToValueAtTime(0.001, t + 2.6);
    const flt = this.ctx.createBiquadFilter();
    flt.type = 'lowpass';
    flt.frequency.value = 180;
    osc.connect(flt);
    flt.connect(g);
    g.connect(this.master);
    osc.start(t);
    osc.stop(t + 2.65);
  }

  playFpvLaunch() {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    // Crisp electric brushless spool-up chirp + launch whoosh
    this._noiseBurst(0.28, 1800, 0.18, t);
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(160, t);
    osc.frequency.exponentialRampToValueAtTime(640, t + 0.26);
    g.gain.setValueAtTime(0.02, t);
    g.gain.linearRampToValueAtTime(0.11, t + 0.12);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.30);
    const flt = this.ctx.createBiquadFilter();
    flt.type = 'bandpass';
    flt.frequency.value = 950;
    flt.Q.value = 1.4;
    osc.connect(flt);
    flt.connect(g);
    g.connect(this.master);
    osc.start(t);
    osc.stop(t + 0.32);
  }

  playFpvBombDrop() {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    // Servo release click + subtle downward falling mortar whistle
    const click = this.ctx.createOscillator();
    const cg = this.ctx.createGain();
    click.type = 'square';
    click.frequency.setValueAtTime(980, t);
    click.frequency.exponentialRampToValueAtTime(340, t + 0.03);
    cg.gain.setValueAtTime(0.12, t);
    cg.gain.exponentialRampToValueAtTime(0.001, t + 0.035);
    click.connect(cg);
    cg.connect(this.master);
    click.start(t);
    click.stop(t + 0.04);

    const wh = this.ctx.createOscillator();
    const wg = this.ctx.createGain();
    wh.type = 'sine';
    wh.frequency.setValueAtTime(760, t + 0.04);
    wh.frequency.exponentialRampToValueAtTime(310, t + 0.45);
    wg.gain.setValueAtTime(0.045, t + 0.04);
    wg.gain.exponentialRampToValueAtTime(0.001, t + 0.48);
    wh.connect(wg);
    wg.connect(this.master);
    wh.start(t + 0.04);
    wh.stop(t + 0.5);
  }

  playFpvStaticBurst() {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    // Analog FPV video signal-loss static snow burst
    this._noiseBurst(0.46, 4600, 0.24, t);
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(60, t);
    g.gain.setValueAtTime(0.045, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.42);
    osc.connect(g);
    g.connect(this.master);
    osc.start(t);
    osc.stop(t + 0.45);
  }

  startFpvMotor(isBomber = false) {
    this.stopFpvMotor();
    if (!this.ctx) return;
    try {
      const t = this.ctx.currentTime;
      const osc1 = this.ctx.createOscillator();
      const osc2 = this.ctx.createOscillator();
      const flt = this.ctx.createBiquadFilter();
      const gain = this.ctx.createGain();

      osc1.type = 'sawtooth';
      osc2.type = 'triangle';
      const baseFreq = isBomber ? 155 : 235;
      osc1.frequency.setValueAtTime(baseFreq, t);
      osc2.frequency.setValueAtTime(baseFreq * 1.495, t);

      flt.type = 'bandpass';
      flt.frequency.setValueAtTime(isBomber ? 420 : 680, t);
      flt.Q.setValueAtTime(1.8, t);

      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(this.muted ? 0.001 : 0.055, t + 0.18);

      osc1.connect(flt);
      osc2.connect(flt);
      flt.connect(gain);
      gain.connect(this.master);

      osc1.start(t);
      osc2.start(t);
      this._fpvMotor = { osc1, osc2, flt, gain, isBomber };
    } catch (_) {
      this._fpvMotor = null;
    }
  }

  updateFpvMotor(throttleNorm = 0.5, boosting = false) {
    if (!this._fpvMotor || !this.ctx) return;
    const t = this.ctx.currentTime;
    const m = this._fpvMotor;
    const base = m.isBomber ? 130 : 190;
    const span = m.isBomber ? 155 : 290;
    const boostAdd = boosting ? (m.isBomber ? 55 : 135) : 0;
    const f1 = base + throttleNorm * span + boostAdd;
    m.osc1.frequency.setTargetAtTime(f1, t, 0.06);
    m.osc2.frequency.setTargetAtTime(f1 * 1.505, t, 0.06);
    m.flt.frequency.setTargetAtTime(f1 * 2.5, t, 0.06);
    const targetGain = this.muted ? 0.0001 : (0.042 + throttleNorm * 0.032 + (boosting ? 0.022 : 0));
    m.gain.gain.setTargetAtTime(targetGain, t, 0.05);
  }

  stopFpvMotor() {
    if (!this._fpvMotor) return;
    const m = this._fpvMotor;
    this._fpvMotor = null;
    try {
      const t = this.ctx ? this.ctx.currentTime : 0;
      if (this.ctx && m.gain) {
        m.gain.gain.cancelScheduledValues(t);
        m.gain.gain.setTargetAtTime(0.0001, t, 0.02);
      }
      if (m.osc1) m.osc1.stop(t + 0.08);
      if (m.osc2) m.osc2.stop(t + 0.08);
    } catch (_) {}
  }

  _noiseBurst(dur, cutoff, gainVal, startTime) {
    if (!this.ctx || !this.noiseBuf) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const flt = this.ctx.createBiquadFilter();
    flt.type = 'lowpass';
    flt.frequency.value = cutoff;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gainVal, startTime);
    g.gain.exponentialRampToValueAtTime(0.001, startTime + dur);
    src.connect(flt);
    flt.connect(g);
    g.connect(this.master);
    src.start(startTime, Math.random() * 0.5, dur + 0.02);
  }
}

