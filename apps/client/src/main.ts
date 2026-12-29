// apps/client/src/main.ts

import "./styles.css";

import { getTodayDailySeed } from "@shared/engine/awards";
import type { ServerMessage } from "@shared/types/messages";
import type {
  PublicMatchState,
  SeatRoleId,
  VerifiedLobEntry,
} from "@shared/types/state";
import type {
  CommentatorEvent,
  DisputeId,
  FactionBarkEvent,
  TutorialInterjectionEvent,
} from "@shared/types/theme";
import { SynthAudio } from "./audio/SynthAudio";
import { LocalRoom } from "./net/LocalRoom";
import type { MatchTransport } from "./net/MatchTransport";
import { RoomClient } from "./net/RoomClient";
import { CourtScene } from "./scene/CourtScene";
import {
  type AvailableThemeId,
  type ThemeStore,
  loadTheme,
} from "./theme/ThemeLoader";
import { HudController } from "./ui/HudController";
import {
  type TitleStartOptions,
  mountDisputeModal,
  mountDormBoardModal,
  mountOnlineLobbyModal,
  mountPostMatchModal,
  mountTitleModal,
  mountTutorialModal,
} from "./ui/modals";

const TUTORIAL_SEEN_KEY = "eschaton_tutorial_seen_v1";

class EschatonApp {
  private readonly viewportEl: HTMLElement;
  private readonly overlayEl: HTMLElement;
  private readonly hudEl: HTMLElement;
  private readonly modalEl: HTMLElement;
  private readonly crackEl: HTMLElement;

  private readonly audio = new SynthAudio();
  private themeStore!: ThemeStore;
  private scene!: CourtScene;
  private hud!: HudController;

  private transport: MatchTransport | null = null;
  private unsubscribeNet: (() => void) | null = null;
  private keysDown = new Set<string>();
  private meltdownInputTimer: number | null = null;
  private radioDelayTimer: number | null = null;

  // Online Lobby tracking
  private inOnlineLobby = false;
  private onlineLobbyRoomCode = "";
  private pendingInitialOnlineRole: SeatRoleId | null = null;

  constructor() {
    this.viewportEl = document.getElementById("viewport")!;
    this.overlayEl = document.getElementById("overlay-layer")!;
    this.hudEl = document.getElementById("hud-root")!;
    this.modalEl = document.getElementById("modal-root")!;
    this.crackEl = document.getElementById("meltdown-crack")!;

    window.addEventListener("keydown", (e) => this.keysDown.add(e.key.toLowerCase()));
    window.addEventListener("keyup", (e) => this.keysDown.delete(e.key.toLowerCase()));
  }

  public async init(themeId?: AvailableThemeId): Promise<void> {
    this.themeStore = await loadTheme(themeId);
    document.title = this.themeStore.config.meta.gameTitle;

    this.scene = new CourtScene(this.viewportEl, this.themeStore.config, this.audio);
    this.hud = new HudController(
      this.hudEl,
      this.overlayEl,
      this.crackEl,
      this.themeStore,
      this.scene,
      this.audio,
    );

    this.scene.onCourtClick = (pt) => {
      const state = this.transport?.getLatestState();
      if (state?.phase === "MELTDOWN") {
        this.audio.playTennisThwack(0.8);
        this.transport?.send({
          type: "MELTDOWN_INPUT",
          moveX: this.readAxisX(),
          moveZ: this.readAxisZ(),
          throwAt: [pt.x, 1.1, pt.z],
        });
      } else {
        this.hud.aimAtWorldPoint(pt);
      }
    };

    this.scene.onTargetHover = (target, cx, cy) => {
      this.hud.showTargetTooltip(target, cx, cy);
    };
    this.scene.onImpactPopup = (evt) => this.hud.showImpactPopup(evt);
    this.hud.onOpenTutorial = () => this.openTutorial();
    this.hud.onOpenDormBoard = () => this.openDormBoard(false);

    this.showTitle();
  }

  private showTitle(): void {
    this.stopCurrentMatch();
    this.scene.resetCharacterPositions();
    this.scene.director.resetOverviewAngle();
    this.hud.clearHud();

    mountTitleModal(this.modalEl, this.themeStore.config, {
      onStart: (opts) => this.startMatch(opts),
      onOpenDormBoard: () => this.openDormBoard(true),
      onSwitchTheme: (nextTheme) => {
        const url = new URL(window.location.href);
        url.searchParams.set("theme", nextTheme);
        window.location.href = url.toString();
      },
    });
  }

