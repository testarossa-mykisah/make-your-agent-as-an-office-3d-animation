import { useEffect, useRef, type CSSProperties } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import {
  CSS2DRenderer,
  CSS2DObject,
} from "three/addons/renderers/CSS2DRenderer.js";
import { shortName } from "./catalog";
import {
  buildDeck, buildDesk, COFFEE_TABLE, DECK_DEPTH, DECK_THEMES, DECK_WIDTH, LOUNGE,
  type DeskInfo, type SceneTheme,
} from "./missionDeck";

export interface PlazaAgent {
  id: number;
  name: string;
  role: string;
  color: string;
  charKey: string;
  active: boolean;
}

interface Plaza3DProps {
  agents: PlazaAgent[];
  theme: SceneTheme;
  selectedId: number | null;
  workingId: number | null;
  doneIds: number[];
  running: boolean;
  bubble: string | null;
  ambientPaused: boolean;
  reducedMotion: boolean;
  cameraResetNonce: number;
  onSelect: (id: number) => void;
  onError: (message: string) => void;
  onStatuses: (statuses: Record<number, string>) => void;
  onLabelsHidden?: (count: number) => void;
}

const ACCENT = 0x91e7de;
const SKIN = "#EFC39E";

/* Status singkat untuk label 3D; status lengkap tetap dipakai di roster. */
const SHORT_STATUS: Record<string, string> = {
  "Bekerja — mengetik": "Mengetik",
  "Menuju meja kerja": "Ke meja",
  "Menunggu giliran": "Menunggu",
  "Berpindah tempat": "Berpindah",
};
function shortStatus(status: string): string {
  return SHORT_STATUS[status] ?? status;
}

/* Material kotak ketuk tak terlihat: area raycast yang toleran di sekeliling
   karakter, agar ketukan jari di HP mudah mengenai agen. */
const hitMaterial = new THREE.MeshBasicMaterial({
  transparent: true,
  opacity: 0,
  depthWrite: false,
});

/* ---------- util ---------- */

function shade(hex: string, factor: number): string {
  const n = parseInt(hex.replace("#", ""), 16);
  const r = Math.min(255, Math.max(0, Math.round(((n >> 16) & 255) * factor)));
  const g = Math.min(255, Math.max(0, Math.round(((n >> 8) & 255) * factor)));
  const b = Math.min(255, Math.max(0, Math.round((n & 255) * factor)));
  return `rgb(${r},${g},${b})`;
}

function yawToward(x: number, z: number, tx: number, tz: number): number {
  return Math.atan2(tx - x, tz - z);
}

