"use client";

import { Outlines } from "@react-three/drei";
import type { RefObject } from "react";
import * as THREE from "three";

/* Shared look: cel-shaded clay with an ink outline. */

let gradientMap: THREE.DataTexture | null = null;
function toonGradient() {
  if (!gradientMap) {
    gradientMap = new THREE.DataTexture(new Uint8Array([110, 190, 255]), 3, 1, THREE.RedFormat);
    gradientMap.minFilter = THREE.NearestFilter;
    gradientMap.magFilter = THREE.NearestFilter;
    gradientMap.needsUpdate = true;
  }
  return gradientMap;
}

export const KOHL = "#2a1b2d";

export function Toon({ color }: { color: string }) {
  return <meshToonMaterial color={color} gradientMap={toonGradient()} />;
}

export function Ink({ t = 0.022 }: { t?: number }) {
  return <Outlines thickness={t} color={KOHL} />;
}

/* ------------------------------------------------------------------ rig */

export type Rig = {
  root?: THREE.Group;
  body?: THREE.Group;
  head?: THREE.Group;
  armL?: THREE.Group;
  armR?: THREE.Group;
  handR?: THREE.Group;
  legL?: THREE.Group;
  legR?: THREE.Group;
  mouth?: THREE.Mesh;
  browL?: THREE.Mesh;
  browR?: THREE.Mesh;
  eyeL?: THREE.Mesh;
  eyeR?: THREE.Mesh;
};

export type Look = {
  skin: string;
  hair: string;
  top: string;
  bottom: string;
  kind: "doctor" | "patient" | "chemist";
};

export type Mood = "neutral" | "smile" | "worried" | "squint" | "confused";

const set = <K extends keyof Rig>(rig: RefObject<Rig>, k: K) => (o: Rig[K] | null) => {
  if (o && rig.current) rig.current[k] = o;
};

