import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

// Keep the existing persisted IDs so saved theme preferences remain valid.
export type SceneTheme = "fuji" | "burj" | "space";

export const DECK_THEMES = {
  fuji: {
    name: "Embun", background: "#c0d4dd", halo: "#e4eef0", edge: "#7895a6",
    deck: "#a6bdc8", base: "#2c434f", surface: "#e1e9ea", zone: "#819fac",
    line: "#345b6c", accent: "#77dbc5", screen: "#5ad3c1", fabric: "#456c79",
  },
  burj: {
    name: "Senja", background: "#d6c4b7", halo: "#f1e4d8", edge: "#ac9280",
    deck: "#c0ab9a", base: "#4b3934", surface: "#f0dfce", zone: "#ab8978",
    line: "#754e41", accent: "#ffd6a5", screen: "#ffb782", fabric: "#825c51",
  },
  space: {
    name: "Grafit", background: "#293944", halo: "#637782", edge: "#202b34",
    deck: "#78909b", base: "#233740", surface: "#cad8da", zone: "#557680",
    line: "#2a4f60", accent: "#91e7de", screen: "#73dcdf", fabric: "#385e70",
  },
} satisfies Record<SceneTheme, Record<string, string>>;

export const DECK_WIDTH = 22;
export const DECK_DEPTH = 15.2;
const DESK_COLUMNS = [2.55, 0, -2.55, 5.1, -5.1, 7.65, -7.65, -9.85] as const;
export const COMMS = { x: 0, z: -6.47 };
export const LOUNGE = { x: -6.65, z: 4.55, screenX: -9.65 };
export const COFFEE_TABLE = { x: 6.15, z: 4.6 };

export interface DeskInfo {
  chair: THREE.Vector3;
  chairYaw: number;
  standby: THREE.Vector3;
  screenMat: THREE.MeshStandardMaterial;
}

type Palette = (typeof DECK_THEMES)[SceneTheme];

function matte(color: string, roughness = 0.82) {
  return new THREE.MeshStandardMaterial({ color, roughness });
}

function form(w: number, h: number, d: number, radius: number, material: THREE.Material,
  x = 0, y = 0, z = 0) {
  const geometry = radius > 0
    ? new RoundedBoxGeometry(w, h, d, 1, radius)
    : new THREE.BoxGeometry(w, h, d);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

function cylinder(top: number, bottom: number, height: number, material: THREE.Material,
  x: number, y: number, z: number) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(top, bottom, height, 24), material);
  mesh.position.set(x, y, z);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

function panelScreen(width: number, height: number, palette: Palette, frame: THREE.Material) {
  const group = new THREE.Group();
  const screenMat = new THREE.MeshStandardMaterial({ color: palette.base, emissive: palette.screen, emissiveIntensity: 0.17, roughness: 0.55 });
  group.add(form(width + 0.12, height + 0.12, 0.08, 0.035, frame));
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(width, height), screenMat);
  screen.position.z = 0.043;
  group.add(screen);
  return { group, screenMat };
}

