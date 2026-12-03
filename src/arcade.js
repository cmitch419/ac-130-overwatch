import * as THREE from 'three';

/* =====================================================================
   6B. EXTENSIBLE ARCADE MODE TRACKER (MULTIKILLS, STREAKS, TRICK BONUS)
   ===================================================================== */
export class ArcadeManager {
  constructor(audio) {
    this.audio = audio;
    this.enabled = false;
    this.sandboxMode = false;
    this.sandboxToggles = {
      zeroSpread: false,
      noCooldown: false,
      infiniteAmmo: true
    };
    this.reset();
  }

  reset() {
    this.score = 0;
    this.streak = 0;
    this.bestStreak = 0;
    this.bestLaunchM = 0;
    this.comboCount = 0;
    this.comboTimer = 0;
    this.calloutTimer = 0;
    this.popups = [];
    // Stackable Arcade Power-Ups
    this.zeroSpreadTimer = 0;
    this.noCooldownTimer = 0;
    this.infiniteAmmoTimer = 0;
    this.nukes = 0;
    this.maxNukes = 3;
    this.swarms = 0;
    this.maxSwarms = 15;
    this._syncHUD();
  }

  setSandboxMode(flag) {
    this.sandboxMode = !!flag;
    if (this.sandboxMode) {
      this.sandboxToggles.infiniteAmmo = true;
      this.setEnabled(true);
    } else {
      this.sandboxToggles.zeroSpread = false;
      this.sandboxToggles.noCooldown = false;
      this.sandboxToggles.infiniteAmmo = false;
    }
    this._syncHUD();
  }

  setSandboxToggle(key, val) {
    if (!Object.prototype.hasOwnProperty.call(this.sandboxToggles, key)) return;
    this.sandboxToggles[key] = !!val;
    this._syncHUD();
  }

  hasZeroSpread() {
    return this.enabled && (this.zeroSpreadTimer > 0 || (this.sandboxMode && this.sandboxToggles.zeroSpread));
  }

  hasNoCooldown() {
    return this.enabled && (
      this.noCooldownTimer > 0 ||
      this.zeroSpreadTimer > 0 ||
      (this.sandboxMode && (this.sandboxToggles.noCooldown || this.sandboxToggles.zeroSpread))
    );
  }

  hasInfiniteAmmo() {
    return this.enabled && (this.infiniteAmmoTimer > 0 || (this.sandboxMode && this.sandboxToggles.infiniteAmmo));
  }

  hasSwarm() {
    return this.enabled && (this.swarms > 0 || this.hasInfiniteAmmo());
  }

  hasNuke() {
    return this.enabled && (this.nukes > 0 || this.hasInfiniteAmmo());
  }

