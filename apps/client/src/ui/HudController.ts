// apps/client/src/ui/HudController.ts

import { COURT_NETS, FACTION_BASELINES } from "@shared/data/courtLayout";
import {
  type BallisticEnvironment,
  type LobCommand,
  type LobModifiers,
  type Vec3,
  type WarheadType,
  previewTrajectory,
} from "@shared/engine/ballistics";
import { getFileableDisputes } from "@shared/engine/disputes";
import { buildRoundRecap } from "@shared/engine/recap";
import { FOOT_FAULT_POWER, MAX_FACULTY_ALERT, getRoundYield } from "@shared/engine/rules";
import type {
  CourtTargetState,
  PublicMatchState,
  SeatRoleId,
} from "@shared/types/state";
import {
  FACTION_IDS,
  type CommentatorEvent,
  type DisputeId,
  type UiKey,
  type FactionId,
  type ThemeConfig,
  type TutorialInterjectionEvent,
} from "@shared/types/theme";
import * as THREE from "three";
import type { SynthAudio } from "../audio/SynthAudio";
import type { MatchTransport } from "../net/MatchTransport";
import type { CourtScene, ImpactPopupEvent } from "../scene/CourtScene";
import type { ThemeStore } from "../theme/ThemeLoader";

interface ActiveBubble {
  readonly el: HTMLDivElement;
  readonly roleId: SeatRoleId;
  readonly expiresAt: number;
}