  private openDormBoard(returnToTitle: boolean): void {
    mountDormBoardModal(this.modalEl, this.themeStore.config, () => {
      if (returnToTitle) this.showTitle();
    });
  }

  private openTutorial(): void {
    mountTutorialModal(this.modalEl, this.themeStore.config, () => {
      try {
        localStorage.setItem(TUTORIAL_SEEN_KEY, "1");
      } catch {
        // Ignore private browsing storage restrictions
      }
    });
  }

  private maybeShowFirstTimeTutorial(): void {
    let seen = false;
    try {
      seen = localStorage.getItem(TUTORIAL_SEEN_KEY) === "1";
    } catch {
      seen = false;
    }
    if (!seen) {
      this.openTutorial();
    }
  }

  private renderOnlineLobby(
    state: PublicMatchState | null,
    yourRole: SeatRoleId | null,
    isHost: boolean,
  ): void {
    mountOnlineLobbyModal(
      this.modalEl,
      this.themeStore.config,
      this.onlineLobbyRoomCode,
      state,
      yourRole,
      isHost,
      {
        onSelectRole: (roleId) => {
          this.audio.playCrtBeep(720, 0.05);
          this.pendingInitialOnlineRole = null;
          this.transport?.send({ type: "SELECT_ROLE", roleId });
        },
        onToggleReady: (ready) => {
          this.audio.playCrtBeep(ready ? 920 : 540, 0.06);
          this.transport?.send({ type: "SET_READY", ready });
        },
        onStartMatch: () => {
          this.audio.playCrtBeep(1080, 0.08);
          this.transport?.send({ type: "START_MATCH", botFill: true });
        },
        onLeaveLobby: () => {
          this.showTitle();
        },
      },
    );
  }

  private startMatch(opts: TitleStartOptions): void {
    this.audio.unlock();
    this.stopCurrentMatch();
    this.scene.resetCharacterPositions();
    this.scene.director.resetOverviewAngle();

    if (opts.mode === "ONLINE") {
      const roomCode = (opts.roomCode ?? "").trim().toUpperCase() || this.themeStore.t("default_room_code");
      this.inOnlineLobby = true;
      this.onlineLobbyRoomCode = roomCode;
      this.pendingInitialOnlineRole = opts.roleId;

      const online = new RoomClient();
      this.transport = online;
      this.hud.bindMatch(online);
      this.unsubscribeNet = online.onMessage((msg) => this.handleServerMessage(msg));
      this.renderOnlineLobby(null, null, false);
      online.connect(roomCode, opts.playerName);
      return;
    }

    const isDaily = opts.mode === "DAILY";
    const seed = isDaily
      ? getTodayDailySeed()
      : `SOLO-${Date.now().toString(36).toUpperCase()}`;
    const roomCode = isDaily ? "DAILY" : "SOLO";
    const local = new LocalRoom(
      roomCode,
      seed,
      opts.roleId,
      opts.playerName,
      this.themeStore.config,
    );
    this.transport = local;
    this.hud.bindMatch(local);
    this.unsubscribeNet = local.onMessage((msg) => this.handleServerMessage(msg));
    local.startImmediately();
    this.maybeShowFirstTimeTutorial();
  }