export function buildDesk(index: number, color: string, palette: Palette) {
  const back = index < DESK_COLUMNS.length;
  const x = DESK_COLUMNS[index % DESK_COLUMNS.length] ?? 0;
  const z = back ? -4.6 : -0.4;
  const direction = back ? 1 : -1;
  const group = new THREE.Group();
  group.position.set(x, 0, z);
  if (!back) group.rotation.y = Math.PI;

  const shell = matte(palette.surface);
  const frame = matte(palette.base, 0.68);
  const fabric = matte(palette.fabric);
  const marker = matte(color);
  group.add(
    form(2.02, 0.14, 1.04, 0.065, shell, 0, 0.71),
    form(0.12, 0.66, 0.75, 0.05, frame, -0.84, 0.33),
    form(0.12, 0.66, 0.75, 0.05, frame, 0.84, 0.33),
    form(1.58, 0.028, 0.022, 0, marker, 0, 0.71, 0.525),
    form(0.72, 0.028, 0.26, 0.013, frame, 0, 0.795, 0.14),
    form(0.09, 0.026, 0.15, 0.012, frame, 0.51, 0.793, 0.16),
    form(0.18, 0.31, 0.11, 0.04, frame, 0, 0.92, -0.26),
  );
  const screen = panelScreen(0.9, 0.42, palette, frame);
  screen.group.position.set(0, 1.13, -0.26);
  group.add(screen.group);

  const chair = new THREE.Group();
  chair.position.z = 0.97;
  chair.add(
    form(0.61, 0.13, 0.51, 0.06, fabric, 0, 0.47),
    form(0.55, 0.34, 0.10, 0.048, fabric, 0, 0.64, 0.22),
    cylinder(0.06, 0.06, 0.37, frame, 0, 0.225, 0),
    cylinder(0.23, 0.25, 0.06, frame, 0, 0.05, 0),
  );
  group.add(chair);

  const info: DeskInfo = {
    chair: new THREE.Vector3(x, 0, z + direction * 0.97),
    chairYaw: back ? Math.PI : 0,
    standby: new THREE.Vector3(x, 0, z + direction * 1.46),
    screenMat: screen.screenMat,
  };
  return { group, info };
}

function commandDisplay(palette: Palette) {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 272;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#142a34";
    ctx.fillRect(0, 0, 1024, 272);
    ctx.fillStyle = palette.accent;
    ctx.fillRect(44, 50, 8, 65);
    ctx.font = "600 25px monospace";
    ctx.fillText("SPACE 3D AGEN  /  01", 75, 67);
    ctx.fillStyle = "#edf7f7";
    ctx.font = "700 63px sans-serif";
    ctx.fillText("MISSION DECK", 72, 142);
    ctx.fillStyle = "#acc2ca";
    ctx.font = "25px monospace";
    ctx.fillText("OPERASI   /   SIMULASI LOKAL", 75, 208);
    ctx.strokeStyle = "#44616a";
    ctx.lineWidth = 2;
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      ctx.moveTo(750, 56 + i * 45);
      ctx.lineTo(972, 56 + i * 45);
      ctx.stroke();
    }
    ctx.strokeStyle = palette.accent;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(758, 180);
    ctx.lineTo(810, 143);
    ctx.lineTo(846, 154);
    ctx.lineTo(900, 105);
    ctx.lineTo(960, 79);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function deckShadow() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const gradient = ctx.createRadialGradient(64, 64, 20, 64, 64, 62);
    gradient.addColorStop(0, "rgba(13, 31, 40, 0.36)");
    gradient.addColorStop(0.65, "rgba(13, 31, 40, 0.21)");
    gradient.addColorStop(1, "rgba(13, 31, 40, 0)");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 128, 128);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(DECK_WIDTH * 1.42, DECK_DEPTH * 1.4),
    new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, toneMapped: false }),
  );
  mesh.position.y = -0.68;
  mesh.rotation.x = -Math.PI / 2;
  return { mesh, texture };
}