/** A small clay person. Faces +z. Feet at y = 0. */
export function Person({ look, rig, children }: { look: Look; rig: RefObject<Rig>; children?: React.ReactNode }) {
  const saree = look.kind === "patient";
  return (
    <group ref={set(rig, "root")}>
      {saree ? (
        <mesh position={[0, 0.42, 0]} castShadow>
          <cylinderGeometry args={[0.2, 0.36, 0.84, 24]} />
          <Toon color={look.bottom} />
          <Ink />
        </mesh>
      ) : (
        <>
          {(["legL", "legR"] as const).map((k, i) => (
            <group key={k} ref={set(rig, k)} position={[i ? -0.11 : 0.11, 0.8, 0]}>
              <mesh position={[0, -0.36, 0]} castShadow>
                <capsuleGeometry args={[0.085, 0.56, 4, 12]} />
                <Toon color={look.bottom} />
                <Ink />
              </mesh>
              <mesh position={[0, -0.76, 0.06]} castShadow>
                <boxGeometry args={[0.15, 0.08, 0.26]} />
                <Toon color={KOHL} />
              </mesh>
            </group>
          ))}
          {look.kind === "doctor" && (
            <mesh position={[0, 0.66, 0]} castShadow>
              <cylinderGeometry args={[0.25, 0.3, 0.42, 24]} />
              <Toon color={look.top} />
              <Ink />
            </mesh>
          )}
        </>
      )}

      <group ref={set(rig, "body")} position={[0, 0.78, 0]}>
        <mesh position={[0, 0.36, 0]} castShadow>
          <capsuleGeometry args={[0.23, 0.36, 6, 18]} />
          <Toon color={look.top} />
          <Ink />
        </mesh>
        {look.kind === "doctor" && (
          <>
            <mesh position={[0, 0.42, 0.215]}>
              <boxGeometry args={[0.11, 0.34, 0.03]} />
              <Toon color="#4b4fc4" />
            </mesh>
            <mesh position={[0, 0.5, 0.2]} rotation={[-0.25, 0, Math.PI]}>
              <torusGeometry args={[0.15, 0.018, 8, 24, Math.PI]} />
              <Toon color={KOHL} />
            </mesh>
          </>
        )}
        {look.kind === "chemist" && (
          <mesh position={[0, 0.28, 0.2]}>
            <boxGeometry args={[0.36, 0.56, 0.05]} />
            <Toon color="#fffaf1" />
            <Ink t={0.015} />
          </mesh>
        )}
        {saree && (
          <mesh position={[0.02, 0.4, 0.17]} rotation={[0, 0, 0.62]}>
            <boxGeometry args={[0.13, 0.78, 0.06]} />
            <Toon color="#d9412a" />
            <Ink t={0.015} />
          </mesh>
        )}
        <mesh position={[0, 0.8, 0]}>
          <cylinderGeometry args={[0.07, 0.08, 0.14, 12]} />
          <Toon color={look.skin} />
        </mesh>

        {/* arms */}
        {(["armL", "armR"] as const).map((k, i) => (
          <group key={k} ref={set(rig, k)} position={[i ? -0.3 : 0.3, 0.66, 0]}>
            <mesh position={[0, -0.22, 0]} castShadow>
              <capsuleGeometry args={[0.068, 0.34, 4, 12]} />
              <Toon color={look.top} />
              <Ink />
            </mesh>
            <mesh position={[0, -0.47, 0]} castShadow>
              <sphereGeometry args={[0.075, 14, 12]} />
              <Toon color={look.skin} />
              <Ink t={0.015} />
            </mesh>
            {saree && (
              <mesh position={[0, -0.39, 0]} rotation={[Math.PI / 2, 0, 0]}>
                <torusGeometry args={[0.07, 0.014, 6, 16]} />
                <Toon color="#f0a42b" />
              </mesh>
            )}
            {i === 1 && <group ref={set(rig, "handR")} position={[0, -0.5, 0.05]} />}
          </group>
        ))}

        {/* head */}
        <group ref={set(rig, "head")} position={[0, 1.04, 0]}>
          <mesh castShadow>
            <sphereGeometry args={[0.22, 28, 22]} />
            <Toon color={look.skin} />
            <Ink />
          </mesh>
          <mesh position={[0, 0.03, -0.02]} rotation={[-0.35, 0, 0]}>
            <sphereGeometry args={[0.235, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2]} />
            <Toon color={look.hair} />
            <Ink t={0.012} />
          </mesh>
          {saree && (
            <>
              <mesh position={[0, 0.02, -0.25]}>
                <sphereGeometry args={[0.1, 14, 12]} />
                <Toon color={look.hair} />
                <Ink t={0.012} />
              </mesh>
              <mesh position={[0, 0.1, 0.214]}>
                <sphereGeometry args={[0.018, 8, 8]} />
                <meshBasicMaterial color="#d9412a" />
              </mesh>
            </>
          )}
          <mesh position={[0, -0.02, 0.22]}>
            <sphereGeometry args={[0.032, 10, 8]} />
            <Toon color={look.skin} />
          </mesh>
          <mesh ref={set(rig, "eyeL")} position={[0.078, 0.025, 0.19]}>
            <sphereGeometry args={[0.03, 12, 10]} />
            <meshBasicMaterial color={KOHL} />
          </mesh>
          <mesh ref={set(rig, "eyeR")} position={[-0.078, 0.025, 0.19]}>
            <sphereGeometry args={[0.03, 12, 10]} />
            <meshBasicMaterial color={KOHL} />
          </mesh>
          <mesh ref={set(rig, "browL")} position={[0.08, 0.1, 0.195]}>
            <boxGeometry args={[0.085, 0.02, 0.02]} />
            <meshBasicMaterial color={look.hair} />
          </mesh>
          <mesh ref={set(rig, "browR")} position={[-0.08, 0.1, 0.195]}>
            <boxGeometry args={[0.085, 0.02, 0.02]} />
            <meshBasicMaterial color={look.hair} />
          </mesh>
          <mesh ref={set(rig, "mouth")} position={[0, -0.085, 0.2]} rotation={[0, 0, Math.PI]}>
            <torusGeometry args={[0.048, 0.013, 6, 16, Math.PI]} />
            <meshBasicMaterial color={KOHL} />
          </mesh>
          {look.kind !== "patient" && (
            <mesh position={[0, -0.05, 0.205]}>
              <boxGeometry args={[0.13, 0.028, 0.03]} />
              <meshBasicMaterial color={look.hair} />
            </mesh>
          )}
          {look.kind === "doctor" && (
            <group position={[0, 0.025, 0.215]}>
              {[0.078, -0.078].map((x) => (
                <mesh key={x} position={[x, 0, 0]}>
                  <torusGeometry args={[0.055, 0.009, 6, 20]} />
                  <meshBasicMaterial color={KOHL} />
                </mesh>
              ))}
              <mesh>
                <boxGeometry args={[0.05, 0.01, 0.01]} />
                <meshBasicMaterial color={KOHL} />
              </mesh>
            </group>
          )}
        </group>
      </group>
      {children}
    </group>
  );
}

/** Set the face for a mood; talk (0..1) opens and closes the mouth. */
export function face(r: Rig, mood: Mood, talk: number, t: number) {
  const { mouth, browL, browR, eyeL, eyeR } = r;
  if (!mouth || !browL || !browR || !eyeL || !eyeR) return;
  let smile = true, open = 0.35, bl = 0, br = 0, by = 0.1, eye = 1;
  switch (mood) {
    case "smile": open = 1; by = 0.115; break;
    case "worried": smile = false; open = 0.6; bl = -0.4; br = 0.4; by = 0.11; break;
    case "squint": open = 0.3; bl = 0.3; br = -0.3; by = 0.085; eye = 0.25; break;
    case "confused": smile = false; open = 0.45; bl = -0.45; br = 0.12; by = 0.11; break;
  }
  const blink = Math.sin(t * 1.3) > 0.985 ? 0.15 : 1;
  eyeL.scale.y = eyeR.scale.y = eye * blink;
  browL.rotation.z = bl;
  browR.rotation.z = br;
  browL.position.y = by + (mood === "confused" ? 0.03 : 0);
  browR.position.y = by;
  mouth.rotation.z = smile ? Math.PI : 0;
  mouth.position.y = smile ? -0.085 : -0.12;
  const yap = talk > 0 ? 0.5 + 0.9 * Math.abs(Math.sin(t * 13)) * talk : 0;
  mouth.scale.set(1, Math.max(open, yap), 1);
}
