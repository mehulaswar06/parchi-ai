"use client";

import { Html } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import type { MotionValue } from "motion/react";
import { useEffect, useMemo, useRef } from "react";
import { X } from "lucide-react";
import * as THREE from "three";
import { face, Ink, KOHL, Person, Toon, type Look, type Rig } from "./characters";
import { drawSlip, SLIP_H, SLIP_W, type SlipFonts } from "./slipTexture";
import { cameraX, patientPose, ramp, ROOM, smooth, T, win } from "./timeline";

type P = { progress: MotionValue<number> };

/* ------------------------------------------------------------------ looks */

const DOCTOR: Look = { kind: "doctor", skin: "#b07650", hair: "#2b1c1c", top: "#fbf6ec", bottom: "#4a3549" };
const PATIENT: Look = { kind: "patient", skin: "#c68c64", hair: "#1f1418", top: "#f0a42b", bottom: "#e0a03a" };
const CHEMIST: Look = { kind: "chemist", skin: "#9c6a48", hair: "#241818", top: "#6d8b3a", bottom: "#3f3a52" };

/* ------------------------------------------------------------- bubbles */

type BubbleKind = "say" | "think" | "tag" | "good" | "bad";

/** A DOM bubble pinned in 3D. Visible while p is inside [from, to]; always kept inside the viewport. */
const tmp = new THREE.Vector3();
function Bubble({ progress, at, from, to, kind = "say", side = "right", children }: P & { at: [number, number, number]; from: number; to: number; kind?: BubbleKind; side?: "left" | "right" | "center"; children: React.ReactNode }) {
  const el = useRef<HTMLDivElement>(null);
  const anchor = useRef<THREE.Group>(null);
  useFrame(({ camera, size }) => {
    const o = win(progress.get(), from, to);
    const d = el.current;
    if (!d || !anchor.current) return;
    d.style.opacity = String(o);
    d.style.visibility = o < 0.01 ? "hidden" : "visible";
    if (o < 0.01) return;
    anchor.current.getWorldPosition(tmp).project(camera);
    const sx = ((tmp.x + 1) / 2) * size.width;
    const w = d.offsetWidth;
    const narrow = size.width < 640;
    const s = narrow ? "center" : side;
    const left = s === "left" ? sx - w : s === "center" ? sx - w / 2 : sx;
    const clamped = Math.min(Math.max(left, 10), size.width - w - 10);
    d.style.transform = `translate(${clamped - sx}px, -100%) translateY(${(1 - o) * 10}px) scale(${0.94 + o * 0.06})`;
  });
  const skin =
    kind === "think" ? "border-2 border-dashed border-kohl/60 bg-paper-raised/95 text-kohl"
    : kind === "tag" ? "border-2 border-kohl bg-kohl text-paper-raised"
    : kind === "good" ? "border-2 border-peacock-deep bg-peacock text-paper-raised"
    : kind === "bad" ? "border-2 border-sindoor-deep bg-sindoor text-paper-raised"
    : "border-2 border-kohl bg-paper-raised text-kohl";
  const radius = kind === "say" || kind === "think" ? (side === "left" ? "rounded-[18px] rounded-br-[4px]" : side === "right" ? "rounded-[18px] rounded-bl-[4px]" : "rounded-[18px]") : "rounded-[10px]";
  return (
    <group ref={anchor} position={at}>
    <Html zIndexRange={[30, 10]} style={{ pointerEvents: "none" }}>
      <div ref={el} aria-hidden className="origin-bottom" style={{ opacity: 0, visibility: "hidden" }}>
        <div className={`w-max max-w-[13.5rem] px-3.5 py-2 font-hand text-[17px] leading-snug shadow-[4px_4px_0_rgb(42_27_45/0.85)] sm:max-w-[17rem] sm:text-[19px] ${skin} ${radius}`}>{children}</div>
      </div>
    </Html>
    </group>
  );
}

/* ------------------------------------------------------------------ props */

function Box({ args, at, color, rot, ink = true, cast = true }: { args: [number, number, number]; at: [number, number, number]; color: string; rot?: [number, number, number]; ink?: boolean; cast?: boolean }) {
  return (
    <mesh position={at} rotation={rot} castShadow={cast} receiveShadow>
      <boxGeometry args={args} />
      <Toon color={color} />
      {ink && <Ink t={0.02} />}
    </mesh>
  );
}

function Floor({ x, color, wall, trim }: { x: number; color: string; wall: string; trim: string }) {
  return (
    <group position={[x, 0, 0]}>
      <Box args={[7.4, 0.36, 4.6]} at={[0, -0.18, 0]} color={color} cast={false} />
      <Box args={[7.4, 3.3, 0.24]} at={[0, 1.65, -2.18]} color={wall} cast={false} />
      <Box args={[7.42, 1.0, 0.26]} at={[0, 0.5, -2.17]} color={trim} cast={false} ink={false} />
      <Box args={[0.24, 3.3, 4.6]} at={[-3.58, 1.65, 0]} color={wall} cast={false} />
    </group>
  );
}

