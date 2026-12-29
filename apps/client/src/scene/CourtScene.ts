// apps/client/src/scene/CourtScene.ts

import { COURT_BOUNDS, COURT_NETS } from "@shared/data/courtLayout";
import {
  type LobCommand,
  type LobModifiers,
  PHYSICS,
  type TrajectorySample,
  type Vec3,
  previewTrajectory,
  simulateLob,
} from "@shared/engine/ballistics";
import type {
  CourtTargetState,
  LiveMeltdownBall,
  PublicMatchState,
  SeatRoleId,
  VerifiedLobEntry,
} from "@shared/types/state";
import {
  FACTION_IDS,
  type FactionId,
  type ThemeConfig,
} from "@shared/types/theme";
import * as THREE from "three";
import type { SynthAudio } from "../audio/SynthAudio";
import { CameraDirector } from "./CameraDirector";
import { MeshKit } from "./MeshKit";
import { buildBackdrop, buildMonitor, buildTargetProp } from "./Props";
import { StageCast } from "./StageCast";
import {
  addInkOutline,
  createToonMaterial,
  getToonGradientMap,
} from "./ToonMaterials";

export interface ImpactPopupEvent {
  readonly worldPos: Vec3;
  readonly text: string;
  readonly color: string;
}

interface ActiveFlightPlayback {
  readonly mesh: THREE.Mesh;
  readonly samples: readonly TrajectorySample[];
  readonly shooterId: FactionId;
  readonly hits: readonly { ownerId: FactionId; big: boolean }[];
  /** Only the first of a cluster's flights gets the swing and the reactions. */
  readonly isPrimary: boolean;
  readonly startDelaySec: number;
  readonly durationSec: number;
  readonly detonationPoint: Vec3;
  readonly blastRadius: number;
  readonly bouncedOnSnow: boolean;
  readonly isAirburst: boolean;
  readonly isBodyShot: boolean;
  readonly victimRole: SeatRoleId | null;
  readonly impactLabel: string | null;
  readonly impactColor: string;
  readonly isFocus: boolean;
  readonly isYours: boolean;
  swung: boolean;
  launchedSoundPlayed: boolean;
  bounceSoundPlayed: boolean;
  finished: boolean;
}

interface ShockwaveRing {
  readonly mesh: THREE.Mesh;
  readonly maxRadius: number;
  age: number;
  readonly duration: number;
}

export class CourtScene {
  public readonly director: CameraDirector;

  private readonly container: HTMLElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly theme: ThemeConfig;
  private readonly audio: SynthAudio;

  // Dynamic 2048x1536 canvas-painted court surface
  private readonly courtCanvas: HTMLCanvasElement;
  private readonly courtCtx: CanvasRenderingContext2D;
  private readonly courtTexture: THREE.CanvasTexture;
  private drawnSnowPatchCount = 0;

  // Entities
  private readonly cast: StageCast;
  private cartMonitor: THREE.Group | null = null;
  private snowBlanket: THREE.MeshBasicMaterial | null = null;
  private readonly landingMarks = new THREE.Group();
  private readonly driftArrow = new THREE.Group();
  private readonly lastHits = new Map<SeatRoleId, number>();
  private readonly seenMeltdownBalls = new Set<string>();
  private yourRole: SeatRoleId | null = null;
  private lastPhase: PublicMatchState["phase"] = "LOBBY";
  private readonly targetMeshes = new Map<string, THREE.Group>();
  private readonly targetHitProxies: THREE.Mesh[] = [];
  private readonly latestTargetsById = new Map<string, CourtTargetState>();
  private hoveredTarget: CourtTargetState | null = null;
  private readonly hoverRing: THREE.Mesh;

  private readonly windsockPivot = new THREE.Group();
  private readonly windsockCone: THREE.Mesh;
  private readonly crtScreenMat: THREE.MeshBasicMaterial;

  // High-visibility 3D aim trajectory tube, marching beads, bounce ring & blast rings
  private readonly aimTubeMat: THREE.MeshBasicMaterial;
  private readonly aimTube: THREE.Mesh;
  private readonly aimBeads: THREE.Mesh[] = [];
  private aimPreviewPoints: THREE.Vector3[] = [];
  private readonly aimBounceRing: THREE.Mesh;
  private readonly aimMarker: THREE.Mesh;
  private readonly aimBlastZone: THREE.Group;
  private readonly aimMirvRings: THREE.Mesh[] = [];

  // Snow particle system
  private readonly snowGeometry: THREE.BufferGeometry;
  private readonly snowPoints: THREE.Points;
  private readonly snowCount = 700;
  private snowSpeedVec = new THREE.Vector3(2, -3.5, -1);

  // Playback & Meltdown dynamic objects
  private activeFlights: ActiveFlightPlayback[] = [];
  private playbackElapsed = 0;
  private shockwaves: ShockwaveRing[] = [];
  private meltdownBallMeshes: THREE.Mesh[] = [];
  private readonly scorchedMat = createToonMaterial("#3f3a36");
  private readonly sharedBallGeo = new THREE.SphereGeometry(0.15, 10, 8);
  private readonly sharedBallMat = createToonMaterial("#d9f99d", {
    emissive: new THREE.Color("#65a30d"),
    emissiveIntensity: 0.28,
  });

  // Pointer & Orbit handling
  private readonly raycaster = new THREE.Raycaster();
  private readonly groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private isDraggingOrbit = false;
  private dragStartX = 0;
  private dragStartY = 0;
  private dragMoved = false;
  private latestPhase: PublicMatchState["phase"] = "LOBBY";

  // Callbacks
  public onCourtClick: ((worldPoint: Vec3) => void) | null = null;
  public onImpactPopup: ((evt: ImpactPopupEvent) => void) | null = null;
  public onTargetHover:
    | ((target: CourtTargetState | null, clientX: number, clientY: number) => void)
    | null = null;

  private rafId: number | null = null;
  private lastFrameTime = performance.now();
  private currentWindSpeed = 2.0;

  constructor(container: HTMLElement, theme: ThemeConfig, audio: SynthAudio) {
    this.container = container;
    this.theme = theme;
    this.audio = audio;

    this.scene.background = new THREE.Color("#c5d9ee");
    this.scene.fog = new THREE.FogExp2("#c5d9ee", 0.0055);

    this.director = new CameraDirector(
      container.clientWidth / Math.max(1, container.clientHeight),
    );

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.director.resize(container.clientWidth, container.clientHeight);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    // Phones keep the cheap blob shadows
    this.renderer.shadowMap.enabled = window.matchMedia("(pointer: fine)").matches;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);

