import {
  ContactShadows,
  Edges,
  Environment,
  Grid,
  Html,
  Lightformer,
  Loader,
  OrbitControls,
  useGLTF,
} from "@react-three/drei";
import { Canvas, useThree } from "@react-three/fiber";
import { Suspense, useEffect, useMemo } from "react";
import { Box3, Vector3 } from "three";
import type { PublicProduct } from "@bp/catalog-schema";
import { boxM, layoutSideBySide, type Placed } from "./layout";
import { sceneColors, useTheme } from "./theme";

const modelUrl = (p: PublicProduct) => `/models/${p.model.file}`;

/** One GLB, cloned so the same file can appear more than once. No Draco: our masters are uncompressed (and offline). */
function Model({ placed, onPick }: { placed: Placed; onPick?: (p: PublicProduct) => void }) {
  const { scene } = useGLTF(modelUrl(placed.product), false);
  const obj = useMemo(() => scene.clone(true), [scene]);
  return (
    <primitive
      object={obj}
      position={[placed.x, placed.y, placed.z]}
      onClick={
        onPick
          ? (e: { stopPropagation: () => void }) => {
              e.stopPropagation();
              onPick(placed.product);
            }
          : undefined
      }
    />
  );
}

/** Thin outline of the model's box with its real sizes from the drawing. */
function SizeBox({ placed }: { placed: Placed }) {
  const b = boxM(placed.product);
  const s = placed.product.sizeMm;
  const size: [number, number, number] = [
    b.max[0] - b.min[0],
    b.max[1] - b.min[1],
    b.max[2] - b.min[2],
  ];
  const c: [number, number, number] = [
    placed.x + (b.min[0] + b.max[0]) / 2,
    placed.y + (b.min[1] + b.max[1]) / 2,
    placed.z + (b.min[2] + b.max[2]) / 2,
  ];
  const label =
    "rounded bg-white/90 px-1.5 py-0.5 text-[11px] font-semibold whitespace-nowrap shadow";
  return (
    <group position={c}>
      <mesh>
        <boxGeometry args={size} />
        <meshBasicMaterial visible={false} />
        <Edges color="#2563eb" />
      </mesh>
      <Html position={[0, -size[1] / 2, size[2] / 2]} center className="pointer-events-none">
        <div className={label}>W {s.w}</div>
      </Html>
      <Html position={[size[0] / 2, 0, size[2] / 2]} center className="pointer-events-none">
        <div className={label}>H {s.h}</div>
      </Html>
      <Html position={[size[0] / 2, -size[1] / 2, 0]} center className="pointer-events-none">
        <div className={label}>D {s.d}</div>
      </Html>
    </group>
  );
}

/** Point the camera at a box (port of viewer.html frame()). */
function Frame({ box, dist }: { box: Box3 | null; dist: number }) {
  const camera = useThree((s) => s.camera);
  const controls = useThree((s) => s.controls) as unknown as {
    target: Vector3;
    update: () => void;
  } | null;
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    if (!box || box.isEmpty() || !controls) return;
    const c = box.getCenter(new Vector3());
    const s = box.getSize(new Vector3());
    const r = Math.max(s.x, s.y, s.z, 0.05);
    camera.position.set(c.x + r * 1.2 * dist, c.y + r * 0.7 * dist, c.z + r * 1.6 * dist);
    camera.near = r / 100;
    camera.far = r * 60;
    camera.updateProjectionMatrix();
    controls.target.copy(c);
    controls.update();
    invalidate();
  }, [box, dist, camera, controls, invalidate]);
  return null;
}

function boxOf(placed: Placed[]): Box3 | null {
  if (!placed.length) return null;
  const box = new Box3();
  for (const pl of placed) {
    const b = boxM(pl.product);
    box.expandByPoint(new Vector3(pl.x + b.min[0], pl.y + b.min[1], pl.z + b.min[2]));
    box.expandByPoint(new Vector3(pl.x + b.max[0], pl.y + b.max[1], pl.z + b.max[2]));
  }
  return box;
}

export interface ViewerProps {
  /** One product alone, or null to compare `list` side by side. */
  selected: PublicProduct | null;
  list: PublicProduct[];
  showSizeBox: boolean;
  onPick: (p: PublicProduct) => void;
}

export function Viewer({ selected, list, showSizeBox, onPick }: ViewerProps) {
  const placed = useMemo<Placed[]>(() => {
    if (selected) {
      const b = boxM(selected);
      return [{ product: selected, x: 0, y: -b.min[1], z: 0 }];
    }
    return layoutSideBySide(list);
  }, [selected, list]);
  const box = useMemo(() => boxOf(placed), [placed]);
  const key = placed.map((p) => p.product.id).join(",");
  const bg = sceneColors(useTheme((t) => t.dark)).background;

  return (
    <>
      {/* "demand": only draw when something changes. Keeps weak Intel graphics cool. */}
      <Canvas frameloop="demand" dpr={[1, 1.5]} camera={{ fov: 35, position: [2, 1.5, 3] }}>
        <color attach="background" args={[bg]} />
        <hemisphereLight args={["#ffffff", "#999999", 0.6]} />
        <directionalLight position={[2, 4, 3]} intensity={1.2} />
        {/* Studio reflections for chrome, built locally (no internet HDR files) */}
        <Environment resolution={128} frames={1}>
          <color attach="background" args={["#3a3a3a"]} />
          <Lightformer
            form="rect"
            intensity={2}
            position={[0, 5, 0]}
            rotation-x={Math.PI / 2}
            scale={5}
          />
          <Lightformer
            form="rect"
            intensity={2}
            position={[5, 1.5, 3]}
            rotation-y={-Math.PI / 2}
            scale={[2, 5, 1]}
          />
          <Lightformer
            form="rect"
            intensity={1.5}
            position={[-5, 1.5, 2]}
            rotation-y={Math.PI / 2}
            scale={[2, 5, 1]}
          />
          <Lightformer form="rect" intensity={2} position={[0, 2, -5]} scale={[6, 1, 1]} />
        </Environment>
        <Grid
          infiniteGrid
          cellSize={0.1}
          sectionSize={1}
          cellColor={bg === "#25272b" ? "#3a3c41" : "#d0d0cc"}
          sectionColor={bg === "#25272b" ? "#55575d" : "#a8a8a4"}
          fadeDistance={25}
          position={[0, 0.0005, 0]}
        />
        <Suspense fallback={null}>
          {placed.map((pl) => (
            <Model key={pl.product.id} placed={pl} onPick={selected ? undefined : onPick} />
          ))}
          {showSizeBox && selected && placed[0] && <SizeBox placed={placed[0]} />}
          <ContactShadows
            key={key}
            position={[0, 0.001, 0]}
            opacity={0.35}
            scale={30}
            blur={2}
            far={3}
            resolution={1024}
            frames={1}
          />
        </Suspense>
        <OrbitControls makeDefault enableDamping />
        <Frame box={box} dist={selected ? 1.6 : 1} />
      </Canvas>
      <Loader />
    </>
  );
}