function Clinic(props: P) {
  const x = ROOM.clinic;
  return (
    <group>
      <Floor x={x} color="#e8dac2" wall="#cfe5da" trim="#9fcab7" />
      {/* desk, chairs */}
      <Box args={[1.7, 0.1, 1.0]} at={[x - 0.25, 0.8, -0.35]} color="#a8693a" />
      <Box args={[1.6, 0.72, 0.9]} at={[x - 0.25, 0.38, -0.35]} color="#8d5530" />
      <Box args={[0.6, 0.08, 0.6]} at={[x - 1.35, 0.5, -0.55]} color="#4a3549" />
      <Box args={[0.6, 0.7, 0.08]} at={[x - 1.6, 0.85, -0.55]} color="#4a3549" rot={[0, 1.2, 0]} />
      <mesh position={[x + 1.05, 0.2, 0.55]} castShadow>
        <cylinderGeometry args={[0.2, 0.18, 0.4, 18]} />
        <Toon color="#4b4fc4" />
        <Ink />
      </mesh>
      {/* pen stand, files */}
      <Box args={[0.42, 0.08, 0.3]} at={[x - 0.75, 0.89, -0.6]} color="#f0a42b" />
      <Box args={[0.42, 0.08, 0.3]} at={[x - 0.73, 0.97, -0.62]} color="#d9412a" />
      {/* waiting bench + the queue */}
      <Box args={[2.2, 0.1, 0.55]} at={[x + 2.2, 0.45, -1.6]} color="#a8693a" />
      <Queue />
      {/* poster */}
      <Box args={[0.9, 1.15, 0.04]} at={[x - 2.3, 2.0, -2.04]} color="#fffaf1" />
      <Box args={[0.6, 0.12, 0.05]} at={[x - 2.3, 2.35, -2.02]} color="#087569" ink={false} />
      <Box args={[0.6, 0.06, 0.05]} at={[x - 2.3, 2.12, -2.02]} color="#9fcab7" ink={false} />
      <Box args={[0.45, 0.06, 0.05]} at={[x - 2.38, 1.97, -2.02]} color="#9fcab7" ink={false} />
      {/* OPD token board: the one LED in the world */}
      <Html position={[x + 1.1, 2.55, -2.0]} center zIndexRange={[9, 0]} style={{ pointerEvents: "none" }}>
        <div aria-hidden className="led-panel font-led led-glow flex items-baseline gap-3 whitespace-nowrap rounded-[8px] border-[3px] border-kohl px-3 py-1 text-haldi">
          <span className="text-[12px] font-[900] tracking-[0.12em]">OPD 3</span>
          <span className="text-[19px] font-[900]">118</span>
          <span className="text-[12px] font-[900] tracking-[0.12em]">142 WAITING</span>
        </div>
      </Html>
    </group>
  );
}

function Queue() {
  const people = useMemo(
    () => [
      { x: 1.45, top: "#d9412a", skin: "#a8724e", h: 1 },
      { x: 1.95, top: "#4b4fc4", skin: "#c99772", h: 0.92 },
      { x: 2.45, top: "#6d8b3a", skin: "#8c5d3f", h: 1.05 },
      { x: 2.95, top: "#f0a42b", skin: "#b4805c", h: 0.95 },
      { x: 3.4, top: "#a8693a", skin: "#9b6a4a", h: 1 },
    ],
    [],
  );
  const g = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    g.current?.children.forEach((c, i) => { c.rotation.z = Math.sin(clock.elapsedTime * 1.4 + i) * 0.04; });
  });
  return (
    <group ref={g}>
      {people.map((m) => (
        <group key={m.x} position={[ROOM.clinic + m.x, 0.5, -1.6]} scale={m.h}>
          <mesh position={[0, 0.36, 0]} castShadow>
            <capsuleGeometry args={[0.2, 0.3, 4, 12]} />
            <Toon color={m.top} />
            <Ink t={0.018} />
          </mesh>
          <mesh position={[0, 0.88, 0]} castShadow>
            <sphereGeometry args={[0.18, 16, 12]} />
            <Toon color={m.skin} />
            <Ink t={0.018} />
          </mesh>
          <mesh position={[0, 0.92, -0.02]} rotation={[-0.4, 0, 0]}>
            <sphereGeometry args={[0.19, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2]} />
            <Toon color="#241818" />
          </mesh>
        </group>
      ))}
    </group>
  );
}

const SHELF_COLORS = ["#d9412a", "#4b4fc4", "#f0a42b", "#087569", "#fffaf1", "#a8693a", "#6d8b3a", "#e7b9c4"];