function lerpAngle(a: number, b: number, t: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

function rand(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function box(
  w: number,
  h: number,
  d: number,
  mat: THREE.Material,
  x = 0,
  y = 0,
  z = 0,
): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

/* ---------- rig karakter humanoid voxel ---------- */

interface CharRig {
  root: THREE.Group;
  body: THREE.Group;
  head: THREE.Group;
  armL: THREE.Group;
  armR: THREE.Group;
  foreL: THREE.Group;
  foreR: THREE.Group;
  legL: THREE.Group;
  legR: THREE.Group;
  mug: THREE.Group;
  controller: THREE.Group;
  phone: THREE.Mesh;
  steam: THREE.Group;
  steamPuffs: THREE.Mesh[];
  ring: THREE.Mesh;
  mats: THREE.MeshStandardMaterial[];
}

function buildCharacter(charKey: string, colorHex: string): CharRig {
  const mats: THREE.MeshStandardMaterial[] = [];
  const own = (color: string, rough = 0.85) => {
    const m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0 });
    mats.push(m);
    return m;
  };
  const skin = own(SKIN);
  const hair = own(shade(colorHex, 0.72));
  const shirt = own(colorHex);
  const shirtDark = own(shade(colorHex, 0.78));
  const pants = own(shade(colorHex, 0.45));
  const dark = own("#241F18");
  const white = own("#FBF8F0");
  const yellow = own("#FFD93D");
  const grey = own("#55504A");
  const cyan = own("#8FD8FF");
  const pink = own("#FF9DB0");

  const root = new THREE.Group();
  const body = new THREE.Group();
  body.position.y = 0.54;
  root.add(body);

  // Kaki (pivot di pinggul, di dalam grup body agar ikut turun saat duduk)
  const makeLeg = (side: number) => {
    const pivot = new THREE.Group();
    pivot.position.set(0.14 * side, 0, 0);
    pivot.add(box(0.21, 0.54, 0.24, pants, 0, -0.27, 0));
    pivot.add(box(0.22, 0.1, 0.31, dark, 0, -0.5, 0.035));
    body.add(pivot);
    return pivot;
  };
  const legL = makeLeg(-1);
  const legR = makeLeg(1);

  // Badan
  body.add(box(0.64, 0.56, 0.36, shirt, 0, 0.28, 0));
  body.add(box(0.66, 0.1, 0.38, shirtDark, 0, 0.05, 0));

  // Kepala (pivot di leher)
  const head = new THREE.Group();
  head.position.y = 0.6;
  body.add(head);
  head.add(box(0.6, 0.54, 0.56, skin, 0, 0.3, 0));
  // Rambut: atas, belakang, samping
  head.add(box(0.64, 0.15, 0.6, hair, 0, 0.6, 0));
  head.add(box(0.64, 0.42, 0.1, hair, 0, 0.4, -0.25));
  head.add(box(0.09, 0.3, 0.56, hair, -0.29, 0.42, 0));
  head.add(box(0.09, 0.3, 0.56, hair, 0.29, 0.42, 0));
  // Wajah
  head.add(box(0.07, 0.12, 0.02, dark, -0.13, 0.32, 0.285));
  head.add(box(0.07, 0.12, 0.02, dark, 0.13, 0.32, 0.285));
  head.add(box(0.03, 0.03, 0.021, white, -0.145, 0.36, 0.286));
  head.add(box(0.03, 0.03, 0.021, white, 0.115, 0.36, 0.286));
  head.add(box(0.1, 0.03, 0.02, dark, 0, 0.15, 0.285));
  head.add(box(0.09, 0.05, 0.02, pink, -0.22, 0.21, 0.285));
  head.add(box(0.09, 0.05, 0.02, pink, 0.22, 0.21, 0.285));

  // Lengan (pivot bahu + pivot siku)
  const makeArm = (side: number) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(0.41 * side, 0.5, 0);
    shoulder.add(box(0.19, 0.4, 0.21, shirt, 0, -0.2, 0));
    const elbow = new THREE.Group();
    elbow.position.y = -0.4;
    elbow.add(box(0.16, 0.36, 0.18, skin, 0, -0.18, 0));
    elbow.add(box(0.17, 0.1, 0.19, skin, 0, -0.4, 0));
    shoulder.add(elbow);
    body.add(shoulder);
    return { shoulder, elbow };
  };
  const aL = makeArm(-1);
  const aR = makeArm(1);

  // Properti aktivitas (disembunyikan kecuali dipakai)
  const mug = new THREE.Group();
  const mugBody = new THREE.Mesh(
    new THREE.CylinderGeometry(0.07, 0.06, 0.13, 10),
    own("#FBF8F0"),
  );
  mugBody.castShadow = true;
  mug.add(mugBody);
  mug.add(box(0.03, 0.07, 0.07, white, 0.085, 0, 0));
  mug.position.set(0, -0.46, 0.06);
  mug.visible = false;
  aR.elbow.add(mug);

  const phone = box(0.05, 0.21, 0.13, dark, 0, -0.47, 0.07);
  const phoneScreen = new THREE.MeshStandardMaterial({
    color: "#101418",
    emissive: new THREE.Color("#9FD8FF"),
    emissiveIntensity: 0.7,
    roughness: 0.4,
  });
  mats.push(phoneScreen);
  const phoneGlow = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.17, 0.1), phoneScreen);
  phoneGlow.position.set(0, -0.47, 0.085);
  aR.elbow.add(phoneGlow);
  phone.visible = false;
  phoneGlow.visible = false;
  aR.elbow.add(phone);
  (phone as THREE.Mesh).userData.glow = phoneGlow;

  const controller = new THREE.Group();
  controller.add(box(0.36, 0.12, 0.19, dark, 0, 0, 0));
  controller.add(box(0.05, 0.05, 0.05, own("#E5484D"), 0.09, 0.07, 0.03));
  controller.add(box(0.05, 0.05, 0.05, yellow, 0.15, 0.07, -0.03));
  controller.position.set(0, 0.3, 0.32);
  controller.visible = false;
  body.add(controller);

  // Uap kopi: tiga kepulan kecil di dekat cangkir/mulut
  const steam = new THREE.Group();
  const steamPuffs: THREE.Mesh[] = [];
  for (let i = 0; i < 3; i++) {
    const puff = new THREE.Mesh(
      new THREE.BoxGeometry(0.07, 0.07, 0.07),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.3 }),
    );
    steam.add(puff);
    steamPuffs.push(puff);
  }
  steam.position.set(0.3, 1.3, 0.3);
  steam.visible = false;
  root.add(steam);

  // Aksesori khas per charKey
  if (charKey === "robot") {
    head.add(box(0.05, 0.2, 0.05, grey, 0, 0.72, 0));
    const tip = new THREE.MeshStandardMaterial({
      color: "#FFE14D",
      emissive: new THREE.Color("#FFE14D"),
      emissiveIntensity: 0.55,
      roughness: 0.5,
    });
    mats.push(tip);
    head.add(box(0.13, 0.13, 0.13, tip, 0, 0.88, 0));
    head.add(box(0.09, 0.26, 0.32, grey, -0.35, 0.3, 0));
    head.add(box(0.09, 0.26, 0.32, grey, 0.35, 0.3, 0));
    head.add(box(0.1, 0.1, 0.1, yellow, -0.35, 0.3, 0));
    head.add(box(0.1, 0.1, 0.1, yellow, 0.35, 0.3, 0));
  } else if (charKey === "book") {
    const bookG = new THREE.Group();
    bookG.add(box(0.46, 0.36, 0.07, shirtDark, 0, 0, 0));
    bookG.add(box(0.4, 0.3, 0.03, white, -0.1, 0, 0.05));
    bookG.add(box(0.4, 0.3, 0.03, white, 0.1, 0, 0.05));
    bookG.position.set(0, 0.24, 0.27);
    bookG.rotation.x = -0.28;
    body.add(bookG);
  } else if (charKey === "star") {
    const starG = new THREE.Group();
    starG.add(box(0.17, 0.17, 0.06, yellow, 0, 0, 0));
    starG.add(box(0.07, 0.3, 0.06, yellow, 0, 0, 0));
    starG.add(box(0.3, 0.07, 0.06, yellow, 0, 0, 0));
    starG.position.set(0.34, 0.72, 0.08);
    head.add(starG);
    head.add(box(0.1, 0.1, 0.05, yellow, -0.38, 0.52, 0.1));
  } else if (charKey === "spark") {
    head.add(box(0.06, 0.26, 0.06, yellow, -0.42, 0.62, 0));
    head.add(box(0.26, 0.06, 0.06, yellow, -0.42, 0.62, 0));
    head.add(box(0.06, 0.22, 0.06, yellow, 0.42, 0.44, 0));
    head.add(box(0.22, 0.06, 0.06, yellow, 0.42, 0.44, 0));
  } else if (charKey === "visor") {
    head.add(box(0.62, 0.17, 0.06, dark, 0, 0.33, 0.29));
    head.add(box(0.3, 0.05, 0.065, cyan, -0.08, 0.36, 0.29));
  } else if (charKey === "whale") {
    head.add(box(0.09, 0.14, 0.09, cyan, 0, 0.78, 0));
    head.add(box(0.08, 0.1, 0.08, cyan, -0.14, 0.72, 0));
    head.add(box(0.08, 0.1, 0.08, cyan, 0.14, 0.72, 0));
    body.add(box(0.42, 0.32, 0.02, own(shade(colorHex, 1.3)), 0, 0.24, 0.19));
  } else if (charKey === "scarf") {
    body.add(box(0.52, 0.13, 0.44, yellow, 0, 0.56, 0));
    body.add(box(0.15, 0.32, 0.05, yellow, 0.19, 0.38, 0.2));
    body.add(box(0.15, 0.08, 0.05, own("#F4B942"), 0.19, 0.2, 0.2));
  } else if (charKey === "wind") {
    head.add(box(0.2, 0.05, 0.05, cyan, -0.44, 0.4, 0));
    head.add(box(0.14, 0.05, 0.05, cyan, -0.4, 0.3, 0));
    head.add(box(0.2, 0.05, 0.05, cyan, 0.44, 0.48, 0));
    head.add(box(0.14, 0.05, 0.05, cyan, 0.4, 0.58, 0));
  } else {
    // Agen kustom: topi netral berwarna agen
    head.add(box(0.64, 0.1, 0.6, shirtDark, 0, 0.62, 0));
    head.add(box(0.5, 0.05, 0.22, shirtDark, 0, 0.58, 0.38));
  }

  // Cincin penanda terpilih / sedang bekerja
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.52, 0.66, 28),
    new THREE.MeshBasicMaterial({ color: ACCENT, side: THREE.DoubleSide }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.03;
  ring.visible = false;
  root.add(ring);

  root.traverse((o) => {
    o.userData.charRoot = true;
  });

  return {
    root,
    body,
    head,
    armL: aL.shoulder,
    armR: aR.shoulder,
    foreL: aL.elbow,
    foreR: aR.elbow,
    legL,
    legR,
    mug,
    controller,
    phone,
    steam,
    steamPuffs,
    ring,
    mats,
  };
}

/* ---------- spot aktivitas idle ---------- */

type ActivityKind = "coffee" | "game" | "chat" | "stretch" | "phone" | "wander";

interface Spot {
  key: string;
  x: number;
  z: number;
  yaw: number;
  sit: boolean;
}