  grantPowerup(type, worldPos) {
    if (!this.enabled) return null;
    const mult = this.getMultiplier();
    let result = { type, text: '', radio: '' };

    if (type === 'zeroSpread') {
      const wasActive = this.zeroSpreadTimer > 0;
      this.zeroSpreadTimer = Math.min(36, wasActive ? this.zeroSpreadTimer + 12 : 18);
      const pts = Math.round(150 * mult);
      this.score += pts;
      this.addPopup(worldPos, `◎ DEADEYE + OVERDRIVE! (${Math.round(this.zeroSpreadTimer)}s) +${pts}`, '#67e8f9');
      this.showCallout(
        wasActive ? 'DEADEYE EXTENDED!' : 'DEADEYE — 0° SPREAD + OVERDRIVE!',
        `PINPOINT LASER + NO COOLDOWN ${Math.round(this.zeroSpreadTimer)}s // +${pts} PTS`,
        3,
        true
      );
      result.radio = 'Fire-control laser locked — zero spread & rapid-fire overdrive active!';
    } else if (type === 'noCooldown') {
      const wasActive = this.noCooldownTimer > 0;
      this.noCooldownTimer = Math.min(28, wasActive ? this.noCooldownTimer + 10 : 14);
      const pts = Math.round(150 * mult);
      this.score += pts;
      this.addPopup(worldPos, `⚡ OVERDRIVE! (${Math.round(this.noCooldownTimer)}s) +${pts}`, '#fde047');
      this.showCallout(
        wasActive ? 'OVERDRIVE EXTENDED!' : 'OVERDRIVE — NO COOLDOWN!',
        `UNLIMITED RAPID FIRE ${Math.round(this.noCooldownTimer)}s // +${pts} PTS`,
        3,
        true
      );
      result.radio = 'Autoloader safeties bypassed — full rapid-fire overdrive!';
    } else if (type === 'infiniteAmmo') {
      const wasActive = this.infiniteAmmoTimer > 0;
      this.infiniteAmmoTimer = Math.min(32, wasActive ? this.infiniteAmmoTimer + 10 : 16);
      const pts = Math.round(200 * mult);
      this.score += pts;
      this.addPopup(worldPos, `∞ INFINITE AMMO! (${Math.round(this.infiniteAmmoTimer)}s) +${pts}`, '#4ade80');
      this.showCallout(
        wasActive ? 'INFINITE AMMO EXTENDED!' : 'INFINITE AMMO — FREE ORDNANCE!',
        `UNLIMITED SWARMS [4] & NUKES [5] ${Math.round(this.infiniteAmmoTimer)}s // +${pts} PTS`,
        3,
        true
      );
      result.radio = 'Ordnance bay unlocked — infinite Swarm pods & B61 warheads active!';
    } else if (type === 'swarm') {
      if (this.swarms < this.maxSwarms) {
        const added = Math.min(5, this.maxSwarms - this.swarms);
        this.swarms += added;
        const pts = Math.round(175 * mult);
        this.score += pts;
        this.addPopup(worldPos, `✦ +${added} SWARM [${this.swarms}/${this.maxSwarms}] +${pts}`, '#c084fc');
        this.showCallout(
          `+${added} MISSILE SWARMS! [${this.swarms}/${this.maxSwarms}]`,
          `PRESS [4] TO ARM 10-POD HOMING SWARM // +${pts} PTS`,
          3,
          true
        );
        result.radio = `AGM-176 Swarm Rack reloaded (+${added}, ${this.swarms}/${this.maxSwarms} banked on Station 4).`;
      } else {
        const pts = Math.round(400 * mult);
        this.score += pts;
        this.addPopup(worldPos, `✦ SWARM RACK FULL! +${pts}`, '#c084fc');
        this.showCallout(`SWARM RACK FULL [${this.maxSwarms}/${this.maxSwarms}]!`, `BONUS OVERFLOW // +${pts} PTS`, 2, true);
        result.radio = `Station 4 swarm missile rack at maximum capacity (${this.maxSwarms}/${this.maxSwarms}).`;
      }
    } else if (type === 'nuke') {
      if (this.nukes < this.maxNukes) {
        this.nukes++;
        const pts = Math.round(200 * mult);
        this.score += pts;
        this.addPopup(worldPos, `☢ +1 NUKE [${this.nukes}/${this.maxNukes}] +${pts}`, '#fb923c');
        this.showCallout(
          `+1 TACTICAL NUKE! [${this.nukes}/${this.maxNukes}]`,
          `PRESS [5] TO ARM B61 WARHEAD // +${pts} PTS`,
          3,
          true
        );
        result.radio = `B61 tactical warhead armed on Station 5 (${this.nukes}/${this.maxNukes} banked).`;
      } else {
        const pts = Math.round(500 * mult);
        this.score += pts;
        this.addPopup(worldPos, `☢ NUKE BAY FULL! +${pts}`, '#fb923c');
        this.showCallout(`NUKE BAY FULL [${this.maxNukes}/${this.maxNukes}]!`, `BONUS OVERFLOW // +${pts} PTS`, 2, true);
        result.radio = `Station 5 nuclear bay at maximum capacity (${this.maxNukes}/${this.maxNukes}).`;
      }
    }

    if (this.audio && typeof this.audio.playPowerupPickup === 'function') {
      this.audio.playPowerupPickup(type);
    }
    this._syncHUD();
    return result;
  }

  consumeSwarm() {
    if (!this.enabled) return false;
    if (this.hasInfiniteAmmo()) {
      this._syncHUD();
      return true;
    }
    if (this.swarms <= 0) return false;
    this.swarms--;
    this._syncHUD();
    return true;
  }

  consumeNuke() {
    if (!this.enabled) return false;
    if (this.hasInfiniteAmmo()) {
      this._syncHUD();
      return true;
    }
    if (this.nukes <= 0) return false;
    this.nukes--;
    this._syncHUD();
    return true;
  }