function Chemist(props: P) {
  const x = ROOM.chemist;
  const boxes = useMemo(() => {
    const out: { at: [number, number, number]; s: [number, number, number]; c: string }[] = [];
    let k = 7;
    for (const y of [1.25, 1.85, 2.45]) {
      let bx = -1.6;
      while (bx < 1.5) {
        k = (k * 31 + 11) % 97;
        const w = 0.22 + (k % 4) * 0.05;
        const h = 0.22 + (k % 3) * 0.08;
        out.push({ at: [x + bx + w / 2, y + h / 2, -1.85], s: [w, h, 0.32], c: SHELF_COLORS[k % SHELF_COLORS.length] });
        bx += w + 0.04;
      }
    }
    return out;
  }, [x]);
  return (
    <group>
      <Floor x={x} color="#e9d3b1" wall="#f6d79a" trim="#e8b764" />
      {[1.2, 1.8, 2.4].map((y) => <Box key={y} args={[3.6, 0.06, 0.5]} at={[x, y, -1.85]} color="#a8693a" />)}
      {boxes.map((b, i) => <Box key={i} args={b.s} at={b.at} color={b.c} ink={false} />)}
      {/* counter */}
      <Box args={[2.9, 1.0, 0.62]} at={[x, 0.5, -0.25]} color="#c9744a" />
      <Box args={[3.0, 0.08, 0.7]} at={[x, 1.04, -0.25]} color="#fffaf1" />
      {/* green cross */}
      <Box args={[0.5, 0.16, 0.06]} at={[x + 2.6, 2.5, -2.03]} color="#087569" />
      <Box args={[0.16, 0.5, 0.06]} at={[x + 2.6, 2.5, -2.02]} color="#087569" />
      <Html position={[x - 2.45, 2.65, -2.0]} center zIndexRange={[9, 0]} style={{ pointerEvents: "none" }}>
        <div aria-hidden className="whitespace-nowrap rounded-[6px] border-[3px] border-kohl bg-paper-raised px-3 py-0.5 text-center font-sign font-extrabold leading-tight text-kohl">
          <span lang="hi" className="block text-[17px]">दवा दुकान</span>
          <span className="block text-[11px] tracking-[0.14em]">MEDICAL STORE</span>
        </div>
      </Html>
      <FlyingBox {...props} wrong />
      <FlyingBox {...props} />
    </group>
  );
}

/** The strip the chemist hands over: the wrong one today, the right one with Parchi. */
function FlyingBox({ progress, wrong }: P & { wrong?: boolean }) {
  const g = useRef<THREE.Group>(null);
  const x = ROOM.chemist;
  const [a, b] = wrong ? [0.355, 0.385] : [0.85, 0.865];
  const shelf = new THREE.Vector3(x + (wrong ? 0.7 : -0.6), 1.98, -1.8);
  const counter = new THREE.Vector3(x + (wrong ? 0.45 : 0.2), 1.2, -0.15);
  useFrame(() => {
    const p = progress.get();
    const k = smooth(ramp(p, a, b));
    const grp = g.current;
    if (!grp) return;
    const shown = wrong ? p < T.rewind : p > T.parchi;
    grp.visible = shown;
    grp.position.lerpVectors(shelf, counter, k);
    grp.position.y += Math.sin(k * Math.PI) * 0.6;
    grp.rotation.set(0, k * Math.PI * 2 * 0.25, Math.sin(k * Math.PI) * 0.4);
  });
  return (
    <group ref={g}>
      <mesh castShadow>
        <boxGeometry args={[0.5, 0.26, 0.3]} />
        <Toon color="#fffaf1" />
        <Ink t={0.018} />
      </mesh>
      <mesh position={[0, 0.06, 0.152]}>
        <boxGeometry args={[0.5, 0.08, 0.01]} />
        <meshBasicMaterial color={wrong ? "#d9412a" : "#087569"} />
      </mesh>
    </group>
  );
}