const COFFEE_SPOTS: Spot[] = ([[-1.25, -0.84], [1.25, -0.84], [-1.35, 0], [0, 1.35]] as const).map(
  ([dx, dz], i) => {
    const x = COFFEE_TABLE.x + dx;
    const z = COFFEE_TABLE.z + dz;
    return { key: `coffee${i}`, x, z, yaw: yawToward(x, z, COFFEE_TABLE.x, COFFEE_TABLE.z), sit: false };
  },
);
const GAME_SPOTS: Spot[] = [-0.74, 0.74].map((dz, i) => ({
  key: `game${i}`, x: LOUNGE.x - 0.15, z: LOUNGE.z + dz, yaw: -Math.PI / 2, sit: true,
}));
const CHAT_PAIRS: [Spot, Spot][] = [
  [
    { key: "chat0a", x: -0.85, z: 3.9, yaw: Math.PI / 2, sit: false },
    { key: "chat0b", x: 0.85, z: 3.9, yaw: -Math.PI / 2, sit: false },
  ],
  [
    { key: "chat1a", x: 2.4, z: 5.1, yaw: Math.PI / 2, sit: false },
    { key: "chat1b", x: 3.6, z: 5.1, yaw: -Math.PI / 2, sit: false },
  ],
  [
    { key: "chat2a", x: -3.9, z: 5.8, yaw: Math.PI / 2, sit: false },
    { key: "chat2b", x: -2.7, z: 5.8, yaw: -Math.PI / 2, sit: false },
  ],
];
const STRETCH_SPOTS: Spot[] = [
  { key: "stretch0", x: 0.6, z: 0.4, yaw: 0.3, sit: false },
  { key: "stretch1", x: 5.8, z: 1.2, yaw: -0.4, sit: false },
  { key: "stretch2", x: -6.0, z: 0.8, yaw: 0.2, sit: false },
];
const WAYPOINTS: [number, number][] = [
  [-8.5, 1.4],
  [8.5, 1.4],
  [0, 6.4],
  [-3.6, 6.4],
  [4.25, 6.4],
  [6.5, 1.5],
  [-4.7, 2.0],
  [1.5, 0.8],
];

const CHAT_LINES = [
  "Kopi di sini enak juga, ya.",
  "Kemarin aku coba game baru, seru!",
  "Nanti istirahat, ngopi lagi kita.",
  "Meja kerjaku akhirnya rapi.",
  "Sudah coba mesin kopi yang baru?",
  "Besok kita main game bareng lagi.",
  "Jeda sebentar sebelum misi berikutnya.",
];

const ACTIVITY_LABEL: Record<ActivityKind, string> = {
  coffee: "Ngopi",
  game: "Main game",
  chat: "Ngobrol santai",
  stretch: "Peregangan",
  phone: "Cek ponsel",
  wander: "Jalan santai",
};

/* ---------- node agen ---------- */

type Mode =
  | "idle-stand"
  | "idle-walk"
  | "idle-activity"
  | "to-work"
  | "work"
  | "to-standby"
  | "standby"
  | "parked";

interface AgentNode {
  id: number;
  index: number;
  rig: CharRig;
  label: CSS2DObject;
  labelName: HTMLSpanElement;
  labelStatus: HTMLSpanElement;
  bubbleObj: CSS2DObject;
  bubbleEl: HTMLDivElement;
  desk: DeskInfo | null;
  mode: Mode;
  yaw: number;
  targetYaw: number;
  target: THREE.Vector3 | null;
  spot: Spot | null;
  activity: ActivityKind | null;
  activityUntil: number;
  stateUntil: number;
  partnerId: number | null;
  walkPhase: number;
  hurry: number;
  sit: number;
  seed: number;
  firstPick: boolean;
  justSpawned: boolean;
  chatText: string;
  chatBubbleUntil: number;
  nextChatBubble: number;
  status: string;
  active: boolean;
}

function disposeGroup(group: THREE.Group, textures: THREE.CanvasTexture[] = []) {
  const materials = new Set<THREE.Material>();
  group.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    o.geometry.dispose();
    for (const material of Array.isArray(o.material) ? o.material : [o.material]) {
      if (material !== hitMaterial) materials.add(material);
    }
  });
  for (const material of materials) material.dispose();
  for (const t of textures) t.dispose();
}

interface LiveProps {
  selectedId: number | null;
  workingId: number | null;
  doneIds: Set<number>;
  running: boolean;
  bubble: string | null;
  ambientPaused: boolean;
  reducedMotion: boolean;
}