  setEnabled(flag) {
    this.enabled = !!flag;
    if (typeof document !== 'undefined') {
      document.getElementById('arcade-hud')?.classList.toggle('hidden-ui', !this.enabled);
      if (!this.enabled) {
        document.getElementById('arcade-callout')?.classList.add('hidden-ui');
        this.popups = [];
      }
    }
    this._syncHUD();
  }

  getMultiplier() {
    return Math.min(5.0, 1.0 + Math.floor(this.streak / 4) * 0.5);
  }

  update(dt) {
    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) this.comboCount = 0;
    }
    if (this.calloutTimer > 0) {
      this.calloutTimer -= dt;
      if (this.calloutTimer <= 0 && typeof document !== 'undefined') {
        const el = document.getElementById('arcade-callout');
        if (el) el.classList.add('hidden-ui');
      }
    }
    let powerupChanged = false;
    if (this.zeroSpreadTimer > 0) {
      this.zeroSpreadTimer = Math.max(0, this.zeroSpreadTimer - dt);
      powerupChanged = true;
    }
    if (this.noCooldownTimer > 0) {
      this.noCooldownTimer = Math.max(0, this.noCooldownTimer - dt);
      powerupChanged = true;
    }
    if (this.infiniteAmmoTimer > 0) {
      this.infiniteAmmoTimer = Math.max(0, this.infiniteAmmoTimer - dt);
      powerupChanged = true;
    }
    if (powerupChanged) {
      this._syncPowerupHUD();
    }
    for (let i = this.popups.length - 1; i >= 0; i--) {
      this.popups[i].age += dt;
      if (this.popups[i].age >= this.popups[i].maxAge) {
        this.popups.splice(i, 1);
      }
    }
  }

  addPopup(worldPos, text, color = '#ffd166') {
    if (!this.enabled) return;
    this.popups.push({
      pos: worldPos.clone().add(new THREE.Vector3(0, 3.2, 0)),
      text,
      color,
      age: 0,
      maxAge: 1.35
    });
  }

  showCallout(title, sub, tier = 1, silent = false) {
    if (!this.enabled) return;
    if (typeof document !== 'undefined') {
      const box = document.getElementById('arcade-callout');
      const inner = document.getElementById('arcade-callout-inner') || box;
      const tEl = document.getElementById('arcade-callout-title');
      const sEl = document.getElementById('arcade-callout-sub');
      if (box && inner && tEl && sEl) {
        tEl.textContent = title;
        sEl.textContent = sub;
        box.classList.remove('hidden-ui');
        inner.classList.remove('arcade-pop');
        void inner.offsetWidth; // restart keyframe animation cleanly
        inner.classList.add('arcade-pop');
      }
    }
    this.calloutTimer = 2.25;
    if (!silent && this.audio && typeof this.audio.playArcadeStinger === 'function') {
      this.audio.playArcadeStinger(tier);
    }
  }

  getAirComboMultiplier(airCombo = 1) {
    if (airCombo <= 1) return 1.0;
    if (airCombo === 2) return 1.75;
    if (airCombo === 3) return 2.75;
    if (airCombo === 4) return 4.0;
    return 4.0 + (airCombo - 4) * 1.5;
  }

  computeLaunchArcPoints(arcDistM, airCombo = 1, mult = 1) {
    const airMult = this.getAirComboMultiplier(airCombo);
    return Math.max(10, Math.round(arcDistM * 10 * airMult * mult));
  }

  announceAirCombo(airCombo, arcDistM) {
    if (!this.enabled || airCombo < 2) return;
    const airMult = this.getAirComboMultiplier(airCombo);
    const title =
      airCombo >= 5 ? `AIR COMBO x${airCombo} — ORBITAL JUGGLE!` :
      airCombo === 4 ? `AIR COMBO x4 — SKEET SHOOT!` :
      airCombo === 3 ? `AIR COMBO x3 — KEEP IT UP!` :
      `AIR COMBO x2!`;
    this.showCallout(
      title,
      `x${airMult.toFixed(2)} DISTANCE MULT // ${arcDistM.toFixed(1)}M SO FAR`,
      Math.min(3, airCombo)
    );
  }

  commitLaunchArc(worldPos, arcDistM, airCombo = 1, mult = 1) {
    if (!this.enabled || arcDistM < 1.5) return 0;
    const pts = this.computeLaunchArcPoints(arcDistM, airCombo, mult);
    const airMult = this.getAirComboMultiplier(airCombo);
    this.score += pts;
    if (arcDistM > this.bestLaunchM) this.bestLaunchM = arcDistM;
    if (this.audio && typeof this.audio.playScoreCommit === 'function') {
      this.audio.playScoreCommit();
    }
    if (airCombo >= 2) {
      this.showCallout(
        `AIR COMBO x${airCombo}! ${arcDistM.toFixed(1)}M`,
        `x${airMult.toFixed(2)} ARC MULT // +${pts.toLocaleString()} PTS`,
        3,
        true
      );
    } else if (arcDistM >= 22) {
      this.showCallout(
        `LONG-RANGE LAUNCH! ${arcDistM.toFixed(1)}M`,
        `BALLISTIC ARC BONUS // +${pts.toLocaleString()} PTS`,
        2,
        true
      );
    }
    this._syncHUD();
    return pts;
  }

  awardBonus(worldPos, label, basePts, tier = 1) {
    if (!this.enabled) return;
    const pts = Math.round(basePts * this.getMultiplier());
    this.score += pts;
    this.addPopup(worldPos, `${label} +${pts}`, '#a7f3d0');
    if (tier >= 1) {
      this.showCallout(label, `+${pts} PTS // x${this.getMultiplier().toFixed(1)} MULT`, tier);
    }
    this._syncHUD();
  }

  recordKillBatch(worldPos, info) {
    // info: { kills, rpgKills, vehKills, dangerCloseSave }
    const total = info.kills + info.vehKills;
    if (total <= 0) return;

    this.streak += total;
    if (this.streak > this.bestStreak) this.bestStreak = this.streak;
    this.comboCount += total;
    this.comboTimer = 2.8;

    if (!this.enabled) return;

    const mult = this.getMultiplier();
    let pts = info.kills * 100 + info.rpgKills * 60 + info.vehKills * 275;
    if (info.dangerCloseSave) pts += 125;
    if (this.comboCount >= 2) pts += this.comboCount * 50;
    const finalPts = Math.round(pts * mult);
    this.score += finalPts;

    this.addPopup(worldPos, `+${finalPts}`, '#ffd166');

    // Priority 1: Streak milestones
    const prevStreak = this.streak - total;
    const milestones = [
      { n: 25, title: '25 STREAK — GODLIKE OVERWATCH!', tier: 3 },
      { n: 15, title: '15 STREAK — RAIN OF STEEL!', tier: 3 },
      { n: 10, title: '10 STREAK — ANGEL OF DEATH!', tier: 3 },
      { n: 5, title: '5 STREAK — SPECTRE ON FIRE!', tier: 2 }
    ];
    let called = false;
    for (const ms of milestones) {
      if (prevStreak < ms.n && this.streak >= ms.n) {
        this.showCallout(ms.title, `+${finalPts} PTS // x${mult.toFixed(1)} MULT`, ms.tier);
        called = true;
        break;
      }
    }

    // Priority 2: Multikills
    if (!called && this.comboCount >= 2) {
      const mkNames = [
        '', '', 'DOUBLE KILL!', 'TRIPLE KILL!', 'OVERKILL!', 'KILLTACULAR!', 'M-M-MONSTER KILL!'
      ];
      const label = mkNames[Math.min(this.comboCount, mkNames.length - 1)];
      const tier = this.comboCount >= 4 ? 3 : 2;
      this.showCallout(label, `${this.comboCount}x COMBO // +${finalPts} PTS`, tier);
      called = true;
    }

    // Priority 3: Specialty single-kill callouts
    if (!called) {
      if (info.vehKills > 0) {
        this.showCallout('VEHICLE WRECKED!', `+${finalPts} PTS // x${mult.toFixed(1)} MULT`, 2);
      } else if (info.dangerCloseSave) {
        this.showCallout('DANGER CLOSE SAVE!', `ALPHA PROTECTED // +${finalPts} PTS`, 2);
      } else if (info.rpgKills > 0) {
        this.showCallout('RPG THREAT NEUTRALIZED!', `+${finalPts} PTS`, 1);
      }
    }

    this._syncHUD();
  }

  onFriendlyFirePenalty() {
    this.streak = 0;
    this.comboCount = 0;
    this.comboTimer = 0;
    if (this.enabled) {
      this.score = Math.max(0, this.score - 250);
      this.showCallout('STREAK BROKEN!', 'FRIENDLY FIRE WARNING // -250 PTS', 1);
      this._syncHUD();
    }
  }

  _syncPowerupHUD() {
    if (typeof document === 'undefined') return;
    const spreadActive = this.hasZeroSpread();
    const rowSpread = document.getElementById('pu-row-spread');
    const timeSpread = document.getElementById('pu-time-spread');
    if (rowSpread && timeSpread) {
      rowSpread.classList.toggle('hidden-ui', !spreadActive);
      if (spreadActive) {
        timeSpread.textContent = (this.sandboxMode && this.sandboxToggles.zeroSpread && this.zeroSpreadTimer <= 0)
          ? '∞'
          : `${this.zeroSpreadTimer.toFixed(1)}s`;
      }
    }

    const overActive = this.hasNoCooldown();
    const rowOver = document.getElementById('pu-row-overdrive');
    const timeOver = document.getElementById('pu-time-overdrive');
    const effOverdriveTime = Math.max(this.noCooldownTimer, this.zeroSpreadTimer);
    if (rowOver && timeOver) {
      rowOver.classList.toggle('hidden-ui', !overActive);
      if (overActive) {
        timeOver.textContent = (this.sandboxMode && (this.sandboxToggles.noCooldown || this.sandboxToggles.zeroSpread) && effOverdriveTime <= 0)
          ? '∞'
          : `${effOverdriveTime.toFixed(1)}s`;
      }
    }

    const infActive = this.hasInfiniteAmmo();
    const rowInf = document.getElementById('pu-row-infammo');
    const timeInf = document.getElementById('pu-time-infammo');
    if (rowInf && timeInf) {
      rowInf.classList.toggle('hidden-ui', !infActive);
      if (infActive) {
        timeInf.textContent = (this.sandboxMode && this.sandboxToggles.infiniteAmmo && this.infiniteAmmoTimer <= 0)
          ? '∞'
          : `${this.infiniteAmmoTimer.toFixed(1)}s`;
      }
    }

    const countSwarm = document.getElementById('pu-count-swarm');
    if (countSwarm) {
      countSwarm.textContent = infActive ? '∞' : `${this.swarms} / ${this.maxSwarms}`;
    }

    const countNuke = document.getElementById('pu-count-nuke');
    if (countNuke) {
      countNuke.textContent = infActive ? '∞' : `${this.nukes} / ${this.maxNukes}`;
    }

    // Helldivers 2–style Left Weapon Cards (Slot 4 = Swarm, Slot 5 = Nuke)
    const cardSwarm = document.getElementById('btn-wpn-3');
    if (cardSwarm) {
      cardSwarm.classList.toggle('hidden-ui', !this.enabled);
      cardSwarm.classList.toggle('swarm-armed', this.hasSwarm());
      cardSwarm.classList.toggle('wpn-empty', !this.hasSwarm());
    }
    const cardNuke = document.getElementById('btn-wpn-4');
    if (cardNuke) {
      cardNuke.classList.toggle('hidden-ui', !this.enabled);
      cardNuke.classList.toggle('nuke-armed', this.hasNuke());
      cardNuke.classList.toggle('wpn-empty', !this.hasNuke());
    }

    // Sandbox toggle buttons sync
    const sbSpread = document.getElementById('sb-toggle-spread');
    const sbOver = document.getElementById('sb-toggle-overdrive');
    const sbInf = document.getElementById('sb-toggle-infammo');
    if (sbSpread) sbSpread.classList.toggle('sb-on', !!this.sandboxToggles.zeroSpread);
    if (sbOver) sbOver.classList.toggle('sb-on', !!this.sandboxToggles.noCooldown);
    if (sbInf) sbInf.classList.toggle('sb-on', !!this.sandboxToggles.infiniteAmmo);
  }

  _syncHUD() {
    if (typeof document === 'undefined') return;
    const scoreEl = document.getElementById('arcade-score');
    const streakEl = document.getElementById('arcade-streak');
    if (scoreEl) scoreEl.textContent = this.score.toLocaleString();
    if (streakEl) streakEl.textContent = `${this.streak} // x${this.getMultiplier().toFixed(1)}`;
    this._syncPowerupHUD();
  }
}