  private handleServerMessage(msg: ServerMessage): void {
    const state = this.transport?.getLatestState() ?? null;
    const yourRole = this.transport?.getYourRole() ?? null;
    const isHost = this.transport?.getIsHost() ?? false;

    switch (msg.type) {
      case "STATE_SNAPSHOT":
        this.scene.syncState(msg.state, msg.yourRole);
        this.hud.updateState(msg.state, msg.yourRole);

        if (msg.state.phase === "LOBBY") {
          this.inOnlineLobby = true;
          // Auto-select the player's chosen Title role on initial join if unclaimed
          if (
            msg.yourRole !== null &&
            this.pendingInitialOnlineRole !== null &&
            this.pendingInitialOnlineRole !== msg.yourRole
          ) {
            const desiredRole = this.pendingInitialOnlineRole;
            this.pendingInitialOnlineRole = null;
            const desiredSeat = msg.state.seats[desiredRole];
            if (desiredSeat.isBot || desiredSeat.sessionId === null) {
              this.transport?.send({ type: "SELECT_ROLE", roleId: desiredRole });
            }
          } else if (msg.yourRole !== null) {
            this.pendingInitialOnlineRole = null;
          }
          this.renderOnlineLobby(msg.state, msg.yourRole, msg.isHost);
          break;
        }

        if (this.inOnlineLobby) {
          this.inOnlineLobby = false;
          this.modalEl.innerHTML = "";
          this.maybeShowFirstTimeTutorial();
        }

        if (msg.state.phase === "DISPUTE" && msg.state.activeDispute) {
          this.scene.director.focusCourtroomScrum();
          mountDisputeModal(
            this.modalEl,
            this.themeStore.config,
            msg.state,
            msg.state.activeDispute,
            msg.yourRole,
            (ruling) => {
              this.audio.playCrtBeep(520, 0.08);
              this.transport?.send({ type: "CAST_DISPUTE_VOTE", ruling });
            },
          );
        }
        break;

      case "PHASE_CHANGED":
        this.stopMeltdownLoop();
        if (this.inOnlineLobby && msg.phase !== "LOBBY") {
          this.inOnlineLobby = false;
          this.modalEl.innerHTML = "";
          this.maybeShowFirstTimeTutorial();
        }
        if (msg.phase === "BRIEFING") {
          this.scene.director.setOverview();
          this.audio.playCrtBeep(740, 0.06);
          if (msg.hazardId === "hazard_faculty_footsteps") {
            const warn = this.themeStore.pickFacultyWarning("approaching");
            if (warn) this.hud.showToast(`🚨 ${warn}`);
          }
        } else if (msg.phase === "LOB_INPUT" || msg.phase === "AUDIT") {
          this.scene.director.setOverview();
        } else if (msg.phase === "MELTDOWN") {
          this.modalEl.innerHTML = "";
          this.audio.playGlassCrack();
          this.scene.director.addShake(0.95);
          this.hud.showRadioBanner("meltdown");
          this.startMeltdownLoop();
        }
        break;

      case "LOB_RESOLUTION":
        this.scene.playVerifiedLobs(msg.entries, msg.cameraCue.focusLobId);
        this.triggerSalvoCommentary(msg.entries);
        break;

      case "DISPUTE_OPENED":
        this.triggerDisputeInterjection(msg.cardId);
        break;

      case "CHARACTER_BARK":
        this.handleCharacterBark(msg.speakerRole, msg.eventKey, state);
        break;

      case "CHAT_MESSAGE":
        if (state) {
          this.hud.updateState(state, yourRole);
        }
        break;

      case "DISPUTE_RESOLVED":
        this.modalEl.innerHTML = "";
        this.scene.director.setOverview();
        if (msg.cardId === "dispute_white_beanie" && msg.ruling === "B") {
          this.hud.showRadioBanner("betrayal");
        }
        {
          const card = this.themeStore.getDispute(msg.cardId);
          const ruling = msg.ruling === "A" ? card.rulingA : card.rulingB;
          this.hud.showToast(this.themeStore.t("dispute_ruled", { x: ruling.verdictText }), 5200);
        }
        break;

      case "MELTDOWN_TICK":
        this.scene.updateMeltdownEntities(msg.positions, msg.balls, yourRole);
        this.hud.setCoachDistance(msg.deLintDistance);
        break;

      case "MATCH_ENDED":
        this.stopMeltdownLoop();
        if (msg.endingId === "faculty_shutdown") {
          this.audio.playCoachWhistle();
          this.hud.showRadioBanner("faculty_shutdown");
        }
        if (state && this.transport) {
          const finalState: PublicMatchState = {
            ...state,
            endingId: msg.endingId,
            winnerFactionId: msg.winnerFactionId,
            finalScores: msg.finalScores,
          };
          mountPostMatchModal(
            this.modalEl,
            this.themeStore.config,
            finalState,
            this.transport.getStats(),
            yourRole,
            () => this.showTitle(),
            () => this.openDormBoard(false),
          );
        } else {
          void isHost;
        }
        break;

      case "ERROR":
        this.hud.showToast(
          msg.code === "NO_FILINGS"
            ? this.themeStore.t("error_no_filings")
            : msg.code === "NO_GROUNDS"
              ? this.themeStore.t("error_no_grounds")
              : `⚠ ${msg.message}`,
        );
        break;

      default:
        break;
    }
  }

  private triggerSalvoCommentary(entries: readonly VerifiedLobEntry[]): void {
    if (entries.length === 0) return;

    const hasBodyShot = entries.some((e) => e.result.bodyShot !== null);
    const hasBetrayal = entries.some((e) =>
      e.result.disputeTriggers.includes("dispute_white_beanie"),
    );
    const hasDirectHit = entries.some((e) =>
      e.result.allTargetHits.some((h) => h.classification === "DIRECT"),
    );
    const totalHits = entries.reduce(
      (sum, e) => sum + e.result.allTargetHits.length,
      0,
    );

    let radioEvent: CommentatorEvent | null = null;
    if (hasBodyShot) {
      radioEvent = "body_shot";
    } else if (hasBetrayal) {
      radioEvent = "betrayal";
    } else if (hasDirectHit) {
      radioEvent = "direct_hit";
    } else if (totalHits === 0) {
      radioEvent = "airball";
    }

    if (this.radioDelayTimer !== null) {
      window.clearTimeout(this.radioDelayTimer);
      this.radioDelayTimer = null;
    }
    if (radioEvent) {
      const evt = radioEvent;
      this.radioDelayTimer = window.setTimeout(() => {
        this.radioDelayTimer = null;
        this.hud.showRadioBanner(evt);
        if (hasBodyShot) {
          this.hud.showPemulisInterjection("body_shot");
        }
      }, 950);
    }
  }