export function Plaza3D(props: Plaza3DProps) {
  const { agents } = props;
  const mountRef = useRef<HTMLDivElement | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;
  const liveRef = useRef<LiveProps>({
    selectedId: props.selectedId,
    workingId: props.workingId,
    doneIds: new Set(props.doneIds),
    running: props.running,
    bubble: props.bubble,
    ambientPaused: props.ambientPaused,
    reducedMotion: props.reducedMotion,
  });
  liveRef.current = {
    selectedId: props.selectedId,
    workingId: props.workingId,
    doneIds: new Set(props.doneIds),
    running: props.running,
    bubble: props.bubble,
    ambientPaused: props.ambientPaused,
    reducedMotion: props.reducedMotion,
  };
  const stateRef = useRef<{
    nodes: Map<number, AgentNode>;
    claims: Map<string, number>;
    idleT: number;
    lastStatusJson: string;
    lastHidden: number;
    narrow: boolean;
  }>({ nodes: new Map(), claims: new Map(), idleT: 0, lastStatusJson: "", lastHidden: 0, narrow: false });
  const sceneRef = useRef<{
    scene: THREE.Scene;
    group: THREE.Group;
    desksGroup: THREE.Group;
    deckGroup: THREE.Group;
    deckTextures: THREE.CanvasTexture[];
    tvMat: THREE.MeshStandardMaterial;
    deskInfos: DeskInfo[];
    deskCount: number;
    deskTheme: SceneTheme;
    theme: SceneTheme;
  } | null>(null);
  const palette = DECK_THEMES[props.theme];

  /* ----- bangun scene sekali ----- */
  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    let renderer: THREE.WebGLRenderer;
    let labelRenderer: CSS2DRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
      labelRenderer = new CSS2DRenderer();
    } catch {
      propsRef.current.onError(
        "WebGL tidak tersedia di perangkat ini, jadi kantor 3D tidak dapat ditampilkan.",
      );
      return;
    }
    const initialTheme = propsRef.current.theme;
    const scene = new THREE.Scene();

    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
    const homeTarget = new THREE.Vector3(0, 0.08, 0.65);
    const homeOffset = new THREE.Vector3(11, 16, 22);
    camera.position.copy(homeTarget).add(homeOffset);

    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.setClearColor(0x000000, 0);
    renderer.domElement.style.display = "block";
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    mount.appendChild(renderer.domElement);

    labelRenderer.domElement.style.position = "absolute";
    labelRenderer.domElement.style.inset = "0";
    labelRenderer.domElement.style.pointerEvents = "none";
    mount.appendChild(labelRenderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.copy(homeTarget);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minZoom = 0.82;
    controls.maxZoom = 3.2;
    controls.minPolarAngle = 0.32;
    controls.maxPolarAngle = 1.18;
    controls.enablePan = false;
    controls.update();
    controls.saveState();

    // Kanvas bisa difokuskan; tombol panah memutar kamera saat fokus.
    renderer.domElement.tabIndex = 0;
    renderer.domElement.setAttribute(
      "aria-label",
      "Mission Deck 3D. Seret untuk memutar 360 derajat. Saat kanvas fokus, gunakan tombol panah untuk mengatur sudut kamera.",
    );
    let lastResetNonce = propsRef.current.cameraResetNonce;
    const resetCamera = () => {
      controls.enableDamping = false;
      controls.update();
      controls.reset();
      controls.enableDamping = true;
    };
    const onKey = (e: KeyboardEvent) => {
      const stepAz = 0.16;
      const stepPol = 0.09;
      const offset = camera.position.clone().sub(controls.target);
      const sph = new THREE.Spherical().setFromVector3(offset);
      if (e.key === "ArrowLeft") sph.theta -= stepAz;
      else if (e.key === "ArrowRight") sph.theta += stepAz;
      else if (e.key === "ArrowUp") sph.phi = Math.max(controls.minPolarAngle, sph.phi - stepPol);
      else if (e.key === "ArrowDown") sph.phi = Math.min(controls.maxPolarAngle, sph.phi + stepPol);
      else return;
      e.preventDefault();
      camera.position.copy(controls.target).add(new THREE.Vector3().setFromSpherical(sph));
      controls.update();
    };
    renderer.domElement.addEventListener("keydown", onKey);

    scene.add(new THREE.HemisphereLight(0xf6fbff, 0x78818c, 1.95));
    const dir = new THREE.DirectionalLight(0xfff4e7, 2.2);
    dir.position.set(-6, 15, 8);
    dir.castShadow = true;
    dir.shadow.mapSize.set(2048, 2048);
    dir.shadow.camera.left = -14;
    dir.shadow.camera.right = 14;
    dir.shadow.camera.top = 13;
    dir.shadow.camera.bottom = -13;
    dir.shadow.camera.far = 36;
    dir.shadow.normalBias = 0.035;
    dir.shadow.intensity = 0.58;
    scene.add(dir);

    const deck = buildDeck(DECK_THEMES[initialTheme]);
    scene.add(deck.group);
    const desksGroup = new THREE.Group();
    scene.add(desksGroup);
    const agentsGroup = new THREE.Group();
    scene.add(agentsGroup);
    sceneRef.current = {
      scene,
      group: agentsGroup,
      desksGroup,
      deckGroup: deck.group,
      deckTextures: deck.textures,
      tvMat: deck.tvMat,
      deskInfos: [],
      deskCount: -1,
      deskTheme: initialTheme,
      theme: initialTheme,
    };

    // Klik karakter (bukan drag) memilih agen.
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downX = 0;
    let downY = 0;
    let downT = 0;
    const onDown = (e: PointerEvent) => {
      downX = e.clientX;
      downY = e.clientY;
      downT = performance.now();
    };
    const onUp = (e: PointerEvent) => {
      // Ketukan = gerakan kecil DAN singkat; drag untuk memutar kamera
      // (gerakan besar atau lama) tidak ikut memilih agen.
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 10) return;
      if (performance.now() - downT > 600) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(agentsGroup.children, true);
      for (const hit of hits) {
        let obj: THREE.Object3D | null = hit.object;
        while (obj) {
          const id = obj.userData.agentId as number | undefined;
          if (typeof id === "number") {
            propsRef.current.onSelect(id);
            return;
          }
          obj = obj.parent;
        }
      }
    };
    renderer.domElement.addEventListener("pointerdown", onDown);
    renderer.domElement.addEventListener("pointerup", onUp);

    const resize = () => {
      const w = mount.clientWidth || 1;
      const h = mount.clientHeight || 1;
      const aspect = w / h;
      // Fit the diagonal footprint on narrow screens without scaling the labels.
      const halfHeight = Math.max(7.6, Math.hypot(DECK_WIDTH + 0.32, DECK_DEPTH + 0.32) * 0.54 / aspect);
      const halfWidth = halfHeight * aspect;
      camera.left = -halfWidth;
      camera.right = halfWidth;
      camera.top = halfHeight;
      camera.bottom = -halfHeight;
      stateRef.current.narrow = w < 640;
      // Batasi pixel ratio di layar kecil agar render tidak membebani main
      // thread (status roster tidak tertinggal dari label 3D).
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, w < 640 ? 1.5 : 2));
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      labelRenderer.setSize(w, h);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(mount);

    /* ----- helper perilaku ----- */
    const st = stateRef.current;

    const releaseSpot = (node: AgentNode) => {
      if (node.spot && st.claims.get(node.spot.key) === node.id) {
        st.claims.delete(node.spot.key);
      }
      node.spot = null;
      if (node.partnerId !== null) {
        const partner = st.nodes.get(node.partnerId);
        if (partner && partner.activity === "chat") {
          if (partner.spot && st.claims.get(partner.spot.key) === partner.id) {
            st.claims.delete(partner.spot.key);
          }
          partner.spot = null;
          partner.activity = null;
          partner.partnerId = null;
          partner.mode = "idle-stand";
          partner.stateUntil = st.idleT + rand(0.6, 1.6);
        }
        node.partnerId = null;
      }
      node.activity = null;
    };

    const claimSpot = (node: AgentNode, spot: Spot): boolean => {
      if (st.claims.has(spot.key)) return false;
      st.claims.set(spot.key, node.id);
      node.spot = spot;
      return true;
    };

    const sendTo = (node: AgentNode, x: number, z: number, mode: Mode) => {
      node.target = new THREE.Vector3(x, 0, z);
      node.mode = mode;
    };

    // Tiba di spot aktivitas idle: mulai pose + timer aktivitas.
    const arriveIdle = (node: AgentNode) => {
      node.mode = "idle-activity";
      if (node.spot) node.targetYaw = node.spot.yaw;
      const dur =
        node.activity === "chat"
          ? rand(11, 15)
          : node.activity === "coffee"
            ? rand(10, 15)
            : node.activity === "game"
              ? rand(11, 16)
              : node.activity === "stretch"
                ? rand(7, 10)
                : node.activity === "phone"
                  ? rand(8, 12)
                  : rand(2, 4);
      node.activityUntil = st.idleT + dur;
      if (node.activity === "chat") {
        // Pasangan bergantian bicara: satu bubble pada satu waktu.
        const offset =
          node.partnerId !== null && node.id > node.partnerId ? 3.6 : 0;
        node.nextChatBubble = st.idleT + rand(0.8, 2.4) + offset;
      }
      node.target = null;
    };

    // Agen yang baru muncul langsung mulai di spot aktivitas pertamanya,
    // jadi sejak detik pertama agen tersebar di zona-zona ruangan.
    const teleportToSpot = (node: AgentNode) => {
      if (!node.justSpawned) return;
      node.justSpawned = false;
      const dest = node.spot
        ? { x: node.spot.x, z: node.spot.z, yaw: node.spot.yaw }
        : node.target
          ? { x: node.target.x, z: node.target.z, yaw: node.targetYaw }
          : null;
      if (!dest) return;
      node.rig.root.position.set(dest.x, 0, dest.z);
      node.yaw = dest.yaw;
      node.targetYaw = dest.yaw;
      arriveIdle(node);
    };

    const pickActivity = (node: AgentNode) => {
      const prefs: ActivityKind[] = ["coffee", "game", "chat", "chat", "stretch", "phone", "wander", "coffee"];
      const order: ActivityKind[] = [];
      if (node.firstPick) {
        const pref = prefs[node.index % prefs.length];
        if (pref) order.push(pref);
      }
      const rest: ActivityKind[] = ["coffee", "game", "chat", "stretch", "phone", "wander"];
      // acak ringan untuk variasi antar agen
      rest.sort(() => (Math.sin(node.seed * 91.7 + st.idleT) > 0 ? 1 : -1));
      for (const r of rest) if (!order.includes(r)) order.push(r);
      node.firstPick = false;

      for (const kind of order) {
        if (kind === "coffee") {
          const free = COFFEE_SPOTS.filter((s) => !st.claims.has(s.key));
          const spot = free[Math.floor(Math.random() * free.length)];
          if (spot && claimSpot(node, spot)) {
            node.activity = "coffee";
            sendTo(node, spot.x, spot.z, "idle-walk");
            teleportToSpot(node);
            return;
          }
        } else if (kind === "game") {
          const free = GAME_SPOTS.filter((s) => !st.claims.has(s.key));
          const spot = free[Math.floor(Math.random() * free.length)];
          if (spot && claimSpot(node, spot)) {
            node.activity = "game";
            sendTo(node, spot.x, spot.z, "idle-walk");
            teleportToSpot(node);
            return;
          }
        } else if (kind === "chat") {
          // cari pasangan yang sedang berdiri santai
          let partner: AgentNode | null = null;
          st.nodes.forEach((n) => {
            if (!partner && n.id !== node.id && n.active && n.mode === "idle-stand") {
              partner = n;
            }
          });
          if (partner) {
            const pair = CHAT_PAIRS.find(
              ([a, b]) => !st.claims.has(a.key) && !st.claims.has(b.key),
            );
            if (pair) {
              const [sa, sb] = pair;
              const p: AgentNode = partner;
              if (claimSpot(node, sa) && claimSpot(p, sb)) {
                node.activity = "chat";
                node.partnerId = p.id;
                p.activity = "chat";
                p.partnerId = node.id;
                p.firstPick = false;
                sendTo(node, sa.x, sa.z, "idle-walk");
                sendTo(p, sb.x, sb.z, "idle-walk");
                teleportToSpot(node);
                teleportToSpot(p);
                return;
              }
            }
          }
        } else if (kind === "stretch") {
          const free = STRETCH_SPOTS.filter((s) => !st.claims.has(s.key));
          const spot = free[Math.floor(Math.random() * free.length)];
          if (spot && claimSpot(node, spot)) {
            node.activity = "stretch";
            sendTo(node, spot.x, spot.z, "idle-walk");
            teleportToSpot(node);
            return;
          }
        } else if (kind === "phone") {
          const wp = WAYPOINTS[Math.floor(Math.random() * WAYPOINTS.length)];
          if (wp) {
            node.activity = "phone";
            sendTo(node, wp[0], wp[1], "idle-walk");
            teleportToSpot(node);
            return;
          }
        } else {
          const wp = WAYPOINTS[Math.floor(Math.random() * WAYPOINTS.length)];
          if (wp) {
            node.activity = "wander";
            sendTo(node, wp[0], wp[1], "idle-walk");
            teleportToSpot(node);
            return;
          }
        }
      }
      node.stateUntil = st.idleT + rand(1, 2.5);
    };

    /* ----- pose ----- */
    const applyPose = (node: AgentNode, dt: number, t: number) => {
      const rig = node.rig;
      const live = liveRef.current;
      const k = 1 - Math.exp(-11 * dt);
      const moving =
        node.mode === "idle-walk" || node.mode === "to-work" || node.mode === "to-standby";
      const working = node.mode === "work";
      const act = node.mode === "idle-activity" ? node.activity : null;

      // target duduk
      let sitTarget = 0;
      if (working) sitTarget = 1;
      if (act === "game" && node.spot?.sit) sitTarget = 1;
      node.sit += (sitTarget - node.sit) * k;
      const sit = node.sit;

      rig.body.position.y = 0.54 - sit * 0.07;
      const legSwing = moving ? Math.sin(node.walkPhase) * 0.55 : 0;
      rig.legL.rotation.x += ((-1.5 * sit + legSwing) - rig.legL.rotation.x) * k;
      rig.legR.rotation.x += ((-1.5 * sit - legSwing) - rig.legR.rotation.x) * k;

      // target lengan dasar
      let shLx = 0.06;
      let shRx = 0.06;
      let shLz = 0.05;
      let shRz = -0.05;
      let foL = -0.12;
      let foR = -0.12;
      let headX = 0;
      let headY = Math.sin(t * 0.35 + node.seed * 9) * 0.14;
      let bodyLean = 0;

      if (moving) {
        const sw = Math.sin(node.walkPhase) * 0.42;
        shLx = sw;
        shRx = -sw;
        foL = -0.25;
        foR = -0.25;
        headY = 0;
      } else if (working) {
        // mengetik: kedua lengan ke keyboard, siku bergerak bergantian
        shLx = -0.88;
        shRx = -0.88;
        foL = -0.5 + Math.sin(t * 11 + node.seed * 5) * 0.17;
        foR = -0.5 + Math.sin(t * 11 + Math.PI + node.seed * 5) * 0.17;
        headX = 0.1;
        headY = 0;
      } else if (act === "coffee") {
        const raise = Math.pow(Math.max(0, Math.sin(t * 0.85 + node.seed * 7)), 2.2);
        shRx = -0.35 - raise * 0.3;
        foR = -0.45 - raise * 1.55;
        shLx = 0.1;
        foL = -0.2;
        headX = -0.14 * raise;
        headY = 0;
      } else if (act === "game") {
        shLx = -0.68;
        shRx = -0.68;
        foL = -0.55 + Math.sin(t * 7 + node.seed * 3) * 0.05;
        foR = -0.55 + Math.cos(t * 6.3 + node.seed * 3) * 0.05;
        bodyLean = 0.07 + Math.sin(t * 1.4 + node.seed * 4) * 0.025;
        headY = Math.sin(t * 0.9 + node.seed * 6) * 0.1;
      } else if (act === "chat") {
        const speaking = (t / 3.2 + node.seed) % 2 < 1;
        headX = speaking ? 0.08 + Math.sin(t * 2.3 + node.seed * 8) * 0.07 : 0.02;
        headY = 0;
        if (speaking) {
          foR = -0.45 + Math.sin(t * 2.3 + node.seed * 8) * 0.16;
          shRx = -0.25;
        }
      } else if (act === "stretch") {
        const cyc = (t * 0.4 + node.seed) % 1;
        const up = cyc < 0.42 ? Math.sin((cyc / 0.42) * Math.PI) : 0;
        shLz = 0.05 - 2.65 * up;
        shRz = -0.05 + 2.65 * up;
        foL = -0.15 * up;
        foR = -0.15 * up;
        headX = -0.16 * up;
      } else if (act === "phone") {
        shRx = -0.5;
        foR = -1.18 + Math.sin(t * 5 + node.seed * 4) * 0.04;
        headX = 0.3;
        headY = 0;
      } else if (act === "wander") {
        headY = Math.sin(t * 0.5 + node.seed * 7) * 0.3;
      }

      rig.armL.rotation.x += (shLx - rig.armL.rotation.x) * k;
      rig.armR.rotation.x += (shRx - rig.armR.rotation.x) * k;
      rig.armL.rotation.z += (shLz - rig.armL.rotation.z) * k;
      rig.armR.rotation.z += (shRz - rig.armR.rotation.z) * k;
      rig.foreL.rotation.x += (foL - rig.foreL.rotation.x) * k;
      rig.foreR.rotation.x += (foR - rig.foreR.rotation.x) * k;
      rig.head.rotation.x += (headX - rig.head.rotation.x) * k;
      rig.head.rotation.y += (headY - rig.head.rotation.y) * k;
      rig.body.rotation.x += (bodyLean - rig.body.rotation.x) * k;

      // bob saat jalan / napas halus saat diam
      const bob = moving
        ? Math.abs(Math.sin(node.walkPhase)) * 0.05
        : live.reducedMotion
          ? 0
          : Math.sin(t * 1.8 + node.seed * 10) * 0.012;
      rig.root.position.y = bob;

      // properti aktivitas
      rig.mug.visible = act === "coffee";
      rig.controller.visible = act === "game";
      rig.phone.visible = act === "phone";
      const glow = rig.phone.userData.glow as THREE.Object3D | undefined;
      if (glow) glow.visible = act === "phone";
      rig.steam.visible = act === "coffee" && !live.reducedMotion;
      if (rig.steam.visible) {
        rig.steamPuffs.forEach((puff, i) => {
          const p = (t * 0.4 + i / 3 + node.seed) % 1;
          puff.position.set(Math.sin(p * 5 + i) * 0.03, p * 0.34, 0);
          const s = 0.7 + p * 0.9;
          puff.scale.setScalar(s);
          (puff.material as THREE.MeshBasicMaterial).opacity = 0.34 * (1 - p);
        });
      }
    };

    /* ----- collision pass label & bubble -----
       Setelah CSS2DRenderer menaruh label, ukur kotak nyatanya di layar,
       lalu: (1) clamp ke dalam kanvas dengan margin aman, (2) geser label
       yang bertabrakan ke atas bertingkat — agen yang sedang bekerja atau
       dipilih tidak pernah digeser/disembunyikan, (3) label yang tetap
       tidak muat disembunyikan dan jumlahnya dilaporkan jujur ke UI. */
    const resolveLabels = () => {
      const mountRect = mount.getBoundingClientRect();
      const M = 4;
      const live = liveRef.current;
      interface Item {
        node: AgentNode;
        el: HTMLElement;
        rect: DOMRect;
        prio: number;
        dx: number;
        dy: number;
        hidden: boolean;
      }
      const items: Item[] = [];
      st.nodes.forEach((node) => {
        const el = node.label.element as HTMLElement;
        const rect = el.getBoundingClientRect();
        if (rect.width === 0) return;
        const prio =
          live.workingId === node.id ? 0 : live.selectedId === node.id ? 1 : 2;
        items.push({ node, el, rect, prio, dx: 0, dy: 0, hidden: false });
      });
      // Clamp horizontal semua label ke dalam kanvas.
      for (const it of items) {
        const left = it.rect.left - mountRect.left + it.dx;
        const right = left + it.rect.width;
        if (left < M) it.dx += M - left;
        else if (right > mountRect.width - M) it.dx -= right - (mountRect.width - M);
      }
      // Selesaikan tabrakan berdasarkan prioritas, lalu posisi layar.
      items.sort((a, b) => a.prio - b.prio || a.rect.top - b.rect.top);
      const placed: Item[] = [];
      const boxOf = (it: Item) => ({
        l: it.rect.left - mountRect.left + it.dx,
        t: it.rect.top - mountRect.top + it.dy,
        r: it.rect.left - mountRect.left + it.dx + it.rect.width,
        b: it.rect.top - mountRect.top + it.dy + it.rect.height,
      });
      for (const it of items) {
        let guard = 0;
        for (;;) {
          const b = boxOf(it);
          let shift = 0;
          for (const p of placed) {
            const pb = boxOf(p);
            const overlapX = Math.min(b.r, pb.r) - Math.max(b.l, pb.l);
            const overlapY = Math.min(b.b, pb.b) - Math.max(b.t, pb.t);
            if (overlapX > 1 && overlapY > 1) {
              shift = Math.max(shift, b.b - pb.t + 2);
            }
          }
          if (shift === 0) break;
          it.dy -= shift;
          guard += 1;
          if (guard > 6) break;
        }
        const b = boxOf(it);
        if (b.t < M) {
          // Tidak muat digeser ke atas: label prioritas rendah disembunyikan,
          // label prioritas tinggi didorong ke bawah sebisanya.
          if (it.prio === 2) it.hidden = true;
          else it.dy += M - b.t;
        }
        if (!it.hidden) placed.push(it);
      }
      let hiddenCount = 0;
      for (const it of items) {
        if (it.hidden) {
          hiddenCount += 1;
          it.el.style.opacity = "0";
          it.el.style.transform += " scale(0.01)";
        } else {
          it.el.style.opacity = it.node.active ? "1" : "0.55";
          if (it.dx !== 0 || it.dy !== 0) {
            it.el.style.transform += ` translate(${Math.round(it.dx)}px, ${Math.round(it.dy)}px)`;
          }
        }
      }
      if (hiddenCount !== st.lastHidden) {
        st.lastHidden = hiddenCount;
        propsRef.current.onLabelsHidden?.(hiddenCount);
      }
      // Bubble yang tampil: clamp ke dalam kanvas, panah mengikuti karakter.
      st.nodes.forEach((node) => {
        if (!node.bubbleObj.visible) return;
        const el = node.bubbleEl;
        const rect = el.getBoundingClientRect();
        if (rect.width === 0) return;
        let dx = 0;
        const left = rect.left - mountRect.left;
        const right = left + rect.width;
        if (left < M) dx = M - left;
        else if (right > mountRect.width - M) dx = -(right - (mountRect.width - M));
        if (dx !== 0) {
          el.style.transform += ` translate(${Math.round(dx)}px, 0px)`;
        }
        el.style.setProperty("--arrow-left", `calc(50% - ${Math.round(dx)}px)`);
      });
    };

    /* ----- per-frame ----- */
    let last = performance.now();
    let elapsed = 0;
    let raf = 0;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      try {
        const nowMs = performance.now();
        const frameSeconds = (nowMs - last) / 1000;
        const dt = Math.min(frameSeconds, 0.05);
        last = nowMs;
        elapsed += dt;
        const t = elapsed;
        const live = liveRef.current;
        if (!live.ambientPaused) st.idleT += dt;
        const it = st.idleT;
        const sceneCtx = sceneRef.current;

        let anyGaming = false;
        const statuses: Record<number, string> = {};

        st.nodes.forEach((node) => {
          const rig = node.rig;
          // --- tentukan penugasan dari props misi ---
          let want: "idle" | "work" | "standby" | "parked" = "idle";
          if (!node.active) want = "parked";
          else if (live.running && live.workingId === node.id) want = "work";
          else if (live.running) want = "standby";

          if (want === "work" && node.mode !== "work" && node.mode !== "to-work") {
            releaseSpot(node);
            node.justSpawned = false;
            if (node.desk) {
              // Work trips use real elapsed time so they fit inside the mission turn.
              const d = Math.hypot(
                node.desk.chair.x - rig.root.position.x,
                node.desk.chair.z - rig.root.position.z,
              );
              node.hurry = Math.max(4.2, d / 0.85);
              sendTo(node, node.desk.chair.x, node.desk.chair.z, "to-work");
            }
          } else if (
            want === "standby" &&
            node.mode !== "standby" &&
            node.mode !== "to-standby"
          ) {
            releaseSpot(node);
            node.justSpawned = false;
            if (node.desk) sendTo(node, node.desk.standby.x, node.desk.standby.z, "to-standby");
          } else if (want === "parked" && node.mode !== "parked" && node.mode !== "to-standby") {
            releaseSpot(node);
            node.justSpawned = false;
            if (node.desk) sendTo(node, node.desk.standby.x, node.desk.standby.z, "to-standby");
          } else if (want === "idle" && (node.mode === "work" || node.mode === "to-work" || node.mode === "standby" || node.mode === "to-standby" || node.mode === "parked")) {
            node.mode = "idle-stand";
            node.stateUntil = it + rand(0.4, 1.4);
            node.target = null;
          }

          // --- gerak menuju target ---
          const moving =
            node.mode === "idle-walk" || node.mode === "to-work" || node.mode === "to-standby";
          if (moving && node.target) {
            const pos = rig.root.position;
            const dx = node.target.x - pos.x;
            const dz = node.target.z - pos.z;
            const dist = Math.hypot(dx, dz);
            // Menuju meja kerja / posisi siaga: jalan lebih cepat agar agen
            // sempat duduk dan mengetik dalam gilirannya.
            const speed =
              node.mode === "to-work"
                ? node.hurry
                : node.mode === "to-standby"
                  ? 3.2
                  : 2.35;
            if (dist < 0.09) {
              pos.x = node.target.x;
              pos.z = node.target.z;
              if (node.mode === "to-work") {
                node.mode = "work";
                node.targetYaw = node.desk?.chairYaw ?? node.targetYaw;
              } else if (node.mode === "to-standby") {
                node.mode = !node.active || live.running ? "standby" : "parked";
                if (!node.active) node.mode = "parked";
                else if (live.running) node.mode = "standby";
                node.targetYaw = 0;
              } else {
                // tiba di spot aktivitas idle
                arriveIdle(node);
              }
              node.target = null;
            } else {
              const step = Math.min(dist, speed * (node.mode === "to-work" ? frameSeconds : dt));
              pos.x += (dx / dist) * step;
              pos.z += (dz / dist) * step;
              node.targetYaw = Math.atan2(dx, dz);
              node.walkPhase += step * 4.2;
            }
          }

          // --- mesin idle ---
          if (want === "idle" && !live.ambientPaused) {
            if (node.mode === "idle-stand" && it >= node.stateUntil) {
              pickActivity(node);
            } else if (node.mode === "idle-activity" && it >= node.activityUntil) {
              releaseSpot(node);
              node.mode = "idle-stand";
              node.stateUntil = it + rand(1.2, 3.2);
            }
          }
          if (node.mode === "idle-activity" && node.activity === "chat") {
            if (it >= node.nextChatBubble) {
              const partner =
                node.partnerId !== null ? st.nodes.get(node.partnerId) : null;
              if (partner && it < partner.chatBubbleUntil) {
                // Pasangan sedang bicara; tunggu giliran.
                node.nextChatBubble = partner.chatBubbleUntil + rand(0.6, 1.8);
              } else {
                const idx = Math.floor(node.seed * 977 + it) % CHAT_LINES.length;
                node.chatText = CHAT_LINES[idx] ?? CHAT_LINES[0] ?? "";
                node.chatBubbleUntil = it + 3.2;
                node.nextChatBubble = it + rand(5.5, 8.5);
              }
            }
          }

          // --- hadap arah ---
          node.yaw = lerpAngle(node.yaw, node.targetYaw, 1 - Math.exp(-8 * dt));
          rig.root.rotation.y = node.yaw;

          applyPose(node, dt, node.mode === "work" || live.running ? t : it);

          // --- label & bubble ---
          let status: string;
          if (!node.active) status = "Nonaktif";
          else if (node.mode === "work") status = "Bekerja — mengetik";
          else if (node.mode === "to-work") status = "Menuju meja kerja";
          else if (live.running && live.doneIds.has(node.id)) status = "Selesai";
          else if (live.running) status = "Menunggu giliran";
          else if (node.mode === "idle-activity" && node.activity)
            status = ACTIVITY_LABEL[node.activity];
          else if (node.mode === "idle-walk") status = "Berpindah tempat";
          else status = "Santai";
          node.status = status;
          statuses[node.id] = status;
          const short = shortStatus(status);
          if (node.labelStatus.textContent !== short) {
            node.labelStatus.textContent = short;
          }
          // Posisi dasar label; tumpang tindih dan potongan tepi dirapikan
          // oleh collision pass setelah render (lihat resolveLabels).
          const labelY = st.narrow ? 2.02 : 2.1;
          node.label.position.y = labelY;
          node.label.position.x = 0;
          node.bubbleObj.position.y = labelY + 0.92;
          node.bubbleObj.position.x = 0;

          let showBubble = false;
          let bubbleText = "";
          if (live.workingId === node.id && live.bubble) {
            showBubble = true;
            bubbleText = live.bubble;
          } else if (
            node.mode === "idle-activity" &&
            node.activity === "chat" &&
            it < node.chatBubbleUntil
          ) {
            showBubble = true;
            bubbleText = node.chatText;
          }
          node.bubbleObj.visible = showBubble;
          if (showBubble && node.bubbleEl.textContent !== bubbleText) {
            node.bubbleEl.textContent = bubbleText;
          }

          // --- layar meja & penanda ---
          if (node.desk) {
            const targetIntensity = !node.active
              ? 0.1
              : node.mode === "work"
                ? 1.7
                : live.running && live.doneIds.has(node.id)
                  ? 0.9
                  : 0.22;
            const m = node.desk.screenMat;
            m.emissiveIntensity += (targetIntensity - m.emissiveIntensity) * (1 - Math.exp(-6 * dt));
          }
          rig.ring.visible = live.selectedId === node.id || live.workingId === node.id;
          if (node.mode === "idle-activity" && node.activity === "game") anyGaming = true;
        });

        if (sceneCtx) sceneCtx.tvMat.emissiveIntensity = anyGaming ? 0.9 : 0.17;

        const statusJson = JSON.stringify(statuses);
        if (statusJson !== st.lastStatusJson) {
          st.lastStatusJson = statusJson;
          propsRef.current.onStatuses(statuses);
        }

        // Tombol Reset Kamera dari UI.
        if (propsRef.current.cameraResetNonce !== lastResetNonce) {
          lastResetNonce = propsRef.current.cameraResetNonce;
          resetCamera();
        }

        controls.update();
        renderer.render(scene, camera);
        labelRenderer.render(scene, camera);
        resolveLabels();
      } catch {
        // Satu frame gagal tidak boleh mematikan loop.
      }
    };
    loop();

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      renderer.domElement.removeEventListener("pointerdown", onDown);
      renderer.domElement.removeEventListener("pointerup", onUp);
      renderer.domElement.removeEventListener("keydown", onKey);
      controls.dispose();
      const ctxNow = sceneRef.current;
      if (ctxNow) {
        disposeGroup(ctxNow.deckGroup, ctxNow.deckTextures);
        disposeGroup(ctxNow.desksGroup);
        disposeGroup(ctxNow.group);
      }
      renderer.dispose();
      mount.removeChild(renderer.domElement);
      mount.removeChild(labelRenderer.domElement);
      sceneRef.current = null;
      stateRef.current.nodes.clear();
      stateRef.current.claims.clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const ctx = sceneRef.current;
    if (!ctx || ctx.theme === props.theme) return;
    const deck = buildDeck(palette);
    ctx.scene.add(deck.group);
    ctx.scene.remove(ctx.deckGroup);
    disposeGroup(ctx.deckGroup, ctx.deckTextures);
    ctx.deckGroup = deck.group;
    ctx.deckTextures = deck.textures;
    ctx.tvMat = deck.tvMat;
    ctx.theme = props.theme;
  }, [palette, props.theme]);

  /* ----- sinkronkan node agen + meja dengan roster ----- */
  useEffect(() => {
    const ctx = sceneRef.current;
    if (!ctx) return;
    const st = stateRef.current;

    // Bangun ulang meja bila jumlah agen atau tema berubah.
    if (ctx.deskCount !== agents.length || ctx.deskTheme !== props.theme) {
      disposeGroup(ctx.desksGroup);
      ctx.desksGroup.clear();
      ctx.deskInfos = agents.map((a, i) => {
        const { group, info } = buildDesk(i, a.color, palette);
        ctx.desksGroup.add(group);
        return info;
      });
      ctx.deskCount = agents.length;
      ctx.deskTheme = props.theme;
    }

    const seen = new Set<number>();
    agents.forEach((agent, i) => {
      seen.add(agent.id);
      let node = st.nodes.get(agent.id);
      if (!node) {
        const rig = buildCharacter(agent.charKey, agent.color);
        rig.root.scale.setScalar(1.12);
        // Kotak ketuk toleran mengelilingi seluruh tubuh karakter.
        const hitbox = new THREE.Mesh(
          new THREE.BoxGeometry(1.2, 2.3, 1.2),
          hitMaterial,
        );
        hitbox.position.y = 1.15;
        rig.root.add(hitbox);
        rig.root.traverse((o) => {
          o.userData.agentId = agent.id;
        });
        const desk = ctx.deskInfos[i] ?? null;
        const start = desk ? desk.standby : new THREE.Vector3(0, 0, 4);
        rig.root.position.copy(start);
        rig.root.rotation.y = 0;

        const labelEl = document.createElement("div");
        labelEl.className = "plaza-label";
        const nameEl = document.createElement("span");
        nameEl.className = "plaza-label-name";
        const statusEl = document.createElement("span");
        statusEl.className = "plaza-label-status";
        labelEl.appendChild(nameEl);
        labelEl.appendChild(statusEl);
        const label = new CSS2DObject(labelEl);
        label.position.set(0, 2.08, 0);
        rig.root.add(label);

        const bubbleEl = document.createElement("div");
        bubbleEl.className = "plaza-bubble";
        const bubbleObj = new CSS2DObject(bubbleEl);
        bubbleObj.position.set(0, 2.85, 0);
        bubbleObj.visible = false;
        rig.root.add(bubbleObj);

        ctx.group.add(rig.root);
        node = {
          id: agent.id,
          index: i,
          rig,
          label,
          labelName: nameEl,
          labelStatus: statusEl,
          bubbleObj,
          bubbleEl,
          desk,
          mode: agent.active ? "idle-stand" : "parked",
          yaw: 0,
          targetYaw: 0,
          target: null,
          spot: null,
          activity: null,
          activityUntil: 0,
          stateUntil: st.idleT + 0.2 + i * 0.25,
          partnerId: null,
          walkPhase: i * 1.3,
          hurry: 4.2,
          sit: 0,
          seed: (i * 0.37 + 0.13) % 1,
          firstPick: true,
          justSpawned: true,
          chatText: "",
          chatBubbleUntil: 0,
          nextChatBubble: 0,
          status: "",
          active: agent.active,
        };
        st.nodes.set(agent.id, node);
      }
      node.index = i;
      node.desk = ctx.deskInfos[i] ?? null;
      node.active = agent.active;
      node.labelName.textContent = shortName(agent.name);
      // Redupkan agen nonaktif lewat material miliknya sendiri.
      node.rig.mats.forEach((m) => {
        m.transparent = !agent.active;
        m.opacity = agent.active ? 1 : 0.45;
      });
      node.label.element.style.opacity = agent.active ? "1" : "0.55";
    });

    st.nodes.forEach((node, id) => {
      if (!seen.has(id)) {
        if (node.spot && st.claims.get(node.spot.key) === id) {
          st.claims.delete(node.spot.key);
        }
        // Elemen label/bubble CSS2D harus dilepas eksplisit dari DOM:
        // event 'removed' three.js hanya terpicu pada objek yang dicabut
        // langsung, bukan pada keturunannya, jadi tanpa ini label agen
        // yang dihapus akan tertinggal melayang di ruangan.
        node.label.element.remove();
        node.bubbleObj.element.remove();
        ctx.group.remove(node.rig.root);
        disposeGroup(node.rig.root);
        st.nodes.delete(id);
      }
    });
  }, [agents, palette, props.theme]);

  const backdrop = {
    "--deck-halo": palette.halo,
    "--deck-bg": palette.background,
    "--deck-edge": palette.edge,
  } as CSSProperties;
  return <div ref={mountRef} className="plaza-mount" style={backdrop} />;
}