    // Crisp comic-book 3-point November lighting
    const hemi = new THREE.HemisphereLight(0xe0f2fe, 0x334155, 1.12);
    this.scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xfffbeb, 1.42);
    sun.position.set(18, 34, 20);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = -22;
    sun.shadow.camera.right = 22;
    sun.shadow.camera.top = 22;
    sun.shadow.camera.bottom = -22;
    sun.shadow.camera.far = 90;
    sun.shadow.bias = -0.0012;
    sun.shadow.normalBias = 0.03;
    this.scene.add(sun);
    const rim = new THREE.DirectionalLight(0xbae6fd, 0.55);
    rim.position.set(-16, 18, -24);
    this.scene.add(rim);

    // Court canvas texture
    this.courtCanvas = document.createElement("canvas");
    this.courtCanvas.width = 2048;
    this.courtCanvas.height = 1536;
    const ctx = this.courtCanvas.getContext("2d");
    if (!ctx) throw new Error("2D canvas unavailable for CourtScene");
    this.courtCtx = ctx;
    this.courtTexture = new THREE.CanvasTexture(this.courtCanvas);
    this.courtTexture.colorSpace = THREE.SRGBColorSpace;
    this.courtTexture.anisotropy = 4;

    this.paintBaseCourts();
    this.buildCourtSurfaceAndNets();

    // Central Otis P. Lord CRT cart
    this.crtScreenMat = new THREE.MeshBasicMaterial({ color: 0x22c55e });
    this.buildGamestatCart();

    // Animated fence windsock
    this.windsockCone = this.buildWindsock();

    this.cast = new StageCast(this.scene, theme);
    this.cast.onMonitorCrash = () => {
      if (this.cartMonitor) this.cartMonitor.visible = false;
      this.audio.playGlassCrack();
      this.director.addShake(0.8);
    };
    this.scene.add(buildBackdrop(), this.landingMarks);
    this.buildDriftArrow();

    // Hover highlight ring under raycasted clothing targets
    this.hoverRing = new THREE.Mesh(
      new THREE.RingGeometry(0.86, 1.06, 28),
      new THREE.MeshBasicMaterial({
        color: 0x4ade80,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.95,
      }),
    );
    this.hoverRing.rotation.x = -Math.PI / 2;
    this.hoverRing.position.y = 0.045;
    this.hoverRing.visible = false;
    this.scene.add(this.hoverRing);

    // 3D Aim trajectory tube + marching beads + landing blast rings
    this.aimTubeMat = new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0.9,
    });
    this.aimTube = new THREE.Mesh(new THREE.BufferGeometry(), this.aimTubeMat);
    this.aimTube.visible = false;
    this.scene.add(this.aimTube);

    const beadGeo = new THREE.SphereGeometry(0.11, 8, 6);
    const beadMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    for (let i = 0; i < 8; i += 1) {
      const bead = new THREE.Mesh(beadGeo, beadMat);
      bead.visible = false;
      addInkOutline(bead, 1.22);
      this.scene.add(bead);
      this.aimBeads.push(bead);
    }

    this.aimBounceRing = new THREE.Mesh(
      new THREE.RingGeometry(0.22, 0.36, 20),
      new THREE.MeshBasicMaterial({
        color: 0xe0f2fe,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.82,
      }),
    );
    this.aimBounceRing.rotation.x = -Math.PI / 2;
    this.aimBounceRing.position.y = 0.035;
    this.aimBounceRing.visible = false;
    this.scene.add(this.aimBounceRing);

    this.aimMarker = new THREE.Mesh(
      new THREE.RingGeometry(0.24, 0.44, 24),
      new THREE.MeshBasicMaterial({
        color: 0xfef08a,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.95,
      }),
    );
    this.aimMarker.rotation.x = -Math.PI / 2;
    this.aimMarker.position.y = 0.05;
    this.aimMarker.visible = false;
    this.scene.add(this.aimMarker);

    this.aimBlastZone = new THREE.Group();
    const blastOuter = new THREE.Mesh(
      new THREE.RingGeometry(0.95, 1.0, 40),
      new THREE.MeshBasicMaterial({
        color: 0xfacc15,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85,
      }),
    );
    blastOuter.rotation.x = -Math.PI / 2;
    const blastFill = new THREE.Mesh(
      new THREE.CircleGeometry(0.95, 36),
      new THREE.MeshBasicMaterial({
        color: 0xfef08a,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.12,
        depthWrite: false,
      }),
    );
    blastFill.rotation.x = -Math.PI / 2;
    this.aimBlastZone.add(blastOuter, blastFill);
    this.aimBlastZone.position.y = 0.04;
    this.aimBlastZone.visible = false;
    this.scene.add(this.aimBlastZone);

    for (let i = 0; i < 3; i += 1) {
      const mr = new THREE.Mesh(
        new THREE.RingGeometry(0.92, 1.0, 32),
        new THREE.MeshBasicMaterial({
          color: 0xfb923c,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.85,
        }),
      );
      mr.rotation.x = -Math.PI / 2;
      mr.position.y = 0.042;
      mr.visible = false;
      this.scene.add(mr);
      this.aimMirvRings.push(mr);
    }

    // Falling snow particles
    this.snowGeometry = new THREE.BufferGeometry();
    const positions = new Float32Array(this.snowCount * 3);
    for (let i = 0; i < this.snowCount; i += 1) {
      positions[i * 3] = (Math.random() - 0.5) * 48;
      positions[i * 3 + 1] = Math.random() * 20;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 38;
    }
    this.snowGeometry.setAttribute(
      "position",
      new THREE.BufferAttribute(positions, 3),
    );
    this.snowPoints = new THREE.Points(
      this.snowGeometry,
      new THREE.PointsMaterial({
        color: 0xffffff,
        size: 0.22,
        transparent: true,
        opacity: 0.85,
      }),
    );
    this.scene.add(this.snowPoints);

    this.attachEvents();
    this.startLoop();
  }

  private worldToCanvas(x: number, z: number): [number, number] {
    const u = (x - COURT_BOUNDS.MIN_X) / (COURT_BOUNDS.MAX_X - COURT_BOUNDS.MIN_X);
    const v = (z - COURT_BOUNDS.MIN_Z) / (COURT_BOUNDS.MAX_Z - COURT_BOUNDS.MIN_Z);
    return [u * this.courtCanvas.width, v * this.courtCanvas.height];
  }

  private paintBaseCourts(): void {
    const ctx = this.courtCtx;
    const W = this.courtCanvas.width;
    const H = this.courtCanvas.height;

    // Outer E.T.A. green hardcourt apron
    ctx.fillStyle = "#2b5d44";
    ctx.fillRect(0, 0, W, H);

    // Subtle asphalt speckle
    ctx.fillStyle = "rgba(255,255,255,0.03)";
    for (let i = 0; i < 600; i += 1) {
      ctx.fillRect(Math.random() * W, Math.random() * H, 4, 4);
    }

    // 4 inner blue hardcourts (2x2 grid)
    const courts = [
      { x0: -16.5, x1: -2.0, z0: -12.6, z1: -1.4 },
      { x0: 2.0, x1: 16.5, z0: -12.6, z1: -1.4 },
      { x0: -16.5, x1: -2.0, z0: 1.4, z1: 12.6 },
      { x0: 2.0, x1: 16.5, z0: 1.4, z1: 12.6 },
    ];

    for (const c of courts) {
      const [px0, pz0] = this.worldToCanvas(c.x0, c.z0);
      const [px1, pz1] = this.worldToCanvas(c.x1, c.z1);
      ctx.fillStyle = "#2b5ea7";
      ctx.fillRect(px0, pz0, px1 - px0, pz1 - pz0);

      // Crisp white court lines
      ctx.strokeStyle = "#f8fafc";
      ctx.lineWidth = 6;
      ctx.strokeRect(px0, pz0, px1 - px0, pz1 - pz0);

      // Service lines & center line
      const midY = (pz0 + pz1) / 2;
      const midX = (px0 + px1) / 2;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(px0, midY);
      ctx.lineTo(px1, midY);
      ctx.moveTo(px0 + (px1 - px0) * 0.22, pz0);
      ctx.lineTo(px0 + (px1 - px0) * 0.22, pz1);
      ctx.moveTo(px1 - (px1 - px0) * 0.22, pz0);
      ctx.lineTo(px1 - (px1 - px0) * 0.22, pz1);
      ctx.moveTo(midX, pz0 + (pz1 - pz0) * 0.16);
      ctx.lineTo(midX, pz1 - (pz1 - pz0) * 0.16);
      ctx.stroke();
    }

    // Hand-chalked Eschaton faction territory labels
    ctx.save();
    ctx.font = "bold 46px monospace";
    ctx.textAlign = "center";
    const labelCoords: Record<FactionId, [number, number]> = {
      faction_01: [-9.2, 10.6],
      faction_02: [9.2, -10.6],
      faction_03: [11.5, 4.2],
      faction_04: [-11.5, -4.2],
      faction_05: [-9.2, -10.6],
      faction_06: [9.2, 10.6],
    };
    for (const fid of FACTION_IDS) {
      const f = this.theme.factions[fid];
      const [lx, lz] = this.worldToCanvas(labelCoords[fid][0], labelCoords[fid][1]);
      ctx.fillStyle = "rgba(255,255,255,0.28)";
      ctx.fillText(f.code, lx, lz);
    }
    ctx.restore();

    this.courtTexture.needsUpdate = true;
  }

  private paintSnowPatch(x: number, z: number, radiusMeters: number): void {
    const [cx, cz] = this.worldToCanvas(x, z);
    const rx = (radiusMeters / (COURT_BOUNDS.MAX_X - COURT_BOUNDS.MIN_X)) * this.courtCanvas.width;
    const ctx = this.courtCtx;
    const grad = ctx.createRadialGradient(cx, cz, rx * 0.15, cx, cz, rx);
    grad.addColorStop(0, "rgba(226, 240, 255, 0.72)");
    grad.addColorStop(0.65, "rgba(186, 214, 238, 0.42)");
    grad.addColorStop(1, "rgba(186, 214, 238, 0)");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cz, rx, 0, Math.PI * 2);
    ctx.fill();
    this.courtTexture.needsUpdate = true;
  }

  private paintBlastScorch(x: number, z: number, radiusMeters: number): void {
    const [cx, cz] = this.worldToCanvas(x, z);
    const rx =
      ((radiusMeters * 0.65) / (COURT_BOUNDS.MAX_X - COURT_BOUNDS.MIN_X)) *
      this.courtCanvas.width;
    const ctx = this.courtCtx;
    ctx.save();
    ctx.strokeStyle = "rgba(254, 240, 138, 0.55)";
    ctx.lineWidth = 4;
    ctx.setLineDash([12, 8]);
    ctx.beginPath();
    ctx.arc(cx, cz, rx, 0, Math.PI * 2);
    ctx.stroke();

    const grad = ctx.createRadialGradient(cx, cz, 2, cx, cz, rx * 0.7);
    grad.addColorStop(0, "rgba(15, 23, 42, 0.42)");
    grad.addColorStop(1, "rgba(15, 23, 42, 0)");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cz, rx * 0.7, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    this.courtTexture.needsUpdate = true;
  }

  private buildCourtSurfaceAndNets(): void {
    const width = COURT_BOUNDS.MAX_X - COURT_BOUNDS.MIN_X;
    const depth = COURT_BOUNDS.MAX_Z - COURT_BOUNDS.MIN_Z;

    // Surrounding snow-dusted grounds
    const outerGround = new THREE.Mesh(
      new THREE.PlaneGeometry(160, 160),
      createToonMaterial("#cbd5e1"),
    );
    outerGround.rotation.x = -Math.PI / 2;
    outerGround.position.y = -0.04;
    this.scene.add(outerGround);

    // Painted 4-court slab with crisp toon shading ramp
    const courtMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(width, depth),
      new THREE.MeshToonMaterial({
        map: this.courtTexture,
        gradientMap: getToonGradientMap(),
      }),
    );
    courtMesh.rotation.x = -Math.PI / 2;
    courtMesh.receiveShadow = true;
    this.scene.add(courtMesh);
    this.buildSnowBlanket(width, depth);

    // 4 tennis nets
    const postMat = createToonMaterial("#1e293b");
    const tapeMat = createToonMaterial("#f8fafc");
    const meshMat = new THREE.MeshBasicMaterial({
      color: 0x0f172a,
      transparent: true,
      opacity: 0.48,
      wireframe: true,
    });

    for (const net of COURT_NETS) {
      const len = Math.hypot(net.end.x - net.start.x, net.end.z - net.start.z);
      const midX = (net.start.x + net.end.x) / 2;
      const midZ = (net.start.z + net.end.z) / 2;

      const netMesh = new THREE.Mesh(new THREE.PlaneGeometry(len, net.height, 24, 4), meshMat);
      netMesh.position.set(midX, net.height / 2, midZ);
      this.scene.add(netMesh);

      const topTape = new THREE.Mesh(new THREE.BoxGeometry(len, 0.08, 0.06), tapeMat);
      topTape.position.set(midX, net.height, midZ);
      this.scene.add(topTape);

      for (const endPt of [net.start, net.end]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, net.height + 0.14, 8), postMat);
        post.position.set(endPt.x, (net.height + 0.14) / 2, endPt.z);
        addInkOutline(post, 1.12);
        this.scene.add(post);
      }
    }

    // Perimeter chain-link fence posts & dark green windscreen panels
    const fenceMat = createToonMaterial("#14532d");
    const postGeo = new THREE.CylinderGeometry(0.07, 0.07, 3.0, 6);
    for (let x = -18; x <= 18; x += 6) {
      for (const z of [-14.4, 14.4]) {
        const p = new THREE.Mesh(postGeo, postMat);
        p.position.set(x, 1.5, z);
        this.scene.add(p);
      }
    }
    const backScreen = new THREE.Mesh(new THREE.BoxGeometry(36, 1.9, 0.08), fenceMat);
    backScreen.position.set(0, 1.05, -14.45);
    addInkOutline(backScreen, 1.01);
    this.scene.add(backScreen);
  }

  private buildGamestatCart(): void {
    const cart = new THREE.Group();
    cart.position.set(0, 0, 0);

    // Cart contact shadow
    const cartShadow = new THREE.Mesh(
      new THREE.CircleGeometry(1.15, 20),
      new THREE.MeshBasicMaterial({
        color: 0x0f172a,
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
      }),
    );
    cartShadow.rotation.x = -Math.PI / 2;
    cartShadow.position.y = 0.014;
    cart.add(cartShadow);

    const legMat = createToonMaterial("#334155");
    for (const lx of [-0.62, 0.62]) {
      for (const lz of [-0.38, 0.38]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.82, 6), legMat);
        leg.position.set(lx, 0.41, lz);
        cart.add(leg);
      }
    }

    const tableTop = new THREE.Mesh(
      new THREE.BoxGeometry(1.55, 0.12, 1.02),
      createToonMaterial("#475569"),
    );
    tableTop.position.y = 0.85;
    addInkOutline(tableTop, 1.04);
    cart.add(tableTop);

    this.cartMonitor = buildMonitor(this.crtScreenMat, false);
    this.cartMonitor.position.set(0, 0.91, 0.05);
    cart.add(this.cartMonitor);

    // Jaunty tilted umbrella tucked beside/behind Otis so CRT & propeller beanie stay visible
    const umbrellaPivot = new THREE.Group();
    umbrellaPivot.position.set(-0.98, 0, -0.78);
    umbrellaPivot.rotation.z = 0.16;
    umbrellaPivot.rotation.x = -0.08;
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.026, 0.026, 2.45, 6),
      createToonMaterial("#1e293b"),
    );
    pole.position.y = 1.22;
    const canopy = new THREE.Mesh(
      new THREE.ConeGeometry(0.95, 0.38, 10),
      createToonMaterial("#1e293b"),
    );
    canopy.position.y = 2.44;
    addInkOutline(canopy, 1.05);
    umbrellaPivot.add(pole, canopy);
    cart.add(umbrellaPivot);

    this.scene.add(cart);
  }

  private buildWindsock(): THREE.Mesh {
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.06, 0.08, 4.6, 8),
      createToonMaterial("#94a3b8"),
    );
    pole.position.set(17.5, 2.3, -13.6);
    addInkOutline(pole, 1.08);
    this.scene.add(pole);

    this.windsockPivot.position.set(17.5, 4.45, -13.6);
    const cone = new THREE.Mesh(
      new THREE.ConeGeometry(0.32, 1.65, 10, 1, true),
      createToonMaterial("#f97316", { side: THREE.DoubleSide }),
    );
    cone.rotation.z = -Math.PI / 2;
    cone.position.x = 0.85;
    this.windsockPivot.add(cone);
    this.scene.add(this.windsockPivot);
    return cone;
  }

  /** Snow that builds up over the match, so round 8 does not look like round 1. */
  private buildSnowBlanket(width: number, depth: number): void {
    const canvas = document.createElement("canvas");
    canvas.width = 1024;
    canvas.height = 768;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    for (let i = 0; i < 260; i += 1) {
      const x = Math.random() * 1024;
      const y = Math.random() * 768;
      const rad = 24 + Math.random() * 90;
      const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
      g.addColorStop(0, "rgba(255,255,255,0.4)");
      g.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = g;
      ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
    this.snowBlanket = new THREE.MeshBasicMaterial({
      map: new THREE.CanvasTexture(canvas),
      transparent: true,
      opacity: 0.05,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, depth), this.snowBlanket);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = 0.008;
    this.scene.add(mesh);
  }

  /** Shows which way the wind pushes at the landing spot, not where to aim. */
  private buildDriftArrow(): void {
    const mat = new THREE.MeshBasicMaterial({
      color: 0x7dd3fc,
      transparent: true,
      opacity: 0.95,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const shape = new THREE.Shape();
    shape.moveTo(0, -0.1);
    shape.lineTo(0.62, -0.1);
    shape.lineTo(0.62, -0.28);
    shape.lineTo(1, 0);
    shape.lineTo(0.62, 0.28);
    shape.lineTo(0.62, 0.1);
    shape.lineTo(0, 0.1);
    const mesh = new THREE.Mesh(new THREE.ShapeGeometry(shape), mat);
    mesh.rotation.x = -Math.PI / 2;
    this.driftArrow.add(mesh);
    this.driftArrow.position.y = 0.07;
    this.driftArrow.visible = false;
    this.scene.add(this.driftArrow);
  }

  private markLanding(point: Vec3, hit: boolean): void {
    const color = hit ? "#4ade80" : "#fde047";
    const mark = new MeshKit()
      .add(new THREE.BoxGeometry(0.75, 0.015, 0.13), color, { rot: [0, Math.PI / 4, 0], ink: 0.03 })
      .add(new THREE.BoxGeometry(0.75, 0.015, 0.13), color, { rot: [0, -Math.PI / 4, 0], ink: 0 })
      .build(false);
    mark.position.set(point.x, 0.05, point.z);
    this.landingMarks.add(mark);
  }

  private buildTargetGroup(
    targetId: string,
    type: PublicMatchState["targets"][number]["type"],
    palette: ThemeConfig["factions"][FactionId]["palette"],
    radius: number,
  ): THREE.Group {
    const group = new THREE.Group();

    // Comic ground contact shadow under every clothing piece
    const shadow = new THREE.Mesh(
      new THREE.CircleGeometry(radius * 1.15, 16),
      new THREE.MeshBasicMaterial({
        color: 0x0f172a,
        transparent: true,
        opacity: 0.25,
        depthWrite: false,
      }),
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.012;
    group.add(shadow);

    // Padded invisible raycast proxy cylinder so hovering small sneakers/beanies is effortless
    const hitProxy = new THREE.Mesh(
      new THREE.CylinderGeometry(radius + 0.26, radius + 0.26, 0.72, 12),
      new THREE.MeshBasicMaterial({
        transparent: true,
        opacity: 0,
        depthWrite: false,
      }),
    );
    hitProxy.position.y = 0.36;
    hitProxy.userData.targetId = targetId;
    group.add(hitProxy);
    this.targetHitProxies.push(hitProxy);

    const prop = buildTargetProp(
      this.theme.terminology.targetTypes[type].prop,
      radius,
      palette.primary,
      palette.accent,
    );
    prop.name = "prop";
    group.add(prop);

    return group;
  }

  public syncState(state: PublicMatchState, yourRole: SeatRoleId | null): void {
    this.yourRole = yourRole;
    // A skipped or slow playback must not keep pulling the camera around
    if (this.lastPhase === "SIMULATION_PLAYBACK" && state.phase !== "SIMULATION_PLAYBACK") {
      this.clearActiveFlights();
      this.cast.watch(null);
    }
    this.lastPhase = state.phase;
    this.cast.sync(state);
    if (this.snowBlanket) this.snowBlanket.opacity = 0.03 + (state.snowLevel / 100) * 0.62;
    this.latestPhase = state.phase;
    // Wind & snow sync
    this.currentWindSpeed = Math.hypot(state.wind.x, state.wind.z);
    this.audio.setWindIntensity(this.currentWindSpeed);
    this.snowSpeedVec.set(state.wind.x * 0.45, -2.8 - state.snowLevel * 0.025, state.wind.z * 0.45);

    const windAngle = Math.atan2(state.wind.z, state.wind.x);
    this.windsockPivot.rotation.y = -windAngle;

    // Paint any newly spawned melting snow patches onto court canvas
    while (this.drawnSnowPatchCount < state.snowPatches.length) {
      const patch = state.snowPatches[this.drawnSnowPatchCount];
      if (patch) this.paintSnowPatch(patch.center.x, patch.center.z, patch.radius);
      this.drawnSnowPatchCount += 1;
    }

    // Sync clothing targets (create on first sync, update intact/damage state)
    this.latestTargetsById.clear();
    for (const t of state.targets) {
      this.latestTargetsById.set(t.id, t);
      let meshGroup = this.targetMeshes.get(t.id);
      if (!meshGroup) {
        const palette = this.theme.factions[t.ownerId].palette;
        meshGroup = this.buildTargetGroup(t.id, t.type, palette, t.radius);
        meshGroup.position.set(t.position.x, 0, t.position.z);
        this.scene.add(meshGroup);
        this.targetMeshes.set(t.id, meshGroup);
      }
      const isHovered = this.hoveredTarget?.id === t.id;
      if (!t.intact) {
        meshGroup.scale.set(0.92, 0.3, 0.92);
        meshGroup.rotation.z = 0;
      } else {
        const dmgRatio = t.hp / Math.max(1, t.maxHp);
        const hoverBoost = isHovered ? 1.12 : 1.0;
        meshGroup.scale.setScalar((0.78 + dmgRatio * 0.22) * hoverBoost);
        meshGroup.rotation.z = 0;
      }
      this.setScorched(meshGroup, !t.intact);
    }
    if (this.hoveredTarget) {
      this.hoveredTarget = this.latestTargetsById.get(this.hoveredTarget.id) ?? null;
    }

    // CRT phosphor color shifts red under extreme Global Tilt
    this.crtScreenMat.color.set(
      state.globalTilt >= 80 ? 0xef4444 : state.whiteBeanieActive ? 0xf8fafc : 0x22c55e,
    );
  }

  private setScorched(group: THREE.Group, scorched: boolean): void {
    if ((group.userData.scorched ?? false) === scorched) return;
    group.userData.scorched = scorched;
    group.getObjectByName("prop")?.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      o.userData.original ??= o.material;
      const wasInk = (o.userData.original as THREE.Material).side === THREE.BackSide;
      o.material = scorched && !wasInk ? this.scorchedMat : (o.userData.original as THREE.Material);
    });
  }

  private hideAimIndicators(): void {
    this.driftArrow.visible = false;
    this.aimTube.visible = false;
    this.aimBounceRing.visible = false;
    this.aimMarker.visible = false;
    this.aimBlastZone.visible = false;
    this.aimPreviewPoints = [];
    for (const b of this.aimBeads) b.visible = false;
    for (const mr of this.aimMirvRings) mr.visible = false;
  }

  public updateAimPreview(
    command: LobCommand | null,
    state: PublicMatchState,
    modifiers: LobModifiers,
    includeWind: boolean,
  ): void {
    if (!command) {
      this.hideAimIndicators();
      return;
    }

    const baseEnv = {
      wind: includeWind ? state.wind : { x: 0, y: 0, z: 0 },
      nets: COURT_NETS,
      snowPatches: state.snowPatches,
      targets: state.targets,
      players: state.avatars,
    };

    const samples = previewTrajectory(
      command,
      { ...baseEnv, wind: state.wind },
      modifiers,
      { includeWind },
    );

    if (samples.length < 2) {
      this.hideAimIndicators();
      return;
    }

    const sim = simulateLob(command, baseEnv, modifiers);
    const arcColor =
      command.warhead === "AIRBURST_5MT"
        ? 0x38bdf8
        : command.warhead === "MIRV_SPREAD"
          ? 0xfb923c
          : 0xfef08a;
    this.aimTubeMat.color.setHex(arcColor);
    (this.aimMarker.material as THREE.MeshBasicMaterial).color.setHex(arcColor);

    const pts = samples.map(
      (s) => new THREE.Vector3(s.position.x, Math.max(0.06, s.position.y), s.position.z),
    );
    this.aimPreviewPoints = pts;

    // Deduplicate adjacent identical points so CatmullRomCurve3 never produces NaN tangents
    const curvePts: THREE.Vector3[] = [];
    for (const p of pts) {
      const prev = curvePts[curvePts.length - 1];
      if (!prev || prev.distanceToSquared(p) > 0.0004) {
        curvePts.push(p);
      }
    }

    if (curvePts.length >= 2) {
      const curve = new THREE.CatmullRomCurve3(curvePts, false, "centripetal", 0.2);
      const tubularSegments = Math.min(96, Math.max(24, curvePts.length * 2));
      this.aimTube.geometry.dispose();
      this.aimTube.geometry = new THREE.TubeGeometry(curve, tubularSegments, 0.068, 8, false);
      this.aimTube.visible = true;
    } else {
      this.aimTube.visible = false;
    }

    const primaryFlight =
      command.warhead === "MIRV_SPREAD"
        ? (sim.flights[1] ?? sim.flights[0])
        : sim.flights[0];

    if (primaryFlight?.firstBouncePoint) {
      this.aimBounceRing.position.set(
        primaryFlight.firstBouncePoint.x,
        0.038,
        primaryFlight.firstBouncePoint.z,
      );
      this.aimBounceRing.visible = true;
    } else {
      this.aimBounceRing.visible = false;
    }

    const last = pts[pts.length - 1];
    if (last) {
      this.aimMarker.position.set(last.x, 0.055, last.z);
      this.aimMarker.visible = true;
      const wind = Math.hypot(state.wind.x, state.wind.z);
      this.driftArrow.visible = !includeWind && wind > 0.3;
      this.driftArrow.position.set(last.x, 0.07, last.z);
      this.driftArrow.rotation.y = -Math.atan2(state.wind.z, state.wind.x);
      this.driftArrow.scale.setScalar(0.9 + wind * 0.22);
    }

    if (command.warhead === "MIRV_SPREAD") {
      this.aimBlastZone.visible = false;
      const mirvRadius =
        PHYSICS.BASE_BLAST_RADIUS.MIRV_SPREAD * (modifiers.blastRadiusMultiplier ?? 1.0);
      this.aimMirvRings.forEach((ring, idx) => {
        const fl = sim.flights[idx];
        if (fl) {
          ring.position.set(fl.detonationPoint.x, 0.042, fl.detonationPoint.z);
          ring.scale.setScalar(Math.max(0.8, fl.effectiveBlastRadius || mirvRadius));
          ring.visible = true;
        } else {
          ring.visible = false;
        }
      });
    } else {
      for (const mr of this.aimMirvRings) mr.visible = false;
      const blastR =
        primaryFlight && primaryFlight.effectiveBlastRadius > 0
          ? primaryFlight.effectiveBlastRadius
          : PHYSICS.BASE_BLAST_RADIUS[command.warhead] *
            (modifiers.blastRadiusMultiplier ?? 1.0);
      if (last) {
        this.aimBlastZone.position.set(last.x, 0.04, last.z);
        this.aimBlastZone.scale.setScalar(blastR);
        const outerMesh = this.aimBlastZone.children[0] as THREE.Mesh | undefined;
        const innerMesh = this.aimBlastZone.children[1] as THREE.Mesh | undefined;
        if (outerMesh) {
          (outerMesh.material as THREE.MeshBasicMaterial).color.setHex(arcColor);
        }
        if (innerMesh) {
          (innerMesh.material as THREE.MeshBasicMaterial).color.setHex(arcColor);
        }
        this.aimBlastZone.visible = true;
      }
    }
  }

  public playVerifiedLobs(entries: readonly VerifiedLobEntry[], focusLobId?: string): void {
    this.clearActiveFlights();
    this.landingMarks.clear();
    this.playbackElapsed = 0;
    const ui = this.theme.ui;
    const label = (key: "impact_direct" | "impact_graze" | "impact_fallout", n: number): string =>
      ui[key].replace("{n}", String(n));
    // However big the salvo, it has to fit in the playback window
    const stagger = Math.min(0.42, 5.4 / Math.max(1, entries.length));

    entries.forEach((entry, idx) => {
      const startDelaySec = 0.35 + idx * stagger;
      const isFocusEntry = entry.id === focusLobId || (idx === 0 && !focusLobId);

      entry.result.flights.forEach((flight, subIdx) => {
        const allSamples =
          entry.result.carrierSamples && subIdx === 0
            ? [...entry.result.carrierSamples, ...flight.samples.slice(1)]
            : entry.result.carrierSamples
              ? [...entry.result.carrierSamples, ...flight.samples.slice(1)]
              : flight.samples;

        const mesh = new THREE.Mesh(this.sharedBallGeo, this.sharedBallMat);
        mesh.visible = false;
        addInkOutline(mesh, 1.18);
        this.scene.add(mesh);

        const topHit = flight.targetHits[0];
        let impactLabel: string | null = null;
        let impactColor = "#fef08a";
        if (flight.bodyShot) {
          impactLabel = ui.impact_body_shot;
          impactColor = "#ef4444";
        } else if (topHit) {
          impactLabel =
            topHit.classification === "DIRECT"
              ? label("impact_direct", topHit.damage)
              : topHit.classification === "GRAZE"
                ? label("impact_graze", topHit.damage)
                : label("impact_fallout", topHit.damage);
          impactColor = topHit.classification === "DIRECT" ? "#f97316" : "#fde047";
        }

        this.activeFlights.push({
          mesh,
          samples: allSamples,
          shooterId: entry.factionId,
          hits: flight.targetHits.map((h) => ({
            ownerId: h.ownerId,
            big: h.classification === "DIRECT",
          })),
          isPrimary: subIdx === 0,
          startDelaySec,
          durationSec: Math.max(0.6, flight.detonationTime),
          detonationPoint: flight.detonationPoint,
          blastRadius: flight.effectiveBlastRadius,
          bouncedOnSnow: flight.bouncedOnSnow,
          isAirburst: entry.command.warhead === "AIRBURST_5MT",
          isBodyShot: flight.bodyShot !== null,
          victimRole: flight.bodyShot?.victimFactionId ?? null,
          impactLabel,
          impactColor,
          isFocus: isFocusEntry && subIdx === 0,
          isYours: entry.factionId === this.yourRole,
          swung: false,
          launchedSoundPlayed: false,
          bounceSoundPlayed: false,
          finished: false,
        });
      });
    });
  }

  private clearActiveFlights(): void {
    for (const f of this.activeFlights) {
      this.scene.remove(f.mesh);
    }
    this.activeFlights = [];
  }

  private spawnShockwave(pos: Vec3, radius: number, colorHex: string): void {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.15, 0.35, 28),
      new THREE.MeshBasicMaterial({
        color: colorHex,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.9,
      }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(pos.x, Math.max(0.08, pos.y), pos.z);
    this.scene.add(ring);
    this.shockwaves.push({
      mesh: ring,
      maxRadius: Math.max(1.2, radius),
      age: 0,
      duration: 0.7,
    });
  }

  public triggerCharacterReaction(
    roleId: SeatRoleId,
    tiltLevel: number,
    speak = true,
  ): void {
    const rig = this.cast.rigFor(roleId);
    if (speak) rig.speak(2400);
    this.director.focusReaction(rig.getHeadWorldPosition(), rig.getForward(), tiltLevel, 2100);
  }

  public spectatorSpeaks(
    temperament: ThemeConfig["sideline"]["spectators"][number]["temperament"],
    durationMs = 2600,
  ): void {
    this.cast.spectatorSpeaks(temperament, durationMs);
  }

  public updateMeltdownEntities(
    positions: Record<SeatRoleId, [number, number, boolean, number]>,
    balls: readonly LiveMeltdownBall[],
    yourRole: SeatRoleId | null,
  ): void {
    for (const roleId of [...FACTION_IDS, "GAMESTAT"] as SeatRoleId[]) {
      const pos = positions[roleId];
      if (!pos) continue;
      const justHit = pos[3] > (this.lastHits.get(roleId) ?? 0);
      this.lastHits.set(roleId, pos[3]);
      if (justHit) this.audio.playBodyShot();
      this.cast.moveInMeltdown(roleId, pos[0], pos[1], pos[2], justHit);
      if (roleId === yourRole) {
        this.director.followMeltdownPlayer(this.cast.rigFor(roleId).root.position);
      }
    }
    for (const b of balls) {
      if (this.seenMeltdownBalls.has(b.id)) continue;
      this.seenMeltdownBalls.add(b.id);
      this.cast.throwBall(b.ownerRoleId, b.x + b.vx, b.z + b.vz);
    }

    // Sync meltdown dodgeball meshes
    while (this.meltdownBallMeshes.length < balls.length) {
      const m = new THREE.Mesh(this.sharedBallGeo, this.sharedBallMat);
      this.scene.add(m);
      this.meltdownBallMeshes.push(m);
    }
    this.meltdownBallMeshes.forEach((m, idx) => {
      const b = balls[idx];
      if (b) {
        m.visible = true;
        m.position.set(b.x, b.y, b.z);
      } else {
        m.visible = false;
      }
    });
  }

  public resetCharacterPositions(): void {
    // Repaint clean court canvas & clear previous match decals/flights/targets
    this.drawnSnowPatchCount = 0;
    this.paintBaseCourts();
    this.clearActiveFlights();
    for (const sw of this.shockwaves) {
      this.scene.remove(sw.mesh);
      sw.mesh.geometry.dispose();
      (sw.mesh.material as THREE.Material).dispose();
    }
    this.shockwaves = [];
    this.hideAimIndicators();
    this.hoveredTarget = null;
    this.hoverRing.visible = false;
    this.onTargetHover?.(null, 0, 0);

    for (const grp of this.targetMeshes.values()) {
      this.scene.remove(grp);
    }
    this.targetMeshes.clear();
    this.targetHitProxies.length = 0;
    this.latestTargetsById.clear();

    this.cast.reset();
    this.lastHits.clear();
    this.seenMeltdownBalls.clear();
    this.landingMarks.clear();
    if (this.cartMonitor) this.cartMonitor.visible = true;
    for (const m of this.meltdownBallMeshes) m.visible = false;
  }

  public projectWorldToScreen(pos: Vec3): { x: number; y: number; visible: boolean } {
    const v = new THREE.Vector3(pos.x, pos.y, pos.z);
    v.project(this.director.camera);
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    return {
      x: (v.x * 0.5 + 0.5) * w,
      y: (-v.y * 0.5 + 0.5) * h,
      visible: v.z < 1,
    };
  }

  public getCharacterHeadScreenPos(
    roleId: SeatRoleId,
  ): { x: number; y: number; visible: boolean } | null {
    const head = this.cast.rigFor(roleId).getHeadWorldPosition();
    return this.projectWorldToScreen(head);
  }

  private raycastTargetAtClientPos(
    clientX: number,
    clientY: number,
  ): CourtTargetState | null {
    if (this.targetHitProxies.length === 0) return null;
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(ndc, this.director.camera);

    const hits = this.raycaster.intersectObjects(this.targetHitProxies, false);
    for (const hit of hits) {
      const tid = hit.object.userData.targetId as string | undefined;
      if (tid) {
        const t = this.latestTargetsById.get(tid);
        if (t) return t;
      }
    }

    // Fallback ground-plane proximity check for shallow grazing angles
    const groundPt = new THREE.Vector3();
    if (this.raycaster.ray.intersectPlane(this.groundPlane, groundPt)) {
      let best: CourtTargetState | null = null;
      let bestDist = Infinity;
      for (const t of this.latestTargetsById.values()) {
        const d = Math.hypot(groundPt.x - t.position.x, groundPt.z - t.position.z);
        if (d <= t.radius + 0.28 && d < bestDist) {
          best = t;
          bestDist = d;
        }
      }
      return best;
    }
    return null;
  }

  private updateHoverAtPointer(clientX: number, clientY: number): void {
    if (this.latestPhase === "LOBBY" || this.latestPhase === "POST_MATCH") {
      if (this.hoveredTarget) {
        this.hoveredTarget = null;
        this.hoverRing.visible = false;
        this.onTargetHover?.(null, 0, 0);
      }
      return;
    }

    const found = this.raycastTargetAtClientPos(clientX, clientY);
    const prevId = this.hoveredTarget?.id ?? null;
    const nextId = found?.id ?? null;
    this.hoveredTarget = found;

    if (prevId !== nextId) {
      if (prevId) {
        const prevT = this.latestTargetsById.get(prevId);
        const prevGrp = this.targetMeshes.get(prevId);
        if (prevT && prevGrp && prevT.intact) {
          const dmgRatio = prevT.hp / Math.max(1, prevT.maxHp);
          prevGrp.scale.setScalar(0.78 + dmgRatio * 0.22);
        }
      }
      if (found) {
        const nextGrp = this.targetMeshes.get(found.id);
        if (nextGrp && found.intact) {
          const dmgRatio = found.hp / Math.max(1, found.maxHp);
          nextGrp.scale.setScalar((0.78 + dmgRatio * 0.22) * 1.12);
        }
      }
    }

    if (found) {
      this.hoverRing.position.set(found.position.x, 0.045, found.position.z);
      this.hoverRing.scale.setScalar(Math.max(0.55, found.radius * 1.25));
      (this.hoverRing.material as THREE.MeshBasicMaterial).color.set(
        found.intact ? this.theme.factions[found.ownerId].palette.primary : "#ef4444",
      );
      this.hoverRing.visible = true;
      this.renderer.domElement.style.cursor = "pointer";
      this.onTargetHover?.(found, clientX, clientY);
    } else {
      this.hoverRing.visible = false;
      this.renderer.domElement.style.cursor =
        this.latestPhase === "LOB_INPUT" || this.latestPhase === "MELTDOWN"
          ? "crosshair"
          : "grab";
      if (prevId !== null) {
        this.onTargetHover?.(null, 0, 0);
      }
    }
  }

  private attachEvents(): void {
    const dom = this.renderer.domElement;

    dom.addEventListener("pointerdown", (e) => {
      this.audio.unlock();
      this.isDraggingOrbit = true;
      this.dragStartX = e.clientX;
      this.dragStartY = e.clientY;
      this.dragMoved = false;
    });

    dom.addEventListener("pointermove", (e) => {
      if (!this.isDraggingOrbit) {
        this.updateHoverAtPointer(e.clientX, e.clientY);
      }
    });

    dom.addEventListener("pointerleave", () => {
      this.hoveredTarget = null;
      this.hoverRing.visible = false;
      this.onTargetHover?.(null, 0, 0);
    });

    window.addEventListener("pointermove", (e) => {
      if (!this.isDraggingOrbit) return;
      const dx = e.clientX - this.dragStartX;
      const dy = e.clientY - this.dragStartY;
      if (Math.hypot(dx, dy) > 5) this.dragMoved = true;
      if (e.buttons === 2 || this.dragMoved) {
        this.hoverRing.visible = false;
        this.onTargetHover?.(null, 0, 0);
        this.director.orbitBy(dx, dy);
        this.dragStartX = e.clientX;
        this.dragStartY = e.clientY;
      }
    });

    window.addEventListener("pointerup", (e) => {
      if (!this.isDraggingOrbit) return;
      this.isDraggingOrbit = false;
      if (!this.dragMoved && e.button === 0 && this.onCourtClick) {
        // Snap dead-center onto hovered clothing target during aiming!
        const directTarget =
          this.latestPhase === "LOB_INPUT"
            ? this.raycastTargetAtClientPos(e.clientX, e.clientY)
            : null;
        if (directTarget) {
          this.onCourtClick({
            x: directTarget.position.x,
            y: 0,
            z: directTarget.position.z,
          });
          return;
        }

        const rect = dom.getBoundingClientRect();
        const ndc = new THREE.Vector2(
          ((e.clientX - rect.left) / rect.width) * 2 - 1,
          -((e.clientY - rect.top) / rect.height) * 2 + 1,
        );
        this.raycaster.setFromCamera(ndc, this.director.camera);
        const hit = new THREE.Vector3();
        if (this.raycaster.ray.intersectPlane(this.groundPlane, hit)) {
          this.onCourtClick({ x: hit.x, y: 0, z: hit.z });
        }
      }
    });

    dom.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        this.director.zoomBy(e.deltaY);
      },
      { passive: false },
    );

    window.addEventListener("resize", this.handleResize);
  }

  private handleResize = (): void => {
    const w = this.container.clientWidth;
    const h = Math.max(1, this.container.clientHeight);
    this.director.resize(w, h);
    this.renderer.setSize(w, h);
  };

  private updateAimBeads(now: number): void {
    const pts = this.aimPreviewPoints;
    if (!this.aimTube.visible || pts.length < 2) {
      for (const b of this.aimBeads) b.visible = false;
      return;
    }
    const phase = (now * 0.00085) % 1;
    const count = this.aimBeads.length;
    for (let i = 0; i < count; i += 1) {
      const bead = this.aimBeads[i]!;
      const t = (phase + i / count) % 1;
      const idxFloat = t * (pts.length - 1);
      const i0 = Math.floor(idxFloat);
      const i1 = Math.min(pts.length - 1, i0 + 1);
      const alpha = idxFloat - i0;
      const p0 = pts[i0];
      const p1 = pts[i1];
      if (p0 && p1) {
        bead.position.lerpVectors(p0, p1, alpha);
        bead.visible = true;
      }
    }
  }

  private startLoop(): void {
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - this.lastFrameTime) / 1000);
      this.lastFrameTime = now;

      this.updateSnow(dt);
      this.updateWindsock(now);
      this.updateCharacters(dt);
      this.updateAimBeads(now);
      this.updateFlightPlayback(dt);
      this.updateShockwaves(dt);
      this.director.update(dt);

      this.renderer.render(this.scene, this.director.camera);
      this.rafId = window.requestAnimationFrame(tick);
    };
    this.rafId = window.requestAnimationFrame(tick);
  }

  private updateSnow(dt: number): void {
    const attr = this.snowGeometry.getAttribute("position");
    if (!(attr instanceof THREE.BufferAttribute)) return;
    for (let i = 0; i < this.snowCount; i += 1) {
      let x = attr.getX(i) + this.snowSpeedVec.x * dt;
      let y = attr.getY(i) + this.snowSpeedVec.y * dt;
      let z = attr.getZ(i) + this.snowSpeedVec.z * dt;
      if (y < 0) {
        y = 18 + Math.random() * 4;
        x = (Math.random() - 0.5) * 48;
        z = (Math.random() - 0.5) * 38;
      }
      if (x > 24) x -= 48;
      if (x < -24) x += 48;
      if (z > 19) z -= 38;
      if (z < -19) z += 38;
      attr.setXYZ(i, x, y, z);
    }
    attr.needsUpdate = true;
  }

  private updateWindsock(now: number): void {
    const flutter = Math.sin(now * 0.015) * (0.08 + this.currentWindSpeed * 0.015);
    const droop = THREE.MathUtils.clamp(0.7 - this.currentWindSpeed * 0.06, 0.05, 0.7);
    this.windsockCone.rotation.z = -Math.PI / 2 - droop + flutter;
  }

  private updateCharacters(dt: number): void {
    this.cast.update(dt, this.currentWindSpeed);
  }

  private updateFlightPlayback(dt: number): void {
    if (this.activeFlights.length === 0) return;
    this.playbackElapsed += dt;

    for (const f of this.activeFlights) {
      if (f.finished) continue;
      const localT = this.playbackElapsed - f.startDelaySec;
      if (!f.swung && localT > -0.26) {
        f.swung = true;
        if (f.isPrimary) this.cast.swing(f.shooterId);
      }
      if (localT < 0) continue;

      if (!f.launchedSoundPlayed) {
        f.launchedSoundPlayed = true;
        f.mesh.visible = true;
        this.audio.playTennisThwack(0.75);
      }

      if (localT >= f.durationSec || f.samples.length === 0) {
        f.finished = true;
        f.mesh.visible = false;
        if (f.isFocus) this.cast.watch(null);
        if (f.isBodyShot) {
          this.audio.playBodyShot();
          this.director.addShake(0.65);
          this.cast.reactToBodyShot(f.shooterId, f.victimRole);
        } else {
          this.audio.playBlast(f.isAirburst);
          this.director.addShake(0.35);
          this.spawnShockwave(f.detonationPoint, f.blastRadius, f.impactColor);
          this.paintBlastScorch(f.detonationPoint.x, f.detonationPoint.z, f.blastRadius);
          this.cast.reactToImpact(f.shooterId, f.hits);
          if (f.isYours) this.markLanding(f.detonationPoint, f.hits.length > 0);
        }
        if (f.impactLabel && this.onImpactPopup) {
          this.onImpactPopup({
            worldPos: f.detonationPoint,
            text: f.impactLabel,
            color: f.impactColor,
          });
        }
        continue;
      }

      // Sample interpolated position along deterministic trajectory
      const frac = localT / f.durationSec;
      const idxFloat = frac * (f.samples.length - 1);
      const i0 = Math.floor(idxFloat);
      const i1 = Math.min(f.samples.length - 1, i0 + 1);
      const alpha = idxFloat - i0;
      const s0 = f.samples[i0];
      const s1 = f.samples[i1];
      if (s0 && s1) {
        const px = THREE.MathUtils.lerp(s0.position.x, s1.position.x, alpha);
        const py = THREE.MathUtils.lerp(s0.position.y, s1.position.y, alpha);
        const pz = THREE.MathUtils.lerp(s0.position.z, s1.position.z, alpha);
        f.mesh.position.set(px, py, pz);

        if (!f.bounceSoundPlayed && py <= 0.14 && localT > 0.25) {
          f.bounceSoundPlayed = true;
          this.audio.playBounce(f.bouncedOnSnow);
        }

        if (f.isFocus) {
          this.cast.watch(f.mesh.position);
          this.director.trackBall(
            f.mesh.position,
            new THREE.Vector3(f.detonationPoint.x, 0.5, f.detonationPoint.z),
          );
        }
      }
    }
  }

  private updateShockwaves(dt: number): void {
    const alive: ShockwaveRing[] = [];
    for (const sw of this.shockwaves) {
      sw.age += dt;
      if (sw.age >= sw.duration) {
        this.scene.remove(sw.mesh);
        sw.mesh.geometry.dispose();
        (sw.mesh.material as THREE.Material).dispose();
        continue;
      }
      const p = sw.age / sw.duration;
      const scale = 1 + p * sw.maxRadius * 2.4;
      sw.mesh.scale.setScalar(scale);
      (sw.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - p) * 0.85;
      alive.push(sw);
    }
    this.shockwaves = alive;
  }

  public dispose(): void {
    if (this.rafId !== null) window.cancelAnimationFrame(this.rafId);
    window.removeEventListener("resize", this.handleResize);
    this.renderer.dispose();
  }
}