export function buildDeck(palette: Palette) {
  const group = new THREE.Group();
  const base = matte(palette.base);
  const deck = matte(palette.deck);
  const shell = matte(palette.surface);
  const zone = matte(palette.zone);
  const line = matte(palette.line);
  const seat = matte(palette.fabric);
  const marker = new THREE.MeshBasicMaterial({ color: palette.accent, toneMapped: false });
  const shadow = deckShadow();
  group.add(
    shadow.mesh,
    form(DECK_WIDTH + 0.32, 0.45, DECK_DEPTH + 0.32, 0.21, base, 0, -0.32),
    form(DECK_WIDTH, 0.19, DECK_DEPTH, 0.09, deck, 0, -0.095),
  );
  for (const x of [-DECK_WIDTH / 2 + 0.18, DECK_WIDTH / 2 - 0.18]) {
    group.add(form(0.04, 0.008, DECK_DEPTH - 0.68, 0, line, x, 0.002));
  }
  for (const z of [-DECK_DEPTH / 2 + 0.18, DECK_DEPTH / 2 - 0.18]) {
    group.add(form(DECK_WIDTH - 0.68, 0.008, 0.04, 0, line, 0, 0.002, z));
    for (const x of [-8.9, -8.2, 8.2, 8.9]) {
      group.add(form(0.48, 0.055, 0.016, 0, marker, x, -0.28, Math.sign(z) * (DECK_DEPTH / 2 + 0.164)));
    }
  }
  group.add(
    form(DECK_WIDTH - 1.05, 0.016, 5.35, 0.007, zone, 0, 0.004, -2.57),
    form(0.032, 0.012, 4.9, 0, line, -3.05, 0.003, 4.13),
    form(0.032, 0.012, 4.9, 0, line, 3.05, 0.003, 4.13),
    form(5.3, 0.016, 4.15, 0.007, zone, -7.05, 0.004, 4.55),
    form(4.75, 0.016, 4.15, 0.007, zone, 6.05, 0.004, 4.55),
  );
  for (const x of [-3.05, 3.05]) {
    group.add(form(0.12, 0.015, 0.72, 0, marker, x, 0.005, 1.8));
  }
  const sign = commandDisplay(palette);
  group.add(
    form(7.25, 0.33, 0.78, 0.145, base, COMMS.x, 0.165, COMMS.z),
    form(7.1, 1.92, 0.28, 0.13, base, COMMS.x, 1.27, COMMS.z),
    form(7.13, 0.045, 0.028, 0, marker, COMMS.x, 0.39, COMMS.z + 0.16),
  );
  const display = new THREE.Mesh(
    new THREE.PlaneGeometry(6.64, 1.764),
    new THREE.MeshBasicMaterial({ map: sign, toneMapped: false }),
  );
  display.position.set(COMMS.x, 1.28, COMMS.z + 0.145);
  group.add(display);

  const sofa = new THREE.Group();
  sofa.position.set(LOUNGE.x, 0, LOUNGE.z);
  sofa.rotation.y = Math.PI / 2;
  sofa.add(
    form(2.72, 0.37, 1.0, 0.15, base, 0, 0.185),
    form(2.53, 0.16, 0.85, 0.075, seat, 0, 0.44, -0.04),
    form(2.55, 0.48, 0.22, 0.10, seat, 0, 0.55, 0.42),
  );
  group.add(sofa, form(0.69, 0.57, 2.1, 0.13, shell, LOUNGE.screenX, 0.285, LOUNGE.z));
  const media = panelScreen(1.48, 0.74, palette, base);
  media.group.position.set(LOUNGE.screenX, 0.96, LOUNGE.z);
  media.group.rotation.y = Math.PI / 2;
  group.add(media.group);

  const { x, z } = COFFEE_TABLE;
  group.add(
    cylinder(0.8, 0.8, 0.12, shell, x, 0.62, z),
    cylinder(0.2, 0.29, 0.57, base, x, 0.285, z),
    cylinder(0.30, 0.28, 0.027, line, x, 0.693, z),
    cylinder(0.099, 0.072, 0.133, shell, x - 0.14, 0.767, z),
    cylinder(0.099, 0.072, 0.133, seat, x + 0.14, 0.767, z),
    form(0.94, 0.82, 2.26, 0.11, base, 9.1, 0.41, 4.53),
    form(0.96, 0.11, 2.32, 0.052, shell, 9.1, 0.84, 4.53),
    form(0.60, 0.40, 0.56, 0.07, line, 9.14, 1.095, 4.33),
    form(0.017, 0.05, 0.10, 0, marker, 8.832, 1.18, 4.38),
  );

  return { group, tvMat: media.screenMat, textures: [sign, shadow.texture] };
}