function Home({ progress }: P) {
  const x = ROOM.home;
  const hands = useRef<THREE.Group>(null);
  useFrame(() => {
    const p = progress.get();
    // the day runs on: the clock spins while she waits, unsure
    if (hands.current) hands.current.rotation.z = -ramp(p, T.home, T.rewind) * Math.PI * 10;
  });
  return (
    <group>
      <Floor x={x} color="#ead3b4" wall="#f0c2a6" trim="#e09f7f" />
      {/* rug */}
      <Box args={[2.6, 0.03, 1.6]} at={[x + 0.3, 0.02, 0.3]} color="#4b4fc4" cast={false} />
      <Box args={[2.2, 0.035, 1.2]} at={[x + 0.3, 0.025, 0.3]} color="#f0a42b" cast={false} ink={false} />
      {/* charpai */}
      <Box args={[1.9, 0.12, 1.0]} at={[x + 0.55, 0.48, -0.45]} color="#a8693a" />
      <Box args={[1.75, 0.04, 0.85]} at={[x + 0.55, 0.55, -0.45]} color="#e8c98a" ink={false} />
      {[[-0.85, -0.42], [0.85, -0.42], [-0.85, 0.42], [0.85, 0.42]].map(([dx, dz]) => (
        <Box key={`${dx}${dz}`} args={[0.1, 0.48, 0.1]} at={[x + 0.55 + dx, 0.24, -0.45 + dz]} color="#8d5530" />
      ))}
      {/* stool with water */}
      <mesh position={[x - 0.9, 0.25, 0.25]} castShadow>
        <cylinderGeometry args={[0.32, 0.3, 0.5, 18]} />
        <Toon color="#c9744a" />
        <Ink />
      </mesh>
      <mesh position={[x - 0.98, 0.62, 0.2]}>
        <cylinderGeometry args={[0.08, 0.07, 0.22, 14]} />
        <meshToonMaterial color="#bfe5dc" transparent opacity={0.85} />
        <Ink t={0.012} />
      </mesh>
      <Box args={[0.34, 0.05, 0.16]} at={[x - 0.75, 0.53, 0.32]} color="#fffaf1" />
      {/* window */}
      <Box args={[1.2, 1.0, 0.06]} at={[x - 1.9, 2.0, -2.04]} color="#bfe5dc" />
      <Box args={[0.06, 1.0, 0.08]} at={[x - 1.9, 2.0, -2.0]} color="#a8693a" ink={false} />
      {/* clock */}
      <group position={[x + 1.9, 2.35, -2.02]}>
        <mesh rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.32, 0.32, 0.06, 28]} />
          <Toon color="#fffaf1" />
          <Ink />
        </mesh>
        <group ref={hands} position={[0, 0, 0.05]}>
          <mesh position={[0, 0.11, 0]}>
            <boxGeometry args={[0.03, 0.22, 0.01]} />
            <meshBasicMaterial color={KOHL} />
          </mesh>
        </group>
        <mesh position={[0.06, 0, 0.05]} rotation={[0, 0, -Math.PI / 2]}>
          <boxGeometry args={[0.03, 0.14, 0.01]} />
          <meshBasicMaterial color={KOHL} />
        </mesh>
      </group>
      {/* the dose calendar: missed and unsure */}
      <Html position={[x + 0.3, 2.35, -2.0]} center zIndexRange={[9, 0]} style={{ pointerEvents: "none" }}>
        <MissedDoses progress={progress} />
      </Html>
    </group>
  );
}