function esc(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export class HudController {
  private readonly hudRoot: HTMLElement;
  private readonly overlayLayer: HTMLElement;
  private readonly crackOverlay: HTMLElement;
  private readonly themeStore: ThemeStore;
  private readonly scene: CourtScene;
  private readonly audio: SynthAudio;

  private transport: MatchTransport | null = null;
  private latestState: PublicMatchState | null = null;
  private yourRole: SeatRoleId | null = null;

  // Player lob aiming & diplomacy UI state
  private warhead: WarheadType = "STANDARD_5MT";
  private azimuth = 0;
  private elevation = 0.72;
  private power = 0.65;
  private topspin = 0;
  private sidespin = 0;
  private selectedPerkTarget: FactionId = "faction_02";
  private selectedTradeTarget: FactionId = "faction_02";
  private selectedTradeAmount = 3;
  private selectedChatTarget: FactionId | "ALL" = "ALL";
  private pickerOpen = false;
  private sideOpen = window.innerWidth >= 1000;

  // Overlay widgets (target tooltip, Troeltsch radio banner, Pemulis interjection)
  private tooltipEl: HTMLDivElement | null = null;
  private radioBannerEl: HTMLDivElement | null = null;
  private radioTimerId: number | null = null;
  private pemulisPopupEl: HTMLDivElement | null = null;
  private pemulisTimerId: number | null = null;

  // Projected comic speech bubbles
  private activeBubbles: ActiveBubble[] = [];
  private timerIntervalId: number | null = null;
  private bubbleRafId: number | null = null;

  public onOpenTutorial: (() => void) | null = null;
  public onOpenDormBoard: (() => void) | null = null;

  constructor(
    hudRoot: HTMLElement,
    overlayLayer: HTMLElement,
    crackOverlay: HTMLElement,
    themeStore: ThemeStore,
    scene: CourtScene,
    audio: SynthAudio,
  ) {
    this.hudRoot = hudRoot;
    this.overlayLayer = overlayLayer;
    this.crackOverlay = crackOverlay;
    this.themeStore = themeStore;
    this.scene = scene;
    this.audio = audio;

    this.startUiLoops();
  }

  public bindMatch(transport: MatchTransport): void {
    this.transport = transport;
    this.crackOverlay.classList.remove("active");
    this.showTargetTooltip(null, 0, 0);
  }

  public clearHud(): void {
    this.hudRoot.innerHTML = "";
    this.crackOverlay.classList.remove("active");
    this.showTargetTooltip(null, 0, 0);
    if (this.radioBannerEl) {
      this.radioBannerEl.remove();
      this.radioBannerEl = null;
    }
    if (this.pemulisPopupEl) {
      this.pemulisPopupEl.remove();
      this.pemulisPopupEl = null;
    }
    this.transport = null;
    this.latestState = null;
  }

  public updateState(state: PublicMatchState, yourRole: SeatRoleId | null): void {
    if (state.phase !== this.latestState?.phase) {
      this.pickerOpen = false;
      this.showTargetTooltip(null, 0, 0);
    }
    this.latestState = state;
    this.yourRole = yourRole;

    if (yourRole && yourRole !== "GAMESTAT") {
      if (this.selectedPerkTarget === yourRole) {
        this.selectedPerkTarget =
          FACTION_IDS.find((id) => id !== yourRole) ?? "faction_02";
      }
      if (this.selectedTradeTarget === yourRole) {
        this.selectedTradeTarget =
          FACTION_IDS.find((id) => id !== yourRole) ?? "faction_02";
      }
      if (this.selectedChatTarget === yourRole) {
        this.selectedChatTarget = "ALL";
      }
    }

    this.crackOverlay.classList.toggle("active", state.phase === "MELTDOWN");
    this.renderHud();
    this.refreshAimPreview();
  }

  private buildPreviewModifiers(state: PublicMatchState, role: FactionId): LobModifiers {
    const myFaction = state.factions[role];
    return {
      windResistanceMultiplier:
        role === "faction_02" && myFaction.perkActiveThisRound ? 0.75 : 1.0,
      meltingSnowActive: state.activeHazardId === "hazard_melting_snow",
      flatBallActive: state.activeHazardId === "hazard_flat_bucket",
    };
  }

  /**
   * Clicking on the 3D courts solves exact (azimuth, power) against the shared
   * 120 Hz ballistics engine so the preview landing reticle snaps dead-on to the cursor.
   */
  public aimAtWorldPoint(worldPoint: Vec3): void {
    if (
      !this.latestState ||
      !this.yourRole ||
      this.yourRole === "GAMESTAT" ||
      this.latestState.phase !== "LOB_INPUT"
    ) {
      return;
    }

    const state = this.latestState;
    const role = this.yourRole;
    const base = FACTION_BASELINES[role];
    const origin: Vec3 = { x: base.x, y: 1.5, z: base.z };
    const dx = worldPoint.x - origin.x;
    const dz = worldPoint.z - origin.z;
    const targetDist = Math.hypot(dx, dz);
    if (targetDist < 0.4) return;

    const myFaction = state.factions[role];
    const includeWind = role === "faction_06" && myFaction.rivalFactionId !== null;
    const modifiers = this.buildPreviewModifiers(state, role);

    // Solve over net + snow geometry without intermediate clothing blocking distant clicks
    const solverEnv: BallisticEnvironment = {
      wind: state.wind,
      nets: COURT_NETS,
      snowPatches: state.snowPatches,
      targets: [],
      players: [],
    };

    const baseAzimuth = Math.atan2(dx, -dz);
    let chosenElevation = this.elevation;

    const evalEndpoint = (az: number, el: number, pwr: number): Vec3 => {
      const samples = previewTrajectory(
        {
          shooterFactionId: role,
          origin,
          azimuth: az,
          elevation: el,
          power: pwr,
          topspin: this.topspin,
          sidespin: this.sidespin,
          warhead: this.warhead,
        },
        solverEnv,
        modifiers,
        { includeWind },
      );
      const last = samples[samples.length - 1];
      return last ? last.position : origin;
    };

    const solveBestPower = (az: number, el: number): { power: number; err: number; end: Vec3 } => {
      let bestP = 0.55;
      let bestErr = Infinity;
      let bestEnd = origin;
      const steps = 20;
      for (let i = 0; i <= steps; i += 1) {
        const p = 0.12 + ((FOOT_FAULT_POWER - 0.13) * i) / steps;
        const end = evalEndpoint(az, el, p);
        const err = Math.hypot(end.x - worldPoint.x, end.z - worldPoint.z);
        if (err < bestErr) {
          bestErr = err;
          bestP = p;
          bestEnd = end;
        }
      }

      // Local ternary refinement around best coarse sample
      let lo = Math.max(0.1, bestP - 0.055);
      let hi = Math.min(FOOT_FAULT_POWER - 0.01, bestP + 0.055);
      for (let iter = 0; iter < 7; iter += 1) {
        const m1 = lo + (hi - lo) / 3;
        const m2 = hi - (hi - lo) / 3;
        const e1 = evalEndpoint(az, el, m1);
        const e2 = evalEndpoint(az, el, m2);
        const d1 = Math.hypot(e1.x - worldPoint.x, e1.z - worldPoint.z);
        const d2 = Math.hypot(e2.x - worldPoint.x, e2.z - worldPoint.z);
        if (d1 < bestErr) {
          bestErr = d1;
          bestP = m1;
          bestEnd = e1;
        }
        if (d2 < bestErr) {
          bestErr = d2;
          bestP = m2;
          bestEnd = e2;
        }
        if (d1 <= d2) hi = m2;
        else lo = m1;
      }
      return { power: bestP, err: bestErr, end: bestEnd };
    };

    let pass = solveBestPower(baseAzimuth, chosenElevation);
    // If a flat-angle shot clipped the net far short of the clicked court spot, raise arc automatically
    if (pass.err > 2.2 && chosenElevation < 0.72) {
      const liftedEl = 0.76;
      const liftedPass = solveBestPower(baseAzimuth, liftedEl);
      if (liftedPass.err + 0.5 < pass.err) {
        chosenElevation = liftedEl;
        pass = liftedPass;
      }
    }

    let solvedAzimuth = baseAzimuth;
    // Compensate lateral Magnus sidespin (or SOUTHAF wind-preview drift)
    if (Math.abs(this.sidespin) > 0.02 || includeWind) {
      const simAz = Math.atan2(pass.end.x - origin.x, -(pass.end.z - origin.z));
      const azDrift = simAz - baseAzimuth;
      solvedAzimuth = baseAzimuth - azDrift;
      pass = solveBestPower(solvedAzimuth, chosenElevation);
    }

    this.azimuth = solvedAzimuth;
    this.elevation = chosenElevation;
    this.power = Number(pass.power.toFixed(3));

    if (this.scene.director.getActivePreset() === "SHOULDER_LOB") {
      this.scene.director.setShoulderLob(
        new THREE.Vector3(base.x, 0, base.z),
        this.azimuth,
      );
    }

    this.audio.playCrtBeep(660, 0.035);
    this.renderHud();
    this.refreshAimPreview();
  }

  public getDraftLobCommand(): LobCommand | null {
    if (!this.yourRole || this.yourRole === "GAMESTAT") return null;
    const base = FACTION_BASELINES[this.yourRole];
    return {
      shooterFactionId: this.yourRole,
      origin: { x: base.x, y: 1.5, z: base.z },
      azimuth: this.azimuth,
      elevation: this.elevation,
      power: this.power,
      topspin: this.topspin,
      sidespin: this.sidespin,
      warhead: this.warhead,
    };
  }

  /** Swaps the aiming hint for a warning when the power is past the line. */
  private refreshFootFaultWarning(): void {
    const el = this.hudRoot.querySelector<HTMLElement>("#aim-hint");
    if (!el) return;
    const over = this.power >= FOOT_FAULT_POWER;
    el.classList.toggle("over-line", over);
    el.textContent = over
      ? this.themeStore.t("foot_fault_warning")
      : (el.dataset.hint ?? "");
  }

  public refreshAimPreview(): void {
    this.refreshFootFaultWarning();
    if (
      !this.latestState ||
      !this.yourRole ||
      this.yourRole === "GAMESTAT" ||
      this.latestState.phase !== "LOB_INPUT"
    ) {
      if (this.latestState) {
        this.scene.updateAimPreview(null, this.latestState, {}, false);
      }
      return;
    }

    const cmd = this.getDraftLobCommand();
    const myFaction = this.latestState.factions[this.yourRole];
    // SOUTHAF Dorm Grudge perk gets wind-compensated preview when rival is locked
    const includeWind =
      this.yourRole === "faction_06" && myFaction.rivalFactionId !== null;

    this.scene.updateAimPreview(
      cmd,
      this.latestState,
      this.buildPreviewModifiers(this.latestState, this.yourRole),
      includeWind,
    );
  }

  /** Renders 3D raycast hover tooltip for clothing targets on the court. */
  public showTargetTooltip(
    target: CourtTargetState | null,
    clientX: number,
    clientY: number,
  ): void {
    if (!target) {
      if (this.tooltipEl) {
        this.tooltipEl.style.display = "none";
      }
      return;
    }

    if (!this.tooltipEl) {
      this.tooltipEl = document.createElement("div");
      this.tooltipEl.className = "target-tooltip";
      this.tooltipEl.id = "target-tooltip";
      this.overlayLayer.appendChild(this.tooltipEl);
    }

    const theme = this.themeStore.config;
    const tMeta = theme.terminology.targetTypes[target.type];
    const owner = theme.factions[target.ownerId];
    const hpPct = Math.max(0, Math.min(100, Math.round((target.hp / Math.max(1, target.maxHp)) * 100)));

    this.tooltipEl.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:4px;">
        <strong style="color:#fef9c3;font-size:12px;">${esc(tMeta.label)}</strong>
        <span class="badge" style="padding:1px 6px;font-size:10px;">${esc(tMeta.code)}</span>
      </div>
      <div style="display:flex;align-items:center;gap:6px;margin-bottom:4px;font-size:10px;">
        <span class="swatch" style="background:${owner.palette.primary}"></span>
        <strong>${esc(owner.code)}</strong>
        <span style="opacity:0.8;">(${esc(owner.displayName)})</span>
      </div>
      <div class="target-hp-track">
        <div class="target-hp-fill" style="width:${target.intact ? hpPct : 0}%"></div>
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center;font-size:10px;margin-bottom:4px;">
        <span style="color:${target.intact ? "#86efac" : "#f87171"};font-weight:700;">
          ${target.intact ? `HP: ${target.hp} / ${target.maxHp}` : `DESTROYED (0 / ${target.maxHp})`}
        </span>
        ${
          target.lingeringFalloutRounds > 0
            ? `<span style="color:#facc15;font-weight:700;">☢ ${target.lingeringFalloutRounds}r</span>`
            : ""
        }
      </div>
      <div style="font-size:10px;color:#94a3b8;line-height:1.35;">${esc(tMeta.description)}</div>
    `;

    const side = this.hudRoot.querySelector<HTMLElement>(".hud-side:not(.closed)");
    const maxX = Math.max(16, window.innerWidth - 252 - (side?.offsetWidth ?? 0));
    const maxY = Math.max(16, window.innerHeight - 135);
    this.tooltipEl.style.left = `${Math.min(maxX, clientX + 16)}px`;
    this.tooltipEl.style.top = `${Math.min(maxY, Math.max(14, clientY - 14))}px`;
    this.tooltipEl.style.borderColor = owner.palette.primary;
    this.tooltipEl.style.display = "block";
  }

  /** Displays Jim Troeltsch Pavilion Radio play-by-play broadcast banner. */
  public showRadioBanner(eventKey: CommentatorEvent, durationMs = 5200): void {
    const line = this.themeStore.pickCommentatorLine(eventKey);
    if (!line) return;

    const comm = this.themeStore.config.sideline.commentator;
    this.scene.spectatorSpeaks("commentating", Math.min(durationMs, 3800));
    if (this.radioTimerId !== null) {
      window.clearTimeout(this.radioTimerId);
      this.radioTimerId = null;
    }
    if (this.radioBannerEl) {
      this.radioBannerEl.remove();
    }

    const el = document.createElement("div");
    el.className = "radio-banner";
    el.id = "radio-banner";
    el.innerHTML = `
      <div class="radio-header">
        <span class="radio-dot"></span>
        <span>🎙️ ${esc(comm.name)} · ${esc(comm.title)}</span>
      </div>
      <div>"${esc(line)}"</div>
    `;
    this.overlayLayer.appendChild(el);
    this.radioBannerEl = el;
    this.audio.playVoiceBlip("TROELTSCH", 4);

    this.radioTimerId = window.setTimeout(() => {
      el.remove();
      if (this.radioBannerEl === el) this.radioBannerEl = null;
      this.radioTimerId = null;
    }, durationMs);
  }

  /** Displays Pemulis (Rules Enforcer) mid-match interjection popup on body shots & disputes. */
  public showPemulisInterjection(
    eventKey: TutorialInterjectionEvent,
    durationMs = 5000,
  ): void {
    const line = this.themeStore.pickTutorialInterjection(eventKey);
    if (line) {
      this.showPemulisPopup(line, durationMs);
    }
  }

  public showPemulisPopup(text: string, durationMs = 5000): void {
    const guide = this.themeStore.config.sideline.tutorialGuide;
    this.scene.spectatorSpeaks("furious", Math.min(durationMs, 3200));
    if (this.pemulisTimerId !== null) {
      window.clearTimeout(this.pemulisTimerId);
      this.pemulisTimerId = null;
    }
    if (this.pemulisPopupEl) {
      this.pemulisPopupEl.remove();
    }

    const el = document.createElement("div");
    el.className = "pemulis-popup";
    el.id = "pemulis-popup";
    el.innerHTML = `
      <div class="pemulis-header">
        <span>📋 ${esc(guide.name)} · ${esc(guide.title)}</span>
        <span style="opacity:0.55;">✕</span>
      </div>
      <div>"${esc(text)}"</div>
    `;
    el.addEventListener("click", () => {
      el.remove();
      if (this.pemulisPopupEl === el) this.pemulisPopupEl = null;
    });
    this.overlayLayer.appendChild(el);
    this.pemulisPopupEl = el;
    this.audio.playVoiceBlip("PEMULIS", 4);

    this.pemulisTimerId = window.setTimeout(() => {
      el.remove();
      if (this.pemulisPopupEl === el) this.pemulisPopupEl = null;
      this.pemulisTimerId = null;
    }, durationMs);
  }

  public showSpeechBubble(
    roleId: SeatRoleId,
    speakerLabel: string,
    text: string,
    durationMs = 3200,
  ): void {
    const el = document.createElement("div");
    el.className = "speech-bubble";
    el.innerHTML = `<span class="speaker-tag">${esc(speakerLabel)}</span>${esc(text)}`;
    this.overlayLayer.appendChild(el);
    this.activeBubbles.push({
      el,
      roleId,
      expiresAt: performance.now() + durationMs,
    });
  }

  public showImpactPopup(evt: ImpactPopupEvent): void {
    const screen = this.scene.projectWorldToScreen(evt.worldPos);
    if (!screen.visible) return;
    const el = document.createElement("div");
    el.className = "impact-popup";
    el.style.left = `${screen.x}px`;
    el.style.top = `${screen.y}px`;
    el.style.color = evt.color;
    el.textContent = evt.text;
    this.overlayLayer.appendChild(el);
    window.setTimeout(() => el.remove(), 1400);
  }

  public showToast(message: string, durationMs = 2600): void {
    const el = document.createElement("div");
    el.className = "toast";
    el.textContent = message;
    document.body.appendChild(el);
    window.setTimeout(() => el.remove(), durationMs);
  }

  private renderHud(): void {
    const state = this.latestState;
    if (!state || state.phase === "LOBBY" || state.phase === "POST_MATCH") {
      this.hudRoot.innerHTML = "";
      return;
    }

    // Preserve any chat draft the user is actively typing
    const existingInput = this.hudRoot.querySelector<HTMLInputElement>("#chat-input");
    const chatDraft = existingInput?.value ?? "";
    const wasChatFocused = document.activeElement === existingInput;

    const theme: ThemeConfig = this.themeStore.config;
    const t = (key: UiKey, vars?: Record<string, string | number>): string =>
      esc(this.themeStore.t(key, vars));
    const codeOf = (fid: FactionId): string => theme.factions[fid].code;
    const truceCapLabel = theme.terminology.truceCapLabel ?? "";
    const ledgerTitle = theme.terminology.ledgerTitle ?? "";
    const windSpeed = Math.hypot(state.wind.x, state.wind.z).toFixed(1);
    const windDeg = Math.round((Math.atan2(state.wind.x, -state.wind.z) * 180) / Math.PI);
    const secsLeft = Math.max(0, Math.ceil((state.phaseEndsAt - Date.now()) / 1000));

    const hazard = state.activeHazardId
      ? this.themeStore.getHazard(state.activeHazardId)
      : null;
    const bulletin = state.activeBulletinId
      ? this.themeStore.getBulletin(state.activeBulletinId)
      : null;

    const tiltClass =
      state.globalTilt >= 80 ? "danger" : state.globalTilt >= 50 ? "warn" : "";

    const scoreboardRows = FACTION_IDS.map((fid) => {
      const f = theme.factions[fid];
      const rt = state.factions[fid];
      const queued = state.queuedLobCounts[fid];
      const queuedTag = queued === null ? "??" : `${queued}`;

      const pills: string[] = [];
      if (rt.ceasefireWith) {
        pills.push(
          `<span class="status-pill truce">🕊️ ${t("pill_truce", { x: codeOf(rt.ceasefireWith) })}</span>`,
        );
      }
      if (rt.rivalFactionId) {
        pills.push(
          `<span class="status-pill rival">🎯 ${t("pill_rival", { x: codeOf(rt.rivalFactionId) })}</span>`,
        );
      }
      if (rt.bunkerMentalityActive) {
        pills.push(`<span class="status-pill bunker">🛡️ ${t("pill_bunker")}</span>`);
      } else if (rt.isNeutral) {
        pills.push(`<span class="status-pill neutral">🏳️ ${t("pill_neutral")}</span>`);
      }
      if (rt.owesFavorTo) {
        pills.push(`<span class="status-pill perk">🤝 ${t("pill_favor", { x: codeOf(rt.owesFavorTo) })}</span>`);
      }
      if (rt.perkActiveThisRound) {
        pills.push(`<span class="status-pill perk">★ ${esc(f.perk.name)}</span>`);
      }

      return `
        <div class="score-card ${fid === this.yourRole ? "is-you" : ""}">
          <div class="score-card-main">
            <span class="swatch" style="background:${f.palette.primary}"></span>
            <span><strong>${esc(f.code)}</strong> (${rt.ballsRemaining}b)</span>
            <span>Q:${queuedTag}</span>
            <span><strong>${rt.strategicScore}</strong> · ${rt.tilt}%</span>
          </div>
          ${pills.length > 0 ? `<div class="status-pills">${pills.join("")}</div>` : ""}
        </div>
      `;
    }).join("");

    const chatRows = state.chatLog
      .slice(-8)
      .map((c) => {
        const sender =
          c.senderRole === "SYSTEM"
            ? "SYS"
            : c.senderRole === "GAMESTAT"
              ? theme.terminology.refereeTitle
              : theme.factions[c.senderRole].code;
        const recipientTag =
          c.recipientRole && c.recipientRole !== "ALL"
            ? ` → ${theme.factions[c.recipientRole].code}`
            : "";
        const formattedText = c.text.startsWith("[BALL TRANSFER] +")
          ? `📦 Transferred ${c.text.replace("[BALL TRANSFER] ", "")} ${theme.terminology.ammoUnitPlural}`
          : c.scrambled
            ? this.themeStore.t("wire_scrambled")
            : c.text;
        return `<div><strong style="color:#4ade80;">${esc(sender)}${esc(recipientTag)}:</strong> ${esc(formattedText)}</div>`;
      })
      .join("");

    const canSkipSolo =
      this.transport?.mode === "LOCAL" &&
      state.phase !== "MELTDOWN";

    const canTradeBalls =
      this.yourRole !== null &&
      this.yourRole !== "GAMESTAT" &&
      (state.phase === "DIPLOMACY" || state.phase === "LOB_INPUT");

    const tradeHtml = canTradeBalls
      ? `
        <div style="font-weight:700;color:#4ade80;margin-top:2px;">${t("trade_title")}</div>
        <div class="hint">${t("trade_hint")}</div>
        <div class="trade-bar">
          <select id="trade-target" aria-label="Trade recipient">
            ${FACTION_IDS.filter((id) => id !== this.yourRole)
              .map(
                (id) =>
                  `<option value="${id}" ${id === this.selectedTradeTarget ? "selected" : ""}>${esc(theme.factions[id].code)}</option>`,
              )
              .join("")}
          </select>
          <select id="trade-amount" aria-label="Ball transfer amount">
            ${[1, 3, 5, 8]
              .map(
                (n) =>
                  `<option value="${n}" ${n === this.selectedTradeAmount ? "selected" : ""}>${n}b</option>`,
              )
              .join("")}
          </select>
          <button class="btn" type="button" id="btn-trade-balls" style="flex:1;padding:4px 8px;font-size:11px;">📦 ${t("trade_button")}</button>
        </div>
      `
      : "";

    const bottomHtml = this.buildBottomControlsHtml(state, theme, truceCapLabel);

    const yieldPct = Math.round(getRoundYield(Math.max(1, state.round)) * 100);
    const alertDots =
      "●".repeat(state.facultyAlert) + "○".repeat(MAX_FACULTY_ALERT - state.facultyAlert);
    const phaseKey = `phase_${state.phase.toLowerCase()}` as UiKey;
    // The arrow is drawn as seen from the default camera, where -Z is up
    const windArrow = `<span class="wind-arrow" style="transform:rotate(${windDeg}deg)">↑</span>`;

    this.hudRoot.innerHTML = `
      <div class="crt-panel hud-top">
        <div class="hud-group">
          <span class="badge">RD ${state.round}/${state.maxRounds}</span>
          <span class="badge warn" id="phase-badge">${t(phaseKey)} · <span id="phase-timer">${secsLeft}s</span></span>
          <span class="badge">${windArrow} ${windSpeed} m/s</span>
          <span class="badge wide-only">❄️ ${state.snowLevel}%</span>
          ${state.nuclearWinterRoundsLeft > 0 ? `<span class="badge danger">☢ ${t("nuclear_winter_label")}</span>` : ""}
          <span class="badge wide-only" title="${t("yield_help")}">${t("yield_label", { n: yieldPct })}${state.doubleYieldActive ? " ×2" : ""}</span>
          <span class="badge ${state.facultyAlert > 1 ? "warn" : ""}" title="${t("faculty_help")}">👣 ${t("faculty_label")} ${alertDots}</span>
          ${state.whiteBeanieActive ? `<span class="badge" style="background:#fff;color:#0f172a;">🧢 ${esc(truceCapLabel)}</span>` : ""}
        </div>

        <div class="hud-group">
          <div class="tilt-bar-wrap">
            <span class="badge ${tiltClass}">${esc(theme.terminology.tiltMeterLabel)} ${state.globalTilt}%</span>
            <div class="tilt-track wide-only"><div class="tilt-fill" style="width:${state.globalTilt}%"></div></div>
          </div>
          ${canSkipSolo ? `<button class="btn active" id="btn-skip-phase">${state.phase === "LOB_INPUT" ? `🚀 ${t("launch_now")}` : `⏭ ${t("next_phase")}`}</button>` : ""}
          <button class="btn ghost" id="btn-dorm-hud" title="${esc(theme.meta.promoBoardTitle)}">📌 ¹⁴</button>
          <button class="btn ghost" id="btn-mute" aria-label="Sound">${this.audio.isMuted() ? "🔇" : "🔊"}</button>
          <button class="btn ghost" id="btn-rules" aria-label="Rules">?</button>
          <button class="btn ghost" id="btn-cam-reset" title="Reset Overview Camera">🎥</button>
          <button class="btn ghost" id="btn-side" aria-expanded="${this.sideOpen}" title="${esc(ledgerTitle)}">☰</button>
        </div>
      </div>

      ${state.phase === "AUDIT" ? this.buildRecapHtml(state) : ""}
      ${
        state.phase !== "AUDIT" && state.phase !== "MELTDOWN" && state.phase !== "DISPUTE" && (hazard || bulletin)
          ? `<div class="crt-panel hud-ticker ${state.phase === "BRIEFING" ? "fresh" : ""}">
              ${hazard ? `<div><strong style="color:#facc15;">⚠ ${esc(hazard.title)}</strong> ${esc(hazard.effectSummary)}</div>` : ""}
              ${bulletin ? `<div><strong style="color:#4ade80;">📺 ${esc(bulletin.headline)}</strong> ${esc(bulletin.effectSummary)}</div>` : ""}
            </div>`
          : ""
      }
      ${this.pickerOpen ? this.buildPickerHtml(state) : ""}

      <div class="crt-panel hud-side ${this.sideOpen && !this.pickerOpen && state.phase !== "DISPUTE" ? "" : "closed"}">
        <div style="font-weight:700;color:#4ade80;display:flex;justify-content:space-between;">
          <span>${esc(ledgerTitle)}</span>
          <span>${esc(state.roomCode)}</span>
        </div>
        <div class="hint" title="${t("score_help")}">${t("score_label")} · ${esc(theme.terminology.tiltMeterLabel)}</div>
        ${scoreboardRows}
        ${tradeHtml}
        <div style="font-weight:700;color:#4ade80;margin-top:4px;">${t("wire_title")}</div>
        <div class="chat-box">${chatRows || `<span style="opacity:0.6;">${t("wire_empty")}</span>`}</div>
        <form class="chat-form" id="chat-form">
          <select id="chat-target">
            <option value="ALL" ${this.selectedChatTarget === "ALL" ? "selected" : ""}>ALL</option>
            ${FACTION_IDS.filter((id) => id !== this.yourRole)
              .map(
                (id) =>
                  `<option value="${id}" ${this.selectedChatTarget === id ? "selected" : ""}>${esc(theme.factions[id].code)}</option>`,
              )
              .join("")}
          </select>
          <input id="chat-input" placeholder="${t("chat_placeholder")}" maxlength="160" />
          <button class="btn" type="submit">Send</button>
        </form>
      </div>

      <div class="crt-panel hud-bottom ${state.phase === "DISPUTE" ? "closed" : ""}">
        ${bottomHtml}
      </div>
    `;

    const restoredInput = this.hudRoot.querySelector<HTMLInputElement>("#chat-input");
    if (restoredInput && chatDraft) {
      restoredInput.value = chatDraft;
      if (wasChatFocused) restoredInput.focus();
    }

    this.wireHudEvents(state);
    this.measureInsets();
  }

  /** Tells the camera how much of the screen the panels cover. */
  private measureInsets(): void {
    requestAnimationFrame(() => {
      const top = this.hudRoot.querySelector(".hud-top")?.getBoundingClientRect().bottom ?? 0;
      const low =
        document.querySelector(".dispute-sheet") ?? this.hudRoot.querySelector(".hud-bottom");
      const bottom = low ? window.innerHeight - low.getBoundingClientRect().top : 0;
      const side = this.hudRoot.querySelector<HTMLElement>(".hud-side:not(.closed)");
      // The shot has empty snow at its edges, so the side panel needs only half its width
      const right = side && window.innerWidth >= 1000 ? side.offsetWidth * 0.5 : 0;
      this.scene.director.setInsets(top, right, bottom, 0);
    });
  }

  public setCoachDistance(meters: number): void {
    const el = this.hudRoot.querySelector("#coach-distance");
    if (el) el.textContent = `${meters}m`;
  }

  /** Who hit whom this round, and how it moved your standing. */
  private buildRecapHtml(state: PublicMatchState): string {
    const theme = this.themeStore.config;
    const recap = buildRoundRecap(state);
    const tag = (fid: FactionId): string =>
      `<b style="color:${theme.factions[fid].palette.accent};border-bottom:2px solid ${theme.factions[fid].palette.primary}">${esc(theme.factions[fid].code)}</b>`;
    // Lines come from the theme with {x}/{y} slots; fill those with colored tags
    const line = (attacker: FactionId, victim: FactionId, n: number): string =>
      esc(this.themeStore.config.ui.recap_hit)
        .replace("{x}", tag(attacker))
        .replace("{y}", tag(victim))
        .replace("{n}", `<b>${n}</b>`);

    const me = this.yourRole;
    const mine = (e: { attacker: FactionId; victim: FactionId }): boolean =>
      e.attacker === me || e.victim === me;
    const rows = recap.exchanges
      .filter((e) => e.attacker !== e.victim)
      .sort((a, b) => Number(mine(b)) - Number(mine(a)))
      .slice(0, 7)
      .map((e) => {
        const notes = [
          e.destroyed > 0 ? this.themeStore.t("recap_destroyed", { n: e.destroyed }) : "",
          e.bodyShots > 0 ? this.themeStore.t("recap_body_shot") : "",
        ].filter(Boolean);
        return `<li class="${mine(e) ? "mine" : ""}">${line(e.attacker, e.victim, e.damage)}${notes.length ? ` <em>${esc(notes.join(", "))}</em>` : ""}</li>`;
      })
      .join("");

    const delta = (v: number): string =>
      `<span style="color:${v >= 0 ? "#86efac" : "#fca5a5"}">${v >= 0 ? "+" : ""}${v}</span>`;
    const scores = [...FACTION_IDS]
      .sort((a, b) => state.factions[b].strategicScore - state.factions[a].strategicScore)
      .map((f) => `<span>${tag(f)} ${state.factions[f].strategicScore} ${delta(recap.scoreDelta[f])}</span>`)
      .join("");
    const yours =
      me && me !== "GAMESTAT"
        ? `<div class="hint">${esc(this.themeStore.t("recap_your_lobs", { n: recap.lobsBy[me].onTarget, m: recap.lobsBy[me].thrown }))}</div>`
        : "";

    return `
      <div class="crt-panel hud-recap">
        <strong>${esc(this.themeStore.t("recap_title", { n: state.round }))}</strong>
        ${yours}
        ${rows ? `<ul>${rows}</ul>` : `<p>${esc(this.themeStore.t("recap_empty"))}</p>`}
        <div class="recap-scores">${scores}</div>
      </div>
    `;
  }

  private buildPickerHtml(state: PublicMatchState): string {
    if (!this.yourRole || this.yourRole === "GAMESTAT") return "";
    const theme = this.themeStore.config;
    const left = state.factions[this.yourRole].disputeFilingsLeft;
    const options = getFileableDisputes(state, this.yourRole);
    const rows = options
      .slice(0, 5)
      .map((o) => {
        const card = this.themeStore.getDispute(o.cardId);
        const why = o.against
          ? this.themeStore.t("picker_against", { x: theme.factions[o.against].code, n: o.damageAtStake })
          : this.themeStore.t("picker_weather");
        return `<button class="faction-card" data-file-card="${o.cardId}" data-file-ref="${esc(o.referenceLobId ?? "")}">
          <strong>${esc(card.title)}</strong><br /><span class="hint">${esc(why)}</span>
        </button>`;
      })
      .join("");
    const empty = this.themeStore.t(left > 0 ? "picker_empty" : "picker_no_filings");
    return `
      <div class="crt-panel hud-picker" id="dispute-picker">
        <div class="dispute-head">
          <strong>${esc(this.themeStore.t("picker_title"))}</strong>
          <span class="hint">${esc(this.themeStore.t("picker_filings", { n: left }))}</span>
        </div>
        ${rows || `<p>${esc(empty)}</p>`}
      </div>
    `;
  }

  private buildBottomControlsHtml(
    state: PublicMatchState,
    theme: ThemeConfig,
    truceCapLabel: string,
  ): string {
    if (state.phase === "MELTDOWN") {
      const dist = state.meltdown?.deLintDistance ?? 100;
      return `
        <div class="hud-group">
          <span class="badge danger">💥 ${esc(theme.terminology.meltdownLabel)}</span>
          <span>${esc(this.themeStore.t("meltdown_hint"))}</span>
        </div>
        <span class="badge warn">🚨 ${esc(theme.sideline.facultyThreat.name)} <span id="coach-distance">${dist}m</span></span>
      `;
    }

    if (this.yourRole === "GAMESTAT") {
      return `
        <div class="hud-group">
          <span class="badge">🖥️ ${esc(theme.terminology.refereeTitle)} CONSOLE (${esc(theme.sideline.gamestat.name)})</span>
          <button class="btn ${state.whiteBeanieActive ? "active" : ""}" id="btn-white-beanie">
            🧢 ${state.whiteBeanieActive ? `Remove ${esc(truceCapLabel)}` : `Put On ${esc(truceCapLabel)}`}
          </button>
        </div>
        <span style="font-size:11px;opacity:0.85;">Keep ${esc(theme.terminology.tiltMeterLabel)} below 100% until Round 8!</span>
      `;
    }

    if (!this.yourRole) return `<span>${esc(this.themeStore.t("spectating"))}</span>`;

    const myTheme = theme.factions[this.yourRole];
    const myRt = state.factions[this.yourRole];
    const isLobPhase = state.phase === "LOB_INPUT";
    const isDiplomacy = state.phase === "DIPLOMACY";
    const isShoulder = this.scene.director.getActivePreset() === "SHOULDER_LOB";

    const targetOptions = FACTION_IDS.filter((id) => id !== this.yourRole)
      .map(
        (id) =>
          `<option value="${id}" ${id === this.selectedPerkTarget ? "selected" : ""}>${esc(theme.factions[id].code)}</option>`,
      )
      .join("");

    const myStatusBadges: string[] = [];
    if (myRt.ceasefireWith) {
      myStatusBadges.push(
        `<span class="badge" style="background:#f8fafc;color:#0f172a;">🕊️ ${esc(this.themeStore.t("pill_truce", { x: theme.factions[myRt.ceasefireWith].code }))}</span>`,
      );
    }
    if (myRt.rivalFactionId) {
      myStatusBadges.push(
        `<span class="badge warn">🎯 ${esc(this.themeStore.t("pill_rival", { x: theme.factions[myRt.rivalFactionId].code }))}</span>`,
      );
    }

    const windSolved = this.yourRole === "faction_06" && myRt.rivalFactionId !== null;
    const aimHint = this.themeStore.t(windSolved ? "wind_solved_hint" : "wind_hint");
    const canFile =
      (isDiplomacy || state.phase === "AUDIT") && this.yourRole !== null;

    return `
      <div class="hud-group">
        <span class="badge" style="border-color:${myTheme.palette.primary};">
          ${esc(myTheme.code)} · ${myRt.ballsRemaining}b (Cap ${myRt.ballsQueuedThisRound}/${myRt.currentLaunchCap})
        </span>
        ${myStatusBadges.join("")}

        ${
          isLobPhase
            ? `
          <div class="hud-group">
            <button class="btn ${this.warhead === "STANDARD_5MT" ? "active" : ""}" data-warhead="STANDARD_5MT">5MT (1b)</button>
            <button class="btn ${this.warhead === "AIRBURST_5MT" ? "active" : ""}" data-warhead="AIRBURST_5MT">Airburst (2b)</button>
            <button class="btn ${this.warhead === "MIRV_SPREAD" ? "active" : ""}" data-warhead="MIRV_SPREAD">MIRV (3b)</button>
          </div>
          <div class="slider-row">
            <label class="slider-field">Arc ${Math.round((this.elevation * 180) / Math.PI)}°
              <input id="sl-elev" type="range" min="0.15" max="1.25" step="0.02" value="${this.elevation}" />
            </label>
            <label class="slider-field">Power ${Math.round(this.power * 100)}%
              <input id="sl-power" class="power" type="range" min="0.12" max="1" step="0.01" value="${this.power}" />
            </label>
            <label class="slider-field">Topspin ${this.topspin.toFixed(1)}
              <input id="sl-topspin" type="range" min="-1" max="1" step="0.1" value="${this.topspin}" />
            </label>
            <label class="slider-field">Sidespin ${this.sidespin.toFixed(1)}
              <input id="sl-sidespin" type="range" min="-1" max="1" step="0.1" value="${this.sidespin}" />
            </label>
          </div>
          <button class="btn active" id="btn-queue-lob">🎾 ${esc(this.themeStore.t("queue_lob"))}</button>
          <button class="btn ghost" id="btn-clear-lobs">${esc(this.themeStore.t("clear_lobs"))}</button>
          <button class="btn ghost" id="btn-cam-shoulder">${isShoulder ? "🗺️ Overview" : "👁️ Shoulder"}</button>
        `
            : `<span style="opacity:0.85;">${esc(this.themeStore.t(isDiplomacy ? "diplomacy_hint" : "wait_hint"))}</span>`
        }
      </div>

      <div class="hud-group">
        ${
          myRt.perkUsesRemaining > 0 && (isDiplomacy || isLobPhase)
            ? `
          <select id="perk-target" style="background:#0f172a;color:#fff;border:1px solid #22c55e;border-radius:4px;padding:4px;font-family:inherit;font-size:11px;">${targetOptions}</select>
          <button class="btn warn" id="btn-use-perk">★ ${esc(myTheme.perk.name)}</button>
        `
            : ""
        }
        ${
          canFile
            ? `<button class="btn warn" id="btn-file-dispute" aria-expanded="${this.pickerOpen}">⚖️ ${esc(this.themeStore.t("file_dispute"))} (${myRt.disputeFilingsLeft})</button>`
            : ""
        }
        <button class="btn danger" id="btn-break-circle">💥 ${esc(theme.terminology.breakButtonLabel)}</button>
      </div>
      ${isLobPhase ? `<span class="hint aim-hint" id="aim-hint" data-hint="${esc(aimHint)}">${esc(aimHint)}</span>` : ""}
    `;
  }

  private wireHudEvents(state: PublicMatchState): void {
    this.hudRoot.querySelector("#btn-mute")?.addEventListener("click", () => {
      this.audio.toggleMute();
      this.renderHud();
    });

    this.hudRoot.querySelector("#btn-rules")?.addEventListener("click", () => {
      this.onOpenTutorial?.();
    });

    this.hudRoot.querySelector("#btn-dorm-hud")?.addEventListener("click", () => {
      this.onOpenDormBoard?.();
    });

    this.hudRoot.querySelector("#btn-cam-reset")?.addEventListener("click", () => {
      this.scene.director.resetOverviewAngle();
      this.renderHud();
    });

    this.hudRoot.querySelector("#btn-cam-shoulder")?.addEventListener("click", () => {
      if (!this.yourRole || this.yourRole === "GAMESTAT") return;
      if (this.scene.director.getActivePreset() === "SHOULDER_LOB") {
        this.scene.director.setOverview();
      } else {
        const base = FACTION_BASELINES[this.yourRole];
        this.scene.director.setShoulderLob(
          new THREE.Vector3(base.x, 0, base.z),
          this.azimuth,
        );
      }
      this.renderHud();
    });

    this.hudRoot.querySelector("#btn-skip-phase")?.addEventListener("click", () => {
      this.audio.playCrtBeep(1040, 0.05);
      this.transport?.skipPhase?.();
    });

    this.hudRoot.querySelector("#btn-white-beanie")?.addEventListener("click", () => {
      this.transport?.send({
        type: "GAMESTAT_TOGGLE_WHITE_BEANIE",
        active: !state.whiteBeanieActive,
      });
    });

    this.hudRoot.querySelectorAll<HTMLButtonElement>("[data-warhead]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const w = btn.dataset.warhead as WarheadType | undefined;
        if (!w) return;
        this.warhead = w;
        this.audio.playCrtBeep(780, 0.04);
        this.renderHud();
        this.refreshAimPreview();
      });
    });

    const bindSlider = (id: string, setter: (v: number) => void, fmt: (v: number) => string) => {
      const el = this.hudRoot.querySelector<HTMLInputElement>(id);
      el?.addEventListener("input", () => {
        const val = Number(el.value);
        setter(val);
        const labelNode = el.parentElement?.childNodes[0];
        if (labelNode && labelNode.nodeType === Node.TEXT_NODE) {
          labelNode.textContent = fmt(val);
        }
        this.refreshAimPreview();
      });
    };
    bindSlider("#sl-elev", (v) => {
      this.elevation = v;
    }, (v) => `Arc ${Math.round((v * 180) / Math.PI)}° `);
    bindSlider("#sl-power", (v) => {
      this.power = v;
    }, (v) => `Power ${Math.round(v * 100)}% `);
    bindSlider("#sl-topspin", (v) => {
      this.topspin = v;
    }, (v) => `Topspin ${v.toFixed(1)} `);
    bindSlider("#sl-sidespin", (v) => {
      this.sidespin = v;
    }, (v) => `Sidespin ${v.toFixed(1)} `);

    this.hudRoot.querySelector("#btn-queue-lob")?.addEventListener("click", () => {
      const cmd = this.getDraftLobCommand();
      if (!cmd) return;
      this.audio.playTennisThwack(this.power);
      this.transport?.send({ type: "QUEUE_LOB", lob: cmd });
    });

    this.hudRoot.querySelector("#btn-clear-lobs")?.addEventListener("click", () => {
      this.transport?.send({ type: "CLEAR_QUEUED_LOBS" });
    });

    this.hudRoot
      .querySelector<HTMLSelectElement>("#perk-target")
      ?.addEventListener("change", (e) => {
        this.selectedPerkTarget = (e.target as HTMLSelectElement).value as FactionId;
      });

    this.hudRoot.querySelector("#btn-use-perk")?.addEventListener("click", () => {
      this.audio.playCrtBeep(960, 0.08);
      this.transport?.send({ type: "USE_PERK", targetId: this.selectedPerkTarget });
    });

    this.hudRoot
      .querySelector<HTMLSelectElement>("#trade-target")
      ?.addEventListener("change", (e) => {
        this.selectedTradeTarget = (e.target as HTMLSelectElement).value as FactionId;
      });

    this.hudRoot
      .querySelector<HTMLSelectElement>("#trade-amount")
      ?.addEventListener("change", (e) => {
        this.selectedTradeAmount = Number((e.target as HTMLSelectElement).value) || 3;
      });

    this.hudRoot.querySelector("#btn-trade-balls")?.addEventListener("click", () => {
      this.audio.playCrtBeep(860, 0.06);
      this.transport?.send({
        type: "DIPLOMACY_ACTION",
        action: "TRADE_BALLS",
        targetId: this.selectedTradeTarget,
        ballAmount: this.selectedTradeAmount,
      });
    });

    this.hudRoot.querySelector("#btn-file-dispute")?.addEventListener("click", () => {
      this.pickerOpen = !this.pickerOpen;
      this.audio.playCrtBeep(520, 0.05);
      this.renderHud();
    });

    this.hudRoot.querySelectorAll<HTMLButtonElement>("[data-file-card]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.pickerOpen = false;
        this.transport?.send({
          type: "FILE_DISPUTE",
          cardId: btn.dataset.fileCard as DisputeId,
          referenceLobId: btn.dataset.fileRef || undefined,
        });
      });
    });

    this.hudRoot.querySelector("#btn-side")?.addEventListener("click", () => {
      this.sideOpen = !this.sideOpen;
      this.renderHud();
    });

    this.hudRoot.querySelector("#btn-break-circle")?.addEventListener("click", () => {
      this.transport?.send({ type: "BREAK_MAGIC_CIRCLE" });
    });

    this.hudRoot
      .querySelector<HTMLSelectElement>("#chat-target")
      ?.addEventListener("change", (e) => {
        const val = (e.target as HTMLSelectElement).value;
        this.selectedChatTarget = val === "ALL" ? "ALL" : (val as FactionId);
      });

    this.hudRoot
      .querySelector<HTMLFormElement>("#chat-form")
      ?.addEventListener("submit", (e) => {
        e.preventDefault();
        const input = this.hudRoot.querySelector<HTMLInputElement>("#chat-input");
        const target = this.hudRoot.querySelector<HTMLSelectElement>("#chat-target");
        const text = input?.value.trim();
        if (!text) return;
        const tVal = target?.value;
        this.transport?.send({
          type: "DIPLOMACY_ACTION",
          action: "CHAT",
          text,
          ...(tVal && tVal !== "ALL" ? { targetId: tVal as FactionId } : {}),
        });
        if (input) input.value = "";
      });
  }

  private startUiLoops(): void {
    // Countdown ticker
    this.timerIntervalId = window.setInterval(() => {
      if (!this.latestState) return;
      const el = this.hudRoot.querySelector("#phase-timer");
      if (el) {
        const secs = Math.max(
          0,
          Math.ceil((this.latestState.phaseEndsAt - Date.now()) / 1000),
        );
        el.textContent = `${secs}s`;
      }
    }, 300);

    // 60 Hz speech bubble projection
    const updateBubbles = () => {
      const now = performance.now();
      const alive: ActiveBubble[] = [];
      for (const b of this.activeBubbles) {
        if (now >= b.expiresAt) {
          b.el.remove();
          continue;
        }
        const pos = this.scene.getCharacterHeadScreenPos(b.roleId);
        if (pos && pos.visible) {
          b.el.style.display = "block";
          // Anchored bottom-center; keep the whole bubble clear of the top bar
          const half = b.el.offsetWidth / 2 + 6;
          const x = Math.min(window.innerWidth - half, Math.max(half, pos.x));
          b.el.style.left = `${x}px`;
          b.el.style.top = `${Math.max(b.el.offsetHeight + 62, pos.y)}px`;
        } else {
          b.el.style.display = "none";
        }
        alive.push(b);
      }
      this.activeBubbles = alive;
      this.bubbleRafId = window.requestAnimationFrame(updateBubbles);
    };
    this.bubbleRafId = window.requestAnimationFrame(updateBubbles);
  }

  public dispose(): void {
    if (this.timerIntervalId !== null) window.clearInterval(this.timerIntervalId);
    if (this.bubbleRafId !== null) window.cancelAnimationFrame(this.bubbleRafId);
    if (this.radioTimerId !== null) window.clearTimeout(this.radioTimerId);
    if (this.pemulisTimerId !== null) window.clearTimeout(this.pemulisTimerId);
  }
}
