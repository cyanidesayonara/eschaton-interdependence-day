// apps/client/src/ui/modals.ts

import {
  type FootnoteAward,
  type MatchStatsTracker,
  computeFootnoteAwards,
  formatDailyShareCard,
  getTodayDailySeed,
} from "@shared/engine/awards";
import type {
  ActiveDisputeState,
  MatchState,
  PublicMatchState,
  SeatRoleId,
} from "@shared/types/state";
import {
  FACTION_IDS,
  type FactionId,
  type ThemeConfig,
} from "@shared/types/theme";

function esc(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export interface TitleStartOptions {
  readonly mode: "SOLO" | "DAILY" | "ONLINE";
  readonly roleId: SeatRoleId;
  readonly playerName: string;
  readonly roomCode?: string;
}

export function mountTitleModal(
  container: HTMLElement,
  theme: ThemeConfig,
  callbacks: {
    onStart: (opts: TitleStartOptions) => void;
    onOpenDormBoard: () => void;
    onSwitchTheme: (nextTheme: "canon" | "original") => void;
  },
): void {
  let selectedRole: SeatRoleId = "faction_01";
  const todaySeed = getTodayDailySeed();
  const todayDate = todaySeed.replace("DAILY-", "");
  const otherTheme = theme.meta.themeId === "canon" ? "original" : "canon";

  const urlRoom =
    typeof window !== "undefined"
      ? (new URLSearchParams(window.location.search).get("room") ?? "")
          .trim()
          .toUpperCase()
          .slice(0, 6)
      : "";
  const defaultRoomCode = urlRoom || "ETA1";

  const cardsHtml = FACTION_IDS.map((fid) => {
    const f = theme.factions[fid];
    return `
      <button class="faction-card ${fid === selectedRole ? "selected" : ""}" data-role="${fid}">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
          <strong style="color:${f.palette.primary};font-size:13px;">${esc(f.code)}</strong>
          <span>${f.startingBalls} balls · Cap ${f.turnLaunchCap}</span>
        </div>
        <div style="font-weight:700;margin-bottom:3px;">${esc(f.leaderName)}</div>
        <div style="opacity:0.8;font-size:10px;margin-bottom:4px;">${esc(f.archetype)}</div>
        <div style="color:#86efac;font-size:10px;">★ ${esc(f.perk.name)}</div>
        <div style="color:#fca5a5;font-size:10px;">⚠ ${esc(f.neurosis.name)}</div>
      </button>
    `;
  }).join("");

  const truceCapLabel = theme.terminology.truceCapLabel ?? "White Beanie";
  const gamestatCard = `
    <button class="faction-card" data-role="GAMESTAT">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
        <strong style="color:${theme.sideline.gamestat.palette.primary};font-size:13px;">${esc(theme.terminology.refereeTitle)}</strong>
        <span>7th Role (Ref)</span>
      </div>
      <div style="font-weight:700;margin-bottom:3px;">${esc(theme.sideline.gamestat.name)}</div>
      <div style="opacity:0.8;font-size:10px;">Adjudicate Disputes, raise the ${esc(truceCapLabel)}, and keep ${esc(theme.terminology.tiltMeterLabel)} under 100% until Round 8.</div>
    </button>
  `;

  container.innerHTML = `
    <div class="modal-backdrop">
      <div class="crt-panel modal-card">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:6px;">
          <span style="font-size:11px;color:#4ade80;">${esc(theme.terminology.terminalTitle)}</span>
          <div style="display:flex;gap:6px;">
            <button class="btn ghost" id="btn-switch-theme">Switch to ${otherTheme === "original" ? "Original IP" : "Canon"} Theme</button>
            <button class="btn warn" id="btn-dorm-board">📌 ${esc(theme.meta.promoBoardTitle)}</button>
          </div>
        </div>
        <h1 style="font-size:24px;color:#ecfdf5;">${esc(theme.meta.gameTitle)}</h1>
        <p style="margin:0 0 12px;color:#94a3b8;font-size:12px;">${esc(theme.meta.subtitle)} · ${esc(theme.meta.dateLabel)}</p>

        <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:8px;">
          <label style="font-size:11px;">Callsign:
            <input id="input-name" value="Cadet" maxlength="18" style="background:#0f172a;color:#fff;border:1px solid #22c55e;border-radius:4px;padding:4px 8px;font-family:inherit;margin-left:4px;" />
          </label>
          <label style="font-size:11px;">Room Code (Online):
            <input id="input-room" value="${esc(defaultRoomCode)}" maxlength="6" style="width:84px;text-transform:uppercase;background:#0f172a;color:#fff;border:1px solid #22c55e;border-radius:4px;padding:4px 8px;font-family:inherit;margin-left:4px;" />
          </label>
        </div>

        <div style="font-size:11px;color:#86efac;margin-top:8px;">SELECT YOUR SUPERPOWER OR ${esc(theme.terminology.refereeTitle)}:</div>
        <div class="faction-grid">${cardsHtml}${gamestatCard}</div>

        <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:14px;">
          <button class="btn active" id="btn-play-solo">🎾 Play Solo Skirmish (vs. 5 Bots)</button>
          <button class="btn warn" id="btn-play-daily">❄️ Daily Seeded Skirmish (${todayDate})</button>
          <button class="btn" id="btn-play-online">🌐 Join / Host Online Room</button>
        </div>

        <p style="margin:14px 0 0;font-size:10px;color:#94a3b8;line-height:1.45;">
          ${esc(theme.meta.disclaimer)}
        </p>
      </div>
    </div>
  `;

  container.querySelectorAll<HTMLButtonElement>(".faction-card").forEach((btn) => {
    btn.addEventListener("click", () => {
      const role = btn.dataset.role as SeatRoleId | undefined;
      if (!role) return;
      selectedRole = role;
      container
        .querySelectorAll(".faction-card")
        .forEach((b) => b.classList.remove("selected"));
      btn.classList.add("selected");
    });
  });

  const getPlayerName = () =>
    (container.querySelector<HTMLInputElement>("#input-name")?.value ?? "Cadet").trim() ||
    "Cadet";
  const getRoomCode = () =>
    (container.querySelector<HTMLInputElement>("#input-room")?.value ?? defaultRoomCode)
      .trim()
      .toUpperCase() || "ETA1";

  container.querySelector("#btn-play-solo")?.addEventListener("click", () => {
    const playerName = getPlayerName();
    container.innerHTML = "";
    callbacks.onStart({
      mode: "SOLO",
      roleId: selectedRole,
      playerName,
    });
  });

  container.querySelector("#btn-play-daily")?.addEventListener("click", () => {
    const playerName = getPlayerName();
    container.innerHTML = "";
    callbacks.onStart({
      mode: "DAILY",
      roleId: selectedRole,
      playerName,
    });
  });

  container.querySelector("#btn-play-online")?.addEventListener("click", () => {
    const playerName = getPlayerName();
    const roomCode = getRoomCode();
    container.innerHTML = "";
    callbacks.onStart({
      mode: "ONLINE",
      roleId: selectedRole,
      playerName,
      roomCode,
    });
  });

  container.querySelector("#btn-dorm-board")?.addEventListener("click", () => {
    callbacks.onOpenDormBoard();
  });

  container.querySelector("#btn-switch-theme")?.addEventListener("click", () => {
    callbacks.onSwitchTheme(otherTheme);
  });
}

export function mountOnlineLobbyModal(
  container: HTMLElement,
  theme: ThemeConfig,
  roomCode: string,
  state: PublicMatchState | null,
  yourRole: SeatRoleId | null,
  isHost: boolean,
  callbacks: {
    onSelectRole: (roleId: SeatRoleId) => void;
    onToggleReady: (ready: boolean) => void;
    onStartMatch: () => void;
    onLeaveLobby: () => void;
  },
): void {
  const allRoles: readonly SeatRoleId[] = [...FACTION_IDS, "GAMESTAT"];
  const activeCode = (state?.roomCode ?? roomCode).toUpperCase();

  let humanCount = 0;
  let readyCount = 0;
  if (state) {
    for (const r of allRoles) {
      const s = state.seats[r];
      if (!s.isBot) {
        humanCount += 1;
        if (s.ready) readyCount += 1;
      }
    }
  }
  const botCount = Math.max(0, 7 - humanCount);
  const mySeat = state && yourRole ? state.seats[yourRole] : null;
  const myReady = mySeat?.ready ?? false;

  const seatCardsHtml = allRoles
    .map((roleId) => {
      const isGamestat = roleId === "GAMESTAT";
      const code = isGamestat
        ? theme.terminology.refereeTitle
        : theme.factions[roleId].code;
      const leader = isGamestat
        ? theme.sideline.gamestat.name
        : theme.factions[roleId].leaderName;
      const primary = isGamestat
        ? theme.sideline.gamestat.palette.primary
        : theme.factions[roleId].palette.primary;
      const metaTag = isGamestat
        ? "7th Seat · Referee"
        : `${theme.factions[roleId].startingBalls}b · Cap ${theme.factions[roleId].turnLaunchCap}`;

      const seat = state?.seats[roleId];
      const isYou = roleId === yourRole;
      const isClaimedHuman = seat ? !seat.isBot && seat.sessionId !== null : false;
      const isHostSeat =
        Boolean(state?.hostSessionId) && seat?.sessionId === state?.hostSessionId;
      const canClaim = Boolean(state) && !isYou && (!isClaimedHuman || !seat?.connected);

      let statusHtml: string;
      if (!state) {
        statusHtml = `<span style="opacity:0.7;">⏳ Syncing seat...</span>`;
      } else if (isClaimedHuman && seat) {
        const connBadge = seat.connected ? "🟢" : "🔌";
        const rdyBadge = seat.ready
          ? `<span style="color:#4ade80;font-weight:800;">✅ READY</span>`
          : `<span style="color:#facc15;">⏳ NOT READY</span>`;
        statusHtml = `
          <div style="display:flex;justify-content:space-between;align-items:center;margin-top:6px;">
            <span>${connBadge} <strong>${esc(seat.displayName)}</strong>${isYou ? " (YOU)" : ""}${isHostSeat ? " 👑" : ""}</span>
            ${rdyBadge}
          </div>
        `;
      } else {
        statusHtml = `
          <div style="display:flex;justify-content:space-between;align-items:center;margin-top:6px;color:#94a3b8;">
            <span>🤖 AI Bot (${esc(leader)})</span>
            <span style="color:#86efac;font-weight:700;">Click to Claim →</span>
          </div>
        `;
      }

      return `
        <button
          type="button"
          class="lobby-seat-card ${isYou ? "is-you" : isClaimedHuman ? "is-human" : ""} ${canClaim ? "can-claim" : ""}"
          data-lobby-role="${roleId}"
          ${canClaim ? "" : "disabled"}
        >
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:3px;">
            <strong style="color:${primary};font-size:13px;">${esc(code)}</strong>
            <span style="font-size:10px;opacity:0.85;">${esc(metaTag)}</span>
          </div>
          <div style="font-size:11px;opacity:0.9;">${esc(leader)}</div>
          ${statusHtml}
        </button>
      `;
    })
    .join("");

  container.innerHTML = `
    <div class="modal-backdrop">
      <div class="crt-panel modal-card" style="max-width:780px;">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:8px;">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <span class="badge">${state ? "🟢 PARTY SERVER CONNECTED" : "⏳ CONNECTING TO ROOM..."}</span>
            <span class="badge warn" style="font-size:13px;">ROOM CODE: <strong id="lobby-room-code">${esc(activeCode)}</strong></span>
            <button class="btn ghost" type="button" id="btn-copy-room-code">📋 Copy Room Code</button>
          </div>
          <button class="btn ghost" type="button" id="btn-lobby-leave">← Leave Lobby</button>
        </div>

        <h2 style="color:#ecfdf5;margin-bottom:4px;">Online Courtroom Lobby — ${esc(theme.meta.gameTitle)}</h2>
        <p style="margin:0 0 10px;font-size:11px;color:#94a3b8;">
          Humans: <strong>${humanCount}/7</strong> · AI Bot Backfill: <strong>${botCount}</strong> · Ready: <strong>${readyCount}/${humanCount}</strong>
          — Share code <strong>${esc(activeCode)}</strong> with another browser tab or friend to join!
        </p>

        <div class="lobby-seat-grid">${seatCardsHtml}</div>

        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-top:14px;">
          <button
            class="btn ${myReady ? "active" : "warn"}"
            type="button"
            id="btn-lobby-ready"
            ${yourRole ? "" : "disabled"}
          >
            ${myReady ? "✅ Ready! (Click to Unready)" : "⏳ Mark Ready"}
          </button>

          ${
            isHost
              ? `<button class="btn active" type="button" id="btn-lobby-start">🚀 Start Match (Backfill ${botCount} Bot${botCount === 1 ? "" : "s"})</button>`
              : `<button class="btn ghost" type="button" id="btn-lobby-start" disabled>⏳ Waiting for Room Host 👑 to Start...</button>`
          }
        </div>
      </div>
    </div>
  `;

  container
    .querySelectorAll<HTMLButtonElement>("[data-lobby-role]")
    .forEach((btn) => {
      btn.addEventListener("click", () => {
        const role = btn.dataset.lobbyRole as SeatRoleId | undefined;
        if (role) callbacks.onSelectRole(role);
      });
    });

  container.querySelector("#btn-copy-room-code")?.addEventListener("click", () => {
    if (navigator.clipboard) {
      void navigator.clipboard.writeText(activeCode);
    }
    const btn = container.querySelector<HTMLButtonElement>("#btn-copy-room-code");
    if (btn) btn.textContent = "✅ Copied!";
  });

  container.querySelector("#btn-lobby-ready")?.addEventListener("click", () => {
    callbacks.onToggleReady(!myReady);
  });

  container.querySelector("#btn-lobby-start")?.addEventListener("click", () => {
    if (isHost) callbacks.onStartMatch();
  });

  container.querySelector("#btn-lobby-leave")?.addEventListener("click", () => {
    container.innerHTML = "";
    callbacks.onLeaveLobby();
  });
}

export function mountTutorialModal(
  container: HTMLElement,
  theme: ThemeConfig,
  onClose: () => void,
): void {
  const guide = theme.sideline.tutorialGuide;
  let stepIdx = 0;

  const renderStep = () => {
    const step = guide.tutorialSteps[stepIdx] ?? guide.tutorialSteps[0];
    if (!step) {
      onClose();
      return;
    }
    const isLast = stepIdx >= guide.tutorialSteps.length - 1;

    container.innerHTML = `
      <div class="modal-backdrop">
        <div class="crt-panel modal-card" style="max-width:540px;">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
            <span class="badge">${esc(guide.name)} — ${esc(guide.title)}</span>
            <span style="font-size:11px;color:#94a3b8;">Step ${step.step} / ${guide.tutorialSteps.length}</span>
          </div>
          <h2 style="color:#fef08a;">${esc(step.title)}</h2>
          <p style="font-size:13px;line-height:1.6;color:#e2e8f0;margin:10px 0 18px;">"${esc(step.text)}"</p>
          <div style="display:flex;justify-content:space-between;gap:8px;">
            <button class="btn ghost" id="tut-skip">Skip Walkthrough</button>
            <div style="display:flex;gap:8px;">
              ${stepIdx > 0 ? `<button class="btn ghost" id="tut-prev">Back</button>` : ""}
              <button class="btn active" id="tut-next">${isLast ? "Step Behind the Baseline!" : "Next →"}</button>
            </div>
          </div>
        </div>
      </div>
    `;

    container.querySelector("#tut-skip")?.addEventListener("click", () => {
      container.innerHTML = "";
      onClose();
    });
    container.querySelector("#tut-prev")?.addEventListener("click", () => {
      stepIdx = Math.max(0, stepIdx - 1);
      renderStep();
    });
    container.querySelector("#tut-next")?.addEventListener("click", () => {
      if (isLast) {
        container.innerHTML = "";
        onClose();
      } else {
        stepIdx += 1;
        renderStep();
      }
    });
  };

  renderStep();
}

export function mountDisputeModal(
  container: HTMLElement,
  theme: ThemeConfig,
  dispute: ActiveDisputeState,
  yourRole: SeatRoleId | null,
  onVote: (ruling: "A" | "B") => void,
): void {
  const card = theme.disputes.find((d) => d.id === dispute.id);
  if (!card) return;
  const filer = theme.factions[dispute.filedBy];
  const isGamestat = yourRole === "GAMESTAT";

  const countA = Object.values(dispute.votes).filter((v) => v === "A").length;
  const countB = Object.values(dispute.votes).filter((v) => v === "B").length;

  container.innerHTML = `
    <div class="modal-backdrop">
      <div class="crt-panel modal-card" style="max-width:620px;border-color:#facc15;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
          <span class="badge warn">⚖️ COURTROOM SCRUM — FILED BY ${esc(filer.code)}</span>
          <span style="font-size:11px;color:#fef08a;">${isGamestat ? "YOUR RULING IS FINAL" : "CAST YOUR VOTE"}</span>
        </div>
        <h2 style="color:#fef9c3;">${esc(card.title)}</h2>
        <p style="font-size:12px;line-height:1.55;color:#e2e8f0;margin:6px 0 12px;">${esc(card.flavor)}</p>

        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:12px 0;">
          <button class="faction-card" id="vote-a" style="border-color:#4ade80;">
            <div style="color:#4ade80;font-weight:700;margin-bottom:4px;">RULING A (${countA} votes)</div>
            <div style="font-size:12px;font-weight:700;margin-bottom:6px;">${esc(card.rulingA.label)}</div>
            <div style="font-size:10px;opacity:0.85;">${esc(card.rulingA.effectSummary)}</div>
          </button>
          <button class="faction-card" id="vote-b" style="border-color:#f97316;">
            <div style="color:#fb923c;font-weight:700;margin-bottom:4px;">RULING B (${countB} votes)</div>
            <div style="font-size:12px;font-weight:700;margin-bottom:6px;">${esc(card.rulingB.label)}</div>
            <div style="font-size:10px;opacity:0.85;">${esc(card.rulingB.effectSummary)}</div>
          </button>
        </div>

        <div class="footnote-box">
          <strong>${esc(theme.sideline.tutorialGuide.name)}:</strong> "${esc(card.pemulisComment)}"
        </div>
      </div>
    </div>
  `;

  container.querySelector("#vote-a")?.addEventListener("click", () => {
    container.innerHTML = "";
    onVote("A");
  });
  container.querySelector("#vote-b")?.addEventListener("click", () => {
    container.innerHTML = "";
    onVote("B");
  });
}

export function mountDormBoardModal(
  container: HTMLElement,
  theme: ThemeConfig,
  onClose: () => void,
): void {
  const flyers = theme.meta.promoLinks
    .map(
      (link) => `
      <div class="flyer">
        <div style="font-size:10px;font-weight:700;color:#b45309;margin-bottom:4px;">📌 FOOTNOTE ¹${link.footnoteNum === 14 ? "⁴" : link.footnoteNum} // CAMPUS NOTICE</div>
        <div style="font-size:14px;font-weight:900;margin-bottom:6px;">${esc(link.label)}</div>
        <a href="${esc(link.url)}" target="_blank" rel="noopener noreferrer" style="color:#1d4ed8;font-weight:700;font-size:12px;">
          Open Catalog → ${esc(link.url)}
        </a>
      </div>
    `,
    )
    .join("");

  const footnotes = Object.values(theme.meta.footnotes)
    .map((fn) => `<div class="footnote-box">${esc(fn)}</div>`)
    .join("");

  container.innerHTML = `
    <div class="modal-backdrop">
      <div class="corkboard modal-card" style="max-width:600px;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
          <h2 style="margin:0;color:#fef9c3;text-shadow:2px 2px 0 #3f240e;">📌 ${esc(theme.meta.promoBoardTitle)}</h2>
          <button class="btn ghost" id="btn-close-board">Close</button>
        </div>
        ${flyers}
        <h3 style="color:#fef9c3;font-size:12px;margin:12px 0 4px;">OFFICIAL BYLAW FOOTNOTES</h3>
        ${footnotes}
      </div>
    </div>
  `;

  container.querySelector("#btn-close-board")?.addEventListener("click", () => {
    container.innerHTML = "";
    onClose();
  });
}

export function mountPostMatchModal(
  container: HTMLElement,
  theme: ThemeConfig,
  state: PublicMatchState,
  stats: MatchStatsTracker,
  yourRole: SeatRoleId | null,
  onPlayAgain: () => void,
  onOpenDormBoard: () => void,
): void {
  const endingId = state.endingId ?? "strategic_victory";
  const ending = theme.endings[endingId];
  const winnerLabel = state.winnerFactionId
    ? `${theme.factions[state.winnerFactionId].code} (${theme.factions[state.winnerFactionId].leaderName})`
    : "No Victor";

  // Cast PublicMatchState to MatchState shape for award evaluation (all needed fields match)
  const awards: FootnoteAward[] = computeFootnoteAwards(
    state as unknown as MatchState,
    stats,
    theme,
  );
  const playerFaction: FactionId | null =
    yourRole && yourRole !== "GAMESTAT" ? yourRole : null;
  const shareText = formatDailyShareCard(
    state as unknown as MatchState,
    stats,
    theme,
    playerFaction,
  );

  const standingsHtml = [...FACTION_IDS]
    .sort((a, b) => state.factions[b].strategicScore - state.factions[a].strategicScore)
    .map((fid, rank) => {
      const f = theme.factions[fid];
      const rt = state.factions[fid];
      return `
        <div class="score-row ${fid === yourRole ? "is-you" : ""}">
          <span class="swatch" style="background:${f.palette.primary}"></span>
          <strong>#${rank + 1} ${esc(f.code)} — ${esc(f.leaderName)}</strong>
          <span>Score: ${rt.strategicScore}</span>
          <span>Tilt: ${rt.tilt}%</span>
        </div>
      `;
    })
    .join("");

  const awardsHtml = awards
    .map(
      (a) => `
      <div class="footnote-box">
        <strong><sup>${a.footnoteNum}</sup> "${esc(a.title)}" — ${esc(a.recipientCode)} (${esc(a.recipientName)}):</strong>
        ${esc(a.description)}
      </div>
    `,
    )
    .join("");

  container.innerHTML = `
    <div class="modal-backdrop">
      <div class="crt-panel modal-card" style="max-width:660px;">
        <span class="badge warn">${esc(ending.subtitle)}</span>
        <h1 style="margin-top:8px;color:#fef08a;">${esc(ending.title)}</h1>
        <p style="font-size:12px;color:#86efac;margin:0 0 8px;">Winner: <strong>${esc(winnerLabel)}</strong> · Round ${state.round}/${state.maxRounds}</p>
        <p style="font-size:12px;line-height:1.55;color:#e2e8f0;">${esc(ending.epilogue)}</p>

        <h3 style="font-size:12px;color:#4ade80;margin-top:12px;">FINAL ENDSTAT LEDGER</h3>
        <div style="display:flex;flex-direction:column;gap:4px;margin-bottom:12px;">${standingsHtml}</div>

        <h3 style="font-size:12px;color:#facc15;margin-top:12px;">POST-MATCH FOOTNOTE AWARDS</h3>
        ${awardsHtml}

        <pre style="margin:12px 0;padding:10px;background:#020617;border:1px solid #22c55e;border-radius:6px;font-size:11px;white-space:pre-wrap;color:#86efac;">${esc(shareText)}</pre>

        <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:space-between;margin-top:12px;">
          <div style="display:flex;gap:8px;">
            <button class="btn active" id="btn-copy-share">📋 Copy EndStat Share Card</button>
            <button class="btn warn" id="btn-post-dorm">📌 ${esc(theme.meta.promoBoardTitle)} ¹⁴</button>
          </div>
          <button class="btn" id="btn-play-again">🎾 Return to Title</button>
        </div>
      </div>
    </div>
  `;

  container.querySelector("#btn-copy-share")?.addEventListener("click", () => {
    if (navigator.clipboard) {
      void navigator.clipboard.writeText(shareText);
    }
    const btn = container.querySelector<HTMLButtonElement>("#btn-copy-share");
    if (btn) btn.textContent = "✅ Copied to Clipboard!";
  });

  container.querySelector("#btn-post-dorm")?.addEventListener("click", () => {
    onOpenDormBoard();
  });

  container.querySelector("#btn-play-again")?.addEventListener("click", () => {
    container.innerHTML = "";
    onPlayAgain();
  });
}