function MissedDoses({ progress }: P) {
  const el = useRef<HTMLDivElement>(null);
  useFrame(() => {
    const p = progress.get();
    const o = win(p, T.home + 0.035, T.rewind - 0.004);
    if (el.current) { el.current.style.opacity = String(o); el.current.style.visibility = o < 0.01 ? "hidden" : "visible"; }
  });
  const days = ["?", "x", "?", "x", "x", "?", "x", "?", "x", "x"];
  return (
    <div ref={el} aria-hidden className="rounded-[8px] border-[3px] border-kohl bg-paper-raised p-1.5" style={{ opacity: 0 }}>
      <div className="grid grid-cols-5 gap-1">
        {days.map((d, i) => (
          <span key={i} className={`grid h-5 w-5 place-items-center rounded-[4px] font-hand text-[13px] font-bold leading-none ${d === "x" ? "bg-sindoor text-paper-raised" : "border-2 border-dashed border-haldi text-kohl"}`}>{d === "x" ? <X className="h-3.5 w-3.5" strokeWidth={3.5} /> : "?"}</span>
        ))}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- the slip */

function useSlipTextures(fonts: SlipFonts) {
  return useMemo(() => {
    const make = (clean: boolean) => {
      const c = document.createElement("canvas");
      c.width = SLIP_W;
      c.height = SLIP_H;
      drawSlip(c.getContext("2d")!, { write: 1, ghost: 0, flatten: 0, guess: 0, clean: clean ? 1 : 0, approved: clean ? 1 : 0 }, fonts);
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 4;
      return t;
    };
    return { today: make(false), parchi: make(true) };
  }, [fonts]);
}

function SlipPaper({ tex, size = 0.34 }: { tex: { today: THREE.Texture; parchi: THREE.Texture } | null; size?: number }) {
  const m = useRef<THREE.MeshBasicMaterial>(null);
  return (
    <mesh>
      <planeGeometry args={[size * 0.75, size]} />
      <meshBasicMaterial ref={m} map={tex?.today ?? null} side={THREE.DoubleSide} toneMapped={false} />
    </mesh>
  );
}

/* --------------------------------------------------------------- director */

function Cast({ progress, fonts }: P & { fonts: SlipFonts }) {
  const doc = useRef<Rig>({});
  const pat = useRef<Rig>({});
  const che = useRef<Rig>({});
  const deskSlip = useRef<THREE.Group>(null);
  const patSlip = useRef<THREE.Group>(null);
  const cheSlip = useRef<THREE.Group>(null);
  const phone = useRef<THREE.Group>(null);
  const mic = useRef<THREE.Group>(null);
  const patPhone = useRef<THREE.Group>(null);
  const question = useRef<THREE.Group>(null);
  const qEl = useRef<HTMLSpanElement>(null);
  const tex = useSlipTextures(fonts);
  useEffect(() => () => { tex.today.dispose(); tex.parchi.dispose(); }, [tex]);
  const { camera, size } = useThree();

  useFrame(({ clock }) => {
    const p = progress.get();
    const t = clock.elapsedTime;
    const parchi = p > T.rewind + 0.03;

    /* camera: a slow dolly along the street; on phones the room sits higher, captions below */
    const aspect = size.width / size.height;
    const wide = aspect > 1.15;
    const want = wide ? 10.2 : 4.9;
    const dist = Math.min(26, Math.max(10, want / (2 * Math.tan((32 * Math.PI) / 360) * aspect)));
    const cx = cameraX(p) - (wide ? 1.75 : 0);
    const cy = wide ? 1.2 : 0.15;
    camera.position.set(cx, cy + dist * 0.33, dist);
    camera.lookAt(cx, cy, 0);

    /* ---- doctor: seated behind the desk */
    const d = doc.current;
    if (d.root && d.armR && d.armL && d.head && d.legL && d.legR && d.body) {
      d.root.position.set(ROOM.clinic - 1.3, -0.28, -0.6);
      d.root.rotation.y = 0.95;
      d.legL.rotation.x = d.legR.rotation.x = -1.45;
      const talkToday = win(p, 0.015, 0.11);
      const writing = win(p, 0.06, 0.145, 0.004);
      const handing = win(p, 0.148, 0.17, 0.006);
      const talkParchi = win(p, T.parchi + 0.005, T.approve - 0.012);
      const approving = win(p, T.approve - 0.012, T.approve + 0.012, 0.004);
      const handParchi = win(p, T.approve + 0.015, T.walk3 - 0.002, 0.006);
      const nextCall = win(p, 0.17, 0.24) * (parchi ? 0 : 1);
      d.armR.rotation.x = -0.15 - 1.0 * writing - 1.35 * handing - 0.9 * approving - 1.35 * handParchi;
      d.armR.rotation.z = writing * Math.sin(t * 34) * 0.12;
      d.armL.rotation.x = -0.25 - 0.5 * talkToday * (0.5 + 0.5 * Math.sin(t * 3)) - 0.6 * talkParchi * (0.5 + 0.5 * Math.sin(t * 2.4));
      d.head.rotation.x = 0.35 * writing + 0.25 * approving + Math.sin(t * 2) * 0.03;
      d.head.rotation.y = -0.6 * nextCall;
      d.body.rotation.y = -0.35 * nextCall;
      face(d, parchi ? "smile" : writing > 0.5 ? "squint" : "neutral", Math.max(talkToday, talkParchi, nextCall), t);
    }

    /* ---- desk slip: scrawled today, printed and approved with Parchi */
    if (deskSlip.current) {
      const today = p < 0.152;
      const pr = p > T.parchi + 0.02 && p < T.approve + 0.016;
      deskSlip.current.visible = today || pr;
      const m = (deskSlip.current.children[0] as THREE.Mesh).material as THREE.MeshBasicMaterial;
      const want = pr ? tex.parchi : tex.today;
      if (m.map !== want) { m.map = want; m.needsUpdate = true; }
    }
    if (phone.current) phone.current.visible = p > T.rewind + 0.02 && p < T.walk3 + 0.03;
    if (mic.current) {
      const on = win(p, T.parchi + 0.005, T.approve - 0.012);
      mic.current.visible = on > 0.01;
      mic.current.children.forEach((c, i) => {
        const k = (t * 0.9 + i / 3) % 1;
        c.scale.setScalar(0.4 + k * 1.2);
        ((c as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = (1 - k) * on;
      });
    }

    /* ---- patient: walks the day; on rewind she walks it backwards */
    const r = pat.current;
    if (r.root && r.armR && r.armL && r.head && r.body) {
      const [x, z, ry, sit] = patientPose(p);
      const [x2, z2] = patientPose(Math.max(0, p - 0.002));
      const moving = Math.hypot(x - x2, z - z2) > 0.004;
      const bob = moving ? Math.abs(Math.sin(t * 9)) * 0.06 : 0;
      r.root.position.set(x, -0.22 * sit + bob, z);
      r.root.rotation.y = ry;
      r.root.rotation.z = moving ? Math.sin(t * 9) * 0.05 : 0;

      const holdsSlip = (p > 0.155 && p < 0.27) || (p > 0.41 && p < T.rewind) || (p > T.walk3 - 0.005 && p < 0.835) || (p > 0.872 && p < T.home2);
      const reading = win(p, T.home + 0.01, T.rewind - 0.005) + win(p, 0.19, 0.245);
      const listening = win(p, T.home2 + 0.008, 1.2);
      const nod = win(p, 0.09, 0.14) + win(p, T.parchi + 0.02, T.approve - 0.01);
      r.armR.rotation.x = moving ? Math.sin(t * 9) * 0.5 : holdsSlip ? -1.05 - 0.25 * reading : listening > 0.5 ? -2.45 : -0.1;
      r.armR.rotation.z = listening > 0.5 && !holdsSlip ? 0.55 : 0;
      r.armL.rotation.x = moving ? -Math.sin(t * 9) * 0.5 : reading > 0.5 ? -1.1 : -0.1 + 0.15 * sit;
      r.head.rotation.x = 0.35 * reading + Math.sin(t * 6) * 0.12 * nod;
      r.head.rotation.z = (win(p, T.home + 0.02, T.rewind - 0.005) * 0.22 + win(p, 0.2, 0.245) * 0.12) * Math.sin(t * 0.9 + 1);
      const mood = parchi ? "smile" : p > T.home ? "confused" : p > 0.17 ? "worried" : "neutral";
      face(r, mood, win(p, 0.115, 0.14) + win(p, T.home2 + 0.035, 1.2) * 0.6, t);
      if (patSlip.current) {
        patSlip.current.visible = holdsSlip;
        const m = (patSlip.current.children[0] as THREE.Mesh).material as THREE.MeshBasicMaterial;
        const want = parchi ? tex.parchi : tex.today;
        if (m.map !== want) { m.map = want; m.needsUpdate = true; }
      }
      if (patPhone.current) patPhone.current.visible = listening > 0.5 && !holdsSlip;
      if (question.current) {
        const q = win(p, T.home + 0.02, T.rewind - 0.004);
        if (qEl.current) { qEl.current.style.opacity = String(q); qEl.current.style.visibility = q < 0.01 ? "hidden" : "visible"; }
        question.current.position.y = 2.25 + Math.sin(t * 2.5) * 0.06;
        question.current.scale.setScalar(Math.max(0.001, q));
        question.current.rotation.y = Math.sin(t * 1.5) * 0.5;
      }
    }

    /* ---- chemist: squints, guesses, reaches for the shelf */
    const c = che.current;
    if (c.root && c.armR && c.armL && c.head && c.body) {
      c.root.position.set(ROOM.chemist - 0.2, 0, -0.95);
      const reads = win(p, 0.268, 0.35, 0.006) + win(p, 0.835, 0.852, 0.004);
      const reach = win(p, 0.35, 0.385, 0.006) + win(p, 0.852, 0.866, 0.004);
      const hands = win(p, 0.39, 0.415, 0.006) + win(p, 0.867, 0.876, 0.004);
      c.root.rotation.y = Math.PI * reach * 0.85 + 0.25;
      c.armR.rotation.x = -1.15 * reads - 2.6 * reach - 1.2 * hands - 0.05;
      c.armL.rotation.x = -0.7 * hands - 0.05 - 0.3 * reads;
      c.head.rotation.x = 0.28 * reads;
      c.head.rotation.z = (parchi ? 0 : 0.18 * reads) * Math.sin(t * 1.3);
      c.body.rotation.x = 0.12 * reads;
      face(c, parchi ? "smile" : reads > 0.5 ? "squint" : "neutral", win(p, 0.3, 0.345) + win(p, 0.84, 0.855), t);
      if (cheSlip.current) {
        cheSlip.current.visible = reads > 0.5;
        const m = (cheSlip.current.children[0] as THREE.Mesh).material as THREE.MeshBasicMaterial;
        const want = parchi ? tex.parchi : tex.today;
        if (m.map !== want) { m.map = want; m.needsUpdate = true; }
      }
    }
  });

  return (
    <>
      <Person look={DOCTOR} rig={doc} />
      <Person look={PATIENT} rig={pat}>
        <group ref={question} position={[0, 2.25, 0]}>
          <Html center zIndexRange={[30, 10]} style={{ pointerEvents: "none" }}>
            <span ref={qEl} aria-hidden style={{ opacity: 0, visibility: "hidden" }} className="block font-sign text-[64px] font-extrabold leading-none text-sindoor [text-shadow:3px_3px_0_#2a1b2d]">?</span>
          </Html>
        </group>
      </Person>
      <Person look={CHEMIST} rig={che} />
      <HandAttach rig={pat}>
        <group ref={patSlip} rotation={[-0.9, 0, 0]} position={[0, 0.05, 0.1]}><SlipPaper tex={tex} /></group>
        <group ref={patPhone} position={[0, 0.06, 0.02]}>
          <mesh>
            <boxGeometry args={[0.12, 0.22, 0.03]} />
            <Toon color={KOHL} />
          </mesh>
          <mesh position={[0, 0, 0.017]}>
            <planeGeometry args={[0.1, 0.18]} />
            <meshBasicMaterial color="#bfe5dc" />
          </mesh>
        </group>
      </HandAttach>
      <HandAttach rig={che}>
        <group ref={cheSlip} rotation={[-1.1, 0, 0]} position={[0, 0.05, 0.1]}><SlipPaper tex={tex} /></group>
      </HandAttach>
      <group ref={deskSlip} position={[ROOM.clinic - 0.15, 0.86, -0.25]} rotation={[-Math.PI / 2, 0, 0.35]}>
        <SlipPaper tex={tex} size={0.5} />
      </group>
      {/* Parchi: a phone on the desk listening to the doctor */}
      <group ref={phone} position={[ROOM.clinic + 0.25, 0.87, -0.45]}>
        <mesh rotation={[-1.2, 0, 0]} castShadow>
          <boxGeometry args={[0.24, 0.42, 0.04]} />
          <Toon color={KOHL} />
          <Ink t={0.012} />
        </mesh>
        <mesh position={[0, 0.03, 0.01]} rotation={[-1.2, 0, 0]}>
          <planeGeometry args={[0.2, 0.36]} />
          <meshBasicMaterial color="#087569" />
        </mesh>
        <group ref={mic} position={[0, 0.25, 0]}>
          {[0, 1, 2].map((i) => (
            <mesh key={i} rotation={[0, 0, 0]}>
              <torusGeometry args={[0.2, 0.018, 8, 32]} />
              <meshBasicMaterial color="#087569" transparent opacity={0} />
            </mesh>
          ))}
        </group>
      </group>
    </>
  );
}

/** Puts children in a character's right hand, following the arm each frame. */
function HandAttach({ rig, children }: { rig: React.RefObject<Rig>; children: React.ReactNode }) {
  const g = useRef<THREE.Group>(null);
  useFrame(() => {
    const h = rig.current?.handR;
    if (!h || !g.current) return;
    h.updateWorldMatrix(true, false);
    h.matrixWorld.decompose(g.current.position, g.current.quaternion, g.current.scale);
  });
  return <group ref={g}>{children}</group>;
}

/* ---------------------------------------------------------------- the world */

function Lights({ progress }: P) {
  const sun = useRef<THREE.DirectionalLight>(null);
  useFrame(() => {
    const x = cameraX(progress.get());
    if (!sun.current) return;
    sun.current.position.set(x + 4, 9, 7);
    sun.current.target.position.set(x, 0, 0);
    sun.current.target.updateMatrixWorld();
  });
  return (
    <>
      <hemisphereLight args={["#fff4e0", "#c9a77f", 1.6]} />
      <directionalLight
        ref={sun}
        intensity={2.2}
        color="#fff1d6"
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-9}
        shadow-camera-right={9}
        shadow-camera-top={7}
        shadow-camera-bottom={-7}
        shadow-bias={-0.0004}
      />
    </>
  );
}

function Street() {
  return (
    <mesh position={[ROOM.home / 2, -0.1, 1.6]} receiveShadow>
      <boxGeometry args={[ROOM.home + 12, 0.2, 1.1]} />
      <Toon color="#dcc39d" />
      <Ink t={0.02} />
    </mesh>
  );
}

function Lines({ progress }: P) {
  const p = progress;
  return (
    <>
      {/* ---- clinic, today */}
      <Bubble progress={p} at={[ROOM.clinic - 1.1, 2.35, -0.6]} from={0.02} to={0.1} side="left">
        <span lang="hi">पैरासिटामॉल 650… सुबह-रात, खाने के बाद। पाँच दिन।</span>
      </Bubble>
      <Bubble progress={p} at={[ROOM.clinic - 1.1, 2.35, -0.6]} from={0.108} to={0.15} kind="think" side="left">
        <span lang="hi">साफ़ तो लिखा है।</span> <span className="opacity-70">(It&apos;s clear enough.)</span>
      </Bubble>
      <Bubble progress={p} at={[ROOM.clinic + 1.3, 2.05, 0.55]} from={0.1} to={0.145}>
        <span lang="hi">जी, डॉक्टर साहब।</span>
      </Bubble>
      <Bubble progress={p} at={[ROOM.clinic - 1.1, 2.35, -0.6]} from={0.168} to={0.235} side="left">
        <span lang="hi">अगला! टोकन 119!</span>
      </Bubble>
      {/* ---- walking out */}
      <PatientThought progress={p} />
      {/* ---- chemist */}
      <Bubble progress={p} at={[ROOM.chemist - 0.5, 2.55, -0.95]} from={0.285} to={0.35} side="left">
        <span>Para…zol 500?</span> <span lang="hi">हाँ, यही होगा।</span>
      </Bubble>
      <Bubble progress={p} at={[ROOM.chemist - 0.5, 1.5, 0.2]} from={0.39} to={0.43} kind="bad" side="left">
        <span className="block font-sign text-[15px] font-extrabold leading-tight">PARAZOL-D 500</span>
        <span className="block font-text text-[13px] leading-tight">Not what the doctor prescribed</span>
      </Bubble>
      {/* ---- home */}
      <Bubble progress={p} at={[ROOM.home - 0.2, 2.6, 0]} from={T.home + 0.02} to={T.rewind - 0.004} side="left">
        <span lang="hi">खाने से पहले थी या खाने के बाद?</span>
      </Bubble>
      <Bubble progress={p} at={[ROOM.home + 1.1, 2.15, 0]} from={T.home + 0.045} to={T.rewind - 0.004}>
        <span lang="hi">ये दवाई क्यों लेनी थी हमें?</span>
      </Bubble>
      <Bubble progress={p} at={[ROOM.home - 0.5, 1.55, 0.3]} from={T.home + 0.07} to={T.rewind - 0.004} side="left">
        <span lang="hi">तीन दिन या पाँच दिन?</span>
      </Bubble>
      {/* ---- Parchi, clinic */}
      <Bubble progress={p} at={[ROOM.clinic - 1.1, 2.35, -0.6]} from={T.parchi + 0.005} to={T.approve - 0.014} side="left">
        <span lang="hi">पैरासिटामॉल 650, सुबह-रात, खाने के बाद, पाँच दिन।</span>
      </Bubble>
      <Bubble progress={p} at={[ROOM.clinic + 0.3, 1.45, -0.45]} from={T.parchi + 0.025} to={T.approve - 0.012} kind="tag">
        <span className="font-text text-[14px] font-semibold">Parchi is drafting…</span>
      </Bubble>
      <Bubble progress={p} at={[ROOM.clinic + 0.3, 1.45, -0.45]} from={T.approve - 0.008} to={T.walk3 + 0.005} kind="good">
        <span className="font-text text-[14px] font-semibold">Approved by the doctor</span>
      </Bubble>
      {/* ---- Parchi, chemist */}
      <Bubble progress={p} at={[ROOM.chemist - 0.5, 2.55, -0.95]} from={0.836} to={0.86} side="left">
        <span>Paracetamol 650.</span> <span lang="hi">साफ़ लिखा है।</span>
      </Bubble>
      <Bubble progress={p} at={[ROOM.chemist - 0.5, 1.5, 0.2]} from={0.862} to={0.884} kind="good" side="left">
        <span className="block font-sign text-[15px] font-extrabold leading-tight">Paracetamol 650</span>
        <span className="block font-text text-[13px] leading-tight">Matches the printed sheet</span>
      </Bubble>
      {/* ---- Parchi, home */}
      <Bubble progress={p} at={[ROOM.home - 0.15, 2.7, 0]} from={T.home2 + 0.008} to={1.2} kind="good" side="left">
        <span lang="hi">पैरासिटामॉल 650। सुबह एक, रात एक, खाने के बाद। पाँच दिन।</span>
      </Bubble>
      <Bubble progress={p} at={[ROOM.home + 1.15, 2.1, 0]} from={T.home2 + 0.035} to={1.2}>
        <span lang="hi">अब समझ आया।</span>
      </Bubble>
    </>
  );
}

/** Her thought follows her as she walks out: the words she was told, already going. */
function PatientThought({ progress }: P) {
  const g = useRef<THREE.Group>(null);
  useFrame(() => {
    const [x, z] = patientPose(progress.get());
    g.current?.position.set(x + 0.25, 2.3, z);
  });
  return (
    <group ref={g}>
      <Bubble progress={progress} at={[0, 0, 0]} from={0.19} to={0.255} kind="think">
        <span lang="hi">सुबह?… या रात?</span> <span lang="hi" className="opacity-60">खाने से पहले…?</span>
      </Bubble>
    </group>
  );
}

export default function World({ progress, fonts }: P & { fonts: SlipFonts }) {
  return (
    <Canvas shadows dpr={[1, 2]} camera={{ position: [0, 5, 12], fov: 32, near: 0.5, far: 80 }} gl={{ antialias: true, alpha: true }} aria-hidden>
      <Lights progress={progress} />
      <Clinic progress={progress} />
      <Chemist progress={progress} />
      <Home progress={progress} />
      <Street />
      <Cast progress={progress} fonts={fonts} />
      <Lines progress={progress} />
    </Canvas>
  );
}