  private triggerDisputeInterjection(cardId: DisputeId): void {
    // Only the arguments he actually has a line for; the card carries the rest
    const quips: Partial<Record<DisputeId, TutorialInterjectionEvent>> = {
      dispute_snow_winter: "map_territory_violation",
      dispute_foot_fault: "foot_fault",
    };
    const key = quips[cardId];
    if (key) this.hud.showPemulisInterjection(key);
  }

  private handleCharacterBark(
    speakerRole: SeatRoleId | "PEMULIS" | "TROELTSCH" | "DELINT",
    eventKey: string,
    state: PublicMatchState | null,
  ): void {
    if (speakerRole === "GAMESTAT") {
      const text = this.themeStore.pickGamestatBark(
        eventKey as "round_open" | "meltdown_panic" | "white_beanie_on",
      );
      this.audio.playVoiceBlip("GAMESTAT", 3);
      this.hud.showSpeechBubble(
        "GAMESTAT",
        this.themeStore.config.sideline.gamestat.name,
        text,
      );
      this.scene.triggerCharacterReaction("GAMESTAT", state?.globalTilt ?? 30);
    } else if (speakerRole === "PEMULIS") {
      this.hud.showPemulisInterjection(eventKey as TutorialInterjectionEvent);
    } else if (speakerRole === "TROELTSCH") {
      this.hud.showRadioBanner(eventKey as CommentatorEvent);
    } else if (speakerRole === "DELINT") {
      const warn = this.themeStore.pickFacultyWarning(
        eventKey === "shutdown" ? "shutdown" : "approaching",
      );
      if (warn) this.hud.showToast(`🚨 ${warn}`);
    } else {
      const faction = this.themeStore.getFaction(speakerRole);
      const text = this.themeStore.pickFactionBark(
        speakerRole,
        eventKey as FactionBarkEvent,
      );
      this.audio.playVoiceBlip(speakerRole, 3);
      this.hud.showSpeechBubble(speakerRole, `${faction.code} · ${faction.leaderName}`, text);
      this.scene.triggerCharacterReaction(
        speakerRole,
        state?.factions[speakerRole].tilt ?? 30,
      );
    }
  }

  private readAxisX(): number {
    return (
      (this.keysDown.has("d") || this.keysDown.has("arrowright") ? 1 : 0) -
      (this.keysDown.has("a") || this.keysDown.has("arrowleft") ? 1 : 0)
    );
  }

  private readAxisZ(): number {
    return (
      (this.keysDown.has("s") || this.keysDown.has("arrowdown") ? 1 : 0) -
      (this.keysDown.has("w") || this.keysDown.has("arrowup") ? 1 : 0)
    );
  }

  private startMeltdownLoop(): void {
    this.stopMeltdownLoop();
    this.meltdownInputTimer = window.setInterval(() => {
      this.transport?.send({
        type: "MELTDOWN_INPUT",
        moveX: this.readAxisX(),
        moveZ: this.readAxisZ(),
      });
    }, 80);
  }

  private stopMeltdownLoop(): void {
    if (this.meltdownInputTimer !== null) {
      window.clearInterval(this.meltdownInputTimer);
      this.meltdownInputTimer = null;
    }
  }

  private stopCurrentMatch(): void {
    this.stopMeltdownLoop();
    this.inOnlineLobby = false;
    this.pendingInitialOnlineRole = null;
    if (this.radioDelayTimer !== null) {
      window.clearTimeout(this.radioDelayTimer);
      this.radioDelayTimer = null;
    }
    if (this.unsubscribeNet) {
      this.unsubscribeNet();
      this.unsubscribeNet = null;
    }
    if (this.transport) {
      this.transport.disconnect();
      this.transport = null;
    }
  }
}

const app = new EschatonApp();
app.init().catch((err) => {
  console.error(err);
  const root = document.getElementById("modal-root");
  if (root) root.textContent = `Boot error: ${String(err)}`;
});
