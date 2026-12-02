import * as THREE from 'three';

/* =====================================================================
   6B. EXTENSIBLE ARCADE MODE TRACKER (MULTIKILLS, STREAKS, TRICK BONUS)
   ===================================================================== */
export class ArcadeManager {
  constructor(audio) {
    this.audio = audio;
    this.enabled = false;
    this.reset();
  }

  reset() {
    this.score = 0;
    this.streak = 0;
    this.bestStreak = 0;
    this.comboCount = 0;
    this.comboTimer = 0;
    this.calloutTimer = 0;
    this.popups = [];
    this._syncHUD();
  }

  setEnabled(flag) {
    this.enabled = !!flag;
    document.getElementById('arcade-hud').classList.toggle('hidden-ui', !this.enabled);
    if (!this.enabled) {
      document.getElementById('arcade-callout').classList.add('hidden-ui');
      this.popups = [];
    }
    const labelShort = this.enabled ? 'ARCADE: ON [X]' : 'ARCADE: OFF [X]';
    const btnHud = document.getElementById('btn-arcade');
    btnHud.textContent = labelShort;
    btnHud.classList.toggle('arcade-on', this.enabled);
    document.getElementById('btn-pause-arcade').textContent = `ARCADE MODE: ${this.enabled ? 'ON' : 'OFF'} [X]`;
    document.getElementById('btn-brief-arcade').textContent = this.enabled ? 'MODE: ARCADE [X]' : 'MODE: REALISTIC [X]';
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
      if (this.calloutTimer <= 0) {
        document.getElementById('arcade-callout').classList.add('hidden-ui');
      }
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

  showCallout(title, sub, tier = 1) {
    if (!this.enabled) return;
    const box = document.getElementById('arcade-callout');
    const tEl = document.getElementById('arcade-callout-title');
    const sEl = document.getElementById('arcade-callout-sub');
    tEl.textContent = title;
    sEl.textContent = sub;
    box.classList.remove('hidden-ui', 'arcade-pop');
    void box.offsetWidth; // restart keyframe animation cleanly
    box.classList.add('arcade-pop');
    this.calloutTimer = 2.25;
    this.audio.playArcadeStinger(tier);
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

  _syncHUD() {
    document.getElementById('arcade-score').textContent = this.score.toLocaleString();
    document.getElementById('arcade-streak').textContent = `${this.streak} // x${this.getMultiplier().toFixed(1)}`;
  }
}

