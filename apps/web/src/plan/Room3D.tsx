import { Edges, Environment, Lightformer, OrbitControls, useGLTF } from "@react-three/drei";
import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { Component, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { MathUtils, Raycaster, Vector2, type Group, type MeshStandardMaterial } from "three";
import type { PublicProduct } from "@bp/catalog-schema";
import {
  WALLS,
  doorSwing,
  dropItem,
  itemElevation,
  moveItem,
  partitionRect,
  placeOnWall,
  soilPoint,
  wallBehind,
  type CheckResult,
  type Opening,
  type PlacedItem,
  type Plan,
  type WallSide,
} from "@bp/planner-core";
import { sceneColors, useTheme } from "../theme";
import { usePlanStore } from "./store";
import {
  M,
  dragsOnWall,
  hitFloor,
  hitWalls,
  itemBox,
  modelPlacement,
  wallFaces,
  wallPieces,
} from "./roomMath";

export type ViewMode = "orbit" | "walk";

// ---------------- products ----------------

/** If a GLB fails to load, show a plain box instead of breaking the whole room. */
class ModelBoundary extends Component<
  { fallback: ReactNode; children: ReactNode },
  { failed: boolean }
> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

function Glb({ file }: { file: string }) {
  const { scene } = useGLTF(`/models/${file}`, false);
  const obj = useMemo(() => scene.clone(true), [scene]);
  return <primitive object={obj} />;
}

function PlainBox({ it }: { it: PlacedItem }) {
  const b = itemBox(it, undefined);
  return (
    <mesh position={[0, b.s[1] / 2, 0]}>
      <boxGeometry args={[M(it.w), b.s[1], M(it.d)]} />
      <meshStandardMaterial color="#cccccc" />
    </mesh>
  );
}

function Item3D({
  it,
  product,
  onDown,
}: {
  it: PlacedItem;
  product: PublicProduct | undefined;
  onDown: (e: ThreeEvent<PointerEvent>, it: PlacedItem) => void;
}) {
  if (it.kind === "shower-area") {
    return (
      <mesh
        position={[M(it.x), 0.003, M(it.y)]}
        rotation-x={-Math.PI / 2}
        onPointerDown={(e) => onDown(e, it)}
      >
        <planeGeometry args={[M(it.rot % 180 ? it.d : it.w), M(it.rot % 180 ? it.w : it.d)]} />
        <meshStandardMaterial color="#bfdbfe" transparent opacity={0.7} />
      </mesh>
    );
  }
  const { position, rotationY } = modelPlacement(it, product);
  return (
    <group position={position} rotation-y={rotationY} onPointerDown={(e) => onDown(e, it)}>
      {product ? (
        <ModelBoundary fallback={<PlainBox it={it} />}>
          <Suspense fallback={<PlainBox it={it} />}>
            <Glb file={product.model.file} />
          </Suspense>
        </ModelBoundary>
      ) : (
        <PlainBox it={it} />
      )}
    </group>
  );
}

function Outline({
  it,
  product,
  color,
}: {
  it: PlacedItem;
  product: PublicProduct | undefined;
  color: string;
}) {
  const b = itemBox(it, product);
  return (
    <mesh position={b.c} raycast={() => null}>
      <boxGeometry args={[b.s[0] + 0.01, b.s[1] + 0.01, b.s[2] + 0.01]} />
      <meshBasicMaterial visible={false} />
      <Edges color={color} />
    </mesh>
  );
}

// ---------------- room shell ----------------

/** Walls with gaps for doors/windows. Walls between the camera and the room fade out. */
function Walls({ plan, mode, color }: { plan: Plan; mode: ViewMode; color: string }) {
  const mats = useRef<Partial<Record<WallSide, MeshStandardMaterial[]>>>({});
  useFrame(({ camera }) => {
    for (const w of WALLS) {
      const fade = mode === "orbit" && wallFaces(plan, w, camera.position.x, camera.position.z);
      for (const m of mats.current[w] ?? []) {
        m.opacity = fade ? 0.12 : 1;
        m.depthWrite = !fade;
      }
    }
  });
  const T = M(plan.room.wallThickness);
  const H = M(plan.room.height);
  const W = M(plan.room.width);
  const L = M(plan.room.length);
  return (
    <group>
      {WALLS.map((w) => {
        mats.current[w] = [];
        return wallPieces(plan, w).map((b, i) => (
          <mesh key={`${w}${i}`} position={b.c} raycast={() => null}>
            <boxGeometry args={b.s} />
            <meshStandardMaterial
              ref={(m) => {
                if (m && !mats.current[w]!.includes(m)) mats.current[w]!.push(m);
              }}
              color={color}
              roughness={0.9}
              transparent
            />
          </mesh>
        ));
      })}
      {/* corner posts */}
      {(
        [
          [-T / 2, -T / 2, "top"],
          [W + T / 2, -T / 2, "top"],
          [-T / 2, L + T / 2, "bottom"],
          [W + T / 2, L + T / 2, "bottom"],
        ] as const
      ).map(([x, z, w], i) => (
        <mesh key={`c${i}`} position={[x, H / 2, z]} raycast={() => null}>
          <boxGeometry args={[T, H, T]} />
          <meshStandardMaterial
            ref={(m) => {
              if (m && !mats.current[w]!.includes(m)) mats.current[w]!.push(m);
            }}
            color={color}
            transparent
          />
        </mesh>
      ))}
    </group>
  );
}

function Floor({ plan, color }: { plan: Plan; color: string }) {
  const W = M(plan.room.width);
  const L = M(plan.room.length);
  return (
    <mesh position={[W / 2, 0, L / 2]} rotation-x={-Math.PI / 2} raycast={() => null}>
      <planeGeometry args={[W, L]} />
      <meshStandardMaterial color={color} roughness={0.8} />
    </mesh>
  );
}

/** A door leaf that swings open/closed when clicked. */
function Door({ plan, o, mode }: { plan: Plan; o: Opening; mode: ViewMode }) {
  const [open, setOpen] = useState(false);
  const leafMat = useRef<MeshStandardMaterial>(null);
  const t = useRef(0);
  const g = useRef<Group>(null);
  const invalidate = useThree((s) => s.invalidate);
  const d = doorSwing(plan.room, o);
  // angle of a plan direction (dx, dy) as a three.js Y rotation of local +X
  const ang = (v: [number, number]) => Math.atan2(-v[1], v[0]);
  const closedA = ang(d.a);
  let openA = ang(d.n);
  if (openA - closedA > Math.PI) openA -= 2 * Math.PI;
  if (closedA - openA > Math.PI) openA += 2 * Math.PI;
  useFrame(({ camera }, dt) => {
    // seen from outside its wall (overview), the door fades like the wall so it doesn't block the view
    const fade = mode === "orbit" && wallFaces(plan, o.wall, camera.position.x, camera.position.z);
    if (leafMat.current) {
      leafMat.current.opacity = fade ? 0.15 : 1;
      leafMat.current.depthWrite = !fade;
    }
    const target = open ? 1 : 0;
    if (Math.abs(t.current - target) < 0.001) return;
    t.current = MathUtils.damp(t.current, target, 8, dt);
    if (Math.abs(t.current - target) < 0.002) t.current = target;
    if (g.current) g.current.rotation.y = closedA + (openA - closedA) * t.current;
    invalidate();
  });
  const w = M(o.width) - 0.02;
  const h = M(o.height) - 0.01;
  return (
    <group position={[M(d.H[0]), 0, M(d.H[1])]}>
      <group
        ref={g}
        rotation-y={closedA}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
          invalidate();
        }}
      >
        <group position={[w / 2, h / 2, 0]}>
          <mesh>
            <boxGeometry args={[w, h, 0.04]} />
            <meshStandardMaterial ref={leafMat} color="#8a6a4a" roughness={0.6} transparent />
          </mesh>
          <mesh position={[w / 2 - 0.08, 0, 0.035]}>
            <boxGeometry args={[0.12, 0.025, 0.025]} />
            <meshStandardMaterial color="#c9c9c9" metalness={0.9} roughness={0.2} />
          </mesh>
        </group>
      </group>
    </group>
  );
}

function WindowGlass({ plan, o }: { plan: Plan; o: Opening }) {
  const T = M(plan.room.wallThickness);
  const along = M(o.pos);
  const y = M(o.sill + o.height / 2);
  const pos: Record<WallSide, [number, number, number]> = {
    top: [along, y, -T / 2],
    bottom: [along, y, M(plan.room.length) + T / 2],
    left: [-T / 2, y, along],
    right: [M(plan.room.width) + T / 2, y, along],
  };
  const horiz = o.wall === "top" || o.wall === "bottom";
  return (
    <mesh position={pos[o.wall]} raycast={() => null}>
      <boxGeometry
        args={horiz ? [M(o.width), M(o.height), 0.01] : [0.01, M(o.height), M(o.width)]}
      />
      <meshStandardMaterial
        color="#bcdcf0"
        transparent
        opacity={0.35}
        metalness={0.2}
        roughness={0.05}
      />
    </mesh>
  );
}

function Partitions({ plan, onDown }: { plan: Plan; onDown: (id: string) => void }) {
  return (
    <>
      {plan.partitions.map((pt) => {
        const r = partitionRect(plan.room, pt);
        const glass = pt.kind === "glass";
        return (
          <mesh
            key={pt.id}
            position={[M((r.x0 + r.x1) / 2), M(pt.height) / 2, M((r.y0 + r.y1) / 2)]}
            onPointerDown={(e) => {
              // Glass is see-through: select it, but let the click carry on to anything
              // behind it (that item then wins). A solid wall stops the click.
              if (!glass) e.stopPropagation();
              onDown(pt.id);
            }}
          >
            <boxGeometry
              args={[
                Math.max(M(r.x1 - r.x0), 0.008),
                M(pt.height),
                Math.max(M(r.y1 - r.y0), 0.008),
              ]}
            />
            {glass ? (
              <meshStandardMaterial
                color="#cfe8f5"
                transparent
                opacity={0.28}
                roughness={0.05}
                metalness={0.1}
                depthWrite={false}
              />
            ) : (
              <meshStandardMaterial color="#e4e0d8" roughness={0.9} />
            )}
          </mesh>
        );
      })}
    </>
  );
}

function Services({ plan }: { plan: Plan }) {
  const sp = soilPoint(plan);
  return (
    <>
      {sp && (
        <mesh position={[M(sp[0]), 0.02, M(sp[1])]} raycast={() => null}>
          <cylinderGeometry args={[0.055, 0.055, 0.04, 24]} />
          <meshStandardMaterial color="#9a5b2a" />
        </mesh>
      )}
      {plan.drain && (
        <mesh position={[M(plan.drain.x), 0.004, M(plan.drain.y)]} raycast={() => null}>
          <cylinderGeometry args={[0.075, 0.075, 0.006, 24]} />
          <meshStandardMaterial color="#9aa0a6" metalness={0.8} roughness={0.3} />
        </mesh>
      )}
    </>
  );
}

// ---------------- dragging items in 3D ----------------

type Drag3D =
  | { id: string; how: "wall"; dAlong: number; dHeight: number }
  | { id: string; how: "floor"; planeY: number; dx: number; dz: number };

function useDrag(plan: Plan, mode: ViewMode) {
  const { camera, gl, controls, invalidate } = useThree();
  const drag = useRef<Drag3D | null>(null);
  const planRef = useRef(plan);
  planRef.current = plan;
  const { select, dragStart, dragMove, dragEnd } = usePlanStore();

  const rayFrom = (clientX: number, clientY: number) => {
    const r = gl.domElement.getBoundingClientRect();
    const ndc = new Vector2(
      ((clientX - r.left) / r.width) * 2 - 1,
      -((clientY - r.top) / r.height) * 2 + 1,
    );
    const rc = new Raycaster();
    rc.setFromCamera(ndc, camera);
    const o = rc.ray.origin;
    const d = rc.ray.direction;
    return {
      o: [o.x, o.y, o.z] as [number, number, number],
      d: [d.x, d.y, d.z] as [number, number, number],
    };
  };

  const setControls = (on: boolean) => {
    if (controls) (controls as unknown as { enabled: boolean }).enabled = on;
  };

  const onDown = (e: ThreeEvent<PointerEvent>, it: PlacedItem) => {
    e.stopPropagation();
    if (e.shiftKey || e.ctrlKey || e.metaKey) {
      select(it.id, true); // add to the selection for "Line up"
      return;
    }
    select(it.id);
    if (mode !== "orbit" || e.button !== 0 || usePlanStore.getState().meta?.locked) return;
    const p = planRef.current;
    if (dragsOnWall(it)) {
      const wall = wallBehind(p.room, it) ?? "top";
      const { o, d } = rayFrom(e.clientX, e.clientY);
      const hit = hitWalls(p, o, d);
      const along = wall === "top" || wall === "bottom" ? it.x : it.y;
      drag.current = {
        id: it.id,
        how: "wall",
        dAlong: hit && hit.wall === wall ? hit.along - along : 0,
        dHeight: hit && hit.wall === wall ? hit.height - itemElevation(it) : 0,
      };
    } else {
      const planeY = e.point.y;
      const hit = hitFloor(
        [e.ray.origin.x, e.ray.origin.y, e.ray.origin.z],
        [e.ray.direction.x, e.ray.direction.y, e.ray.direction.z],
        planeY,
      );
      drag.current = {
        id: it.id,
        how: "floor",
        planeY,
        dx: hit ? hit[0] - it.x : 0,
        dz: hit ? hit[1] - it.y : 0,
      };
    }
    setControls(false);
    dragStart();
  };

  useEffect(() => {
    const move = (ev: PointerEvent) => {
      const dr = drag.current;
      if (!dr) return;
      const { o, d } = rayFrom(ev.clientX, ev.clientY);
      if (dr.how === "wall") {
        const hit = hitWalls(planRef.current, o, d);
        if (hit)
          dragMove((p) =>
            placeOnWall(p, dr.id, hit.wall, hit.along - dr.dAlong, hit.height - dr.dHeight),
          );
      } else {
        const hit = hitFloor(o, d, dr.planeY);
        if (hit) dragMove((p) => moveItem(p, dr.id, hit[0] - dr.dx, hit[1] - dr.dz));
      }
      invalidate();
    };
    const up = () => {
      const dr = drag.current;
      if (!dr) return;
      drag.current = null;
      setControls(true);
      dragEnd(dr.how === "floor" ? (p) => dropItem(p, dr.id) : undefined);
      invalidate();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camera, gl, controls]);

  return onDown;
}

// ---------------- walk inside ----------------

const KEYS: Record<string, "f" | "b" | "l" | "r"> = {
  w: "f",
  arrowup: "f",
  s: "b",
  arrowdown: "b",
  a: "l",
  arrowleft: "l",
  d: "r",
  arrowright: "r",
};

/** First-person walking: W/A/S/D or arrows to walk, drag to look around. Stays inside the room. */
function WalkControls({ plan }: { plan: Plan }) {
  const { camera, gl, invalidate } = useThree();
  const yaw = useRef(0);
  const pitch = useRef(0);
  const keys = useRef(new Set<string>());
  const look = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const door = plan.openings.find((o) => o.type === "door");
    // start just inside the door, looking into the room; else in the middle
    let x = M(plan.room.width / 2);
    let z = M(plan.room.length / 2);
    yaw.current = 0;
    if (door) {
      const s = doorSwing(plan.room, door);
      const mid: [number, number] = [
        s.H[0] + (s.a[0] * door.width) / 2,
        s.H[1] + (s.a[1] * door.width) / 2,
      ];
      x = M(mid[0] + s.n[0] * 450);
      z = M(mid[1] + s.n[1] * 450);
      yaw.current = Math.atan2(-s.n[0], -s.n[1]);
    }
    camera.position.set(x, 1.6, z);
    pitch.current = -0.12;
    camera.rotation.set(pitch.current, yaw.current, 0, "YXZ");
    invalidate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const el = gl.domElement;
    const kd = (e: KeyboardEvent) => {
      if (e.target instanceof Element && e.target.closest("input, textarea, select")) return;
      const k = KEYS[e.key.toLowerCase()];
      if (k) {
        keys.current.add(k);
        e.preventDefault();
        invalidate();
      }
    };
    const ku = (e: KeyboardEvent) => {
      const k = KEYS[e.key.toLowerCase()];
      if (k) keys.current.delete(k);
    };
    const pd = (e: PointerEvent) => {
      look.current = { x: e.clientX, y: e.clientY };
    };
    const pm = (e: PointerEvent) => {
      if (!look.current) return;
      yaw.current -= (e.clientX - look.current.x) * 0.004;
      pitch.current = Math.max(
        -1.2,
        Math.min(1.2, pitch.current - (e.clientY - look.current.y) * 0.004),
      );
      look.current = { x: e.clientX, y: e.clientY };
      camera.rotation.set(pitch.current, yaw.current, 0, "YXZ");
      invalidate();
    };
    const pu = () => {
      look.current = null;
    };
    window.addEventListener("keydown", kd);
    window.addEventListener("keyup", ku);
    el.addEventListener("pointerdown", pd);
    window.addEventListener("pointermove", pm);
    window.addEventListener("pointerup", pu);
    return () => {
      window.removeEventListener("keydown", kd);
      window.removeEventListener("keyup", ku);
      el.removeEventListener("pointerdown", pd);
      window.removeEventListener("pointermove", pm);
      window.removeEventListener("pointerup", pu);
    };
  }, [camera, gl, invalidate]);

  useFrame((_, dt) => {
    const k = keys.current;
    if (!k.size) return;
    const f = (k.has("f") ? 1 : 0) - (k.has("b") ? 1 : 0);
    const s = (k.has("r") ? 1 : 0) - (k.has("l") ? 1 : 0);
    const speed = 1.3 * Math.min(dt, 0.05);
    const sin = Math.sin(yaw.current);
    const cos = Math.cos(yaw.current);
    // forward is -Z rotated by yaw
    const x = camera.position.x + (-sin * f + cos * s) * speed;
    const z = camera.position.z + (-cos * f - sin * s) * speed;
    const pad = 0.2;
    camera.position.x = Math.max(pad, Math.min(M(plan.room.width) - pad, x));
    camera.position.z = Math.max(pad, Math.min(M(plan.room.length) - pad, z));
    invalidate();
  });

  return null;
}

// ---------------- the scene ----------------

/** Soft room lighting, the same for the live view and the report pictures. */
function Lights({ plan, c }: { plan: Plan; c: ReturnType<typeof sceneColors> }) {
  const W = M(plan.room.width);
  const L = M(plan.room.length);
  const H = M(plan.room.height);
  return (
    <>
      <hemisphereLight args={["#ffffff", "#8a8a8a", c.hemi]} />
      <directionalLight position={[W + 2, 4, L + 3]} intensity={c.sun} />
      <pointLight position={[W / 2, H - 0.2, L / 2]} intensity={c.lamp} distance={8} />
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
      </Environment>
    </>
  );
}

function Scene({
  plan,
  result,
  products,
  mode,
}: {
  plan: Plan;
  result: CheckResult;
  products: Map<string, PublicProduct>;
  mode: ViewMode;
}) {
  const { selectedId, selection, select } = usePlanStore();
  const onDown = useDrag(plan, mode);
  const three = useThree();
  useEffect(() => {
    // development only: lets automated browser tests drive the camera
    if (import.meta.env.DEV) (window as unknown as { __bp3d?: unknown }).__bp3d = three;
  }, [three]);
  const W = M(plan.room.width);
  const L = M(plan.room.length);
  const sel = plan.items.find((i) => i.id === selectedId);
  const c = sceneColors(useTheme((t) => t.dark));
  const prod = (it: PlacedItem) => (it.kind === "product" ? products.get(it.productId) : undefined);

  return (
    <>
      <color attach="background" args={[c.background]} />
      <Lights plan={plan} c={c} />

      <Floor plan={plan} color={c.floor} />
      <Walls plan={plan} mode={mode} color={c.wall} />
      {plan.openings.map((o) =>
        o.type === "door" ? (
          <Door key={o.id} plan={plan} o={o} mode={mode} />
        ) : (
          <WindowGlass key={o.id} plan={plan} o={o} />
        ),
      )}
      <Services plan={plan} />
      <Partitions plan={plan} onDown={(id) => select(id)} />
      {plan.items.map((it) => (
        <Item3D key={it.id} it={it} product={prod(it)} onDown={onDown} />
      ))}
      {plan.items
        .filter((it) => result.bad.has(it.id) && !selection.includes(it.id))
        .map((it) => (
          <Outline key={`bad-${it.id}`} it={it} product={prod(it)} color="#dc2626" />
        ))}
      {plan.items
        .filter((it) => selection.includes(it.id))
        .map((it) => (
          <Outline
            key={`sel-${it.id}`}
            it={it}
            product={prod(it)}
            color={it === sel ? "#3b82f6" : "#93c5fd"}
          />
        ))}

      {mode === "orbit" ? (
        <OrbitControls
          makeDefault
          target={[W / 2, 0.9, L / 2]}
          maxPolarAngle={Math.PI / 2 - 0.05}
          minDistance={0.3}
          maxDistance={15}
          enableDamping
          dampingFactor={0.18}
        />
      ) : (
        <WalkControls plan={plan} />
      )}
    </>
  );
}

export function Room3D({
  plan,
  result,
  products,
  mode,
}: {
  plan: Plan;
  result: CheckResult;
  products: Map<string, PublicProduct>;
  mode: ViewMode;
}) {
  const W = M(plan.room.width);
  const L = M(plan.room.length);
  const H = M(plan.room.height);
  const far = Math.max(W, L) * 1.3 + 1.5;
  return (
    // "demand": draw only when something changes; keeps weak Intel graphics cool
    <Canvas
      key={mode}
      frameloop="demand"
      dpr={[1, 1.5]}
      onPointerMissed={() => usePlanStore.getState().select(null)}
      camera={{
        fov: mode === "walk" ? 70 : 45,
        near: 0.02,
        far: 60,
        position: [W / 2 + far * 0.35, H * 1.25, L + far],
      }}
    >
      <Scene plan={plan} result={result} products={products} mode={mode} />
    </Canvas>
  );
}

// ---------------- pictures for the PDF report ----------------

/** Two views from above, from opposite corners of the room. */
function reportViews(plan: Plan) {
  const W = M(plan.room.width);
  const L = M(plan.room.length);
  const H = M(plan.room.height);
  const far = Math.max(W, L) * 1.05 + 1.0;
  const target: [number, number, number] = [W / 2, 0.7, L / 2];
  return [
    { pos: [W / 2 + far * 0.45, H * 1.35, L + far * 0.8] as const, target },
    { pos: [W / 2 - far * 0.45, H * 1.35, -far * 0.8] as const, target },
  ];
}

/** Waits until every 3D model is loaded, lets the room settle, then takes the pictures. */
function Shooter({ plan, onDone }: { plan: Plan; onDone: (jpegs: string[]) => void }) {
  const { gl, scene, camera, advance } = useThree();
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    // Frames are drawn here by hand, not by the browser's animation timer: that timer stops
    // when the window is in the background, and the PDF would never finish.
    const t = setTimeout(() => {
      const out: string[] = [];
      let now = performance.now();
      for (const v of reportViews(plan)) {
        camera.position.set(...v.pos);
        camera.lookAt(...v.target);
        // doors and fading walls ease into place over a few frames
        for (let i = 0; i < 45; i++) advance((now += 16));
        gl.render(scene, camera);
        out.push(gl.domElement.toDataURL("image/jpeg", 0.9));
      }
      done.current(out);
    }, 100); // let the models that just loaded appear first
    return () => clearTimeout(t);
  }, [plan, gl, scene, camera, advance]);
  return null;
}

function WaitForModels({ urls }: { urls: string[] }) {
  useGLTF(urls, false);
  return null;
}

/**
 * An off-screen copy of the room (light colours, nothing selected) that photographs itself for
 * the report and hands back JPEG pictures.
 */
export function RoomSnapshots({
  plan,
  products,
  width,
  height,
  onDone,
}: {
  plan: Plan;
  products: Map<string, PublicProduct>;
  width: number;
  height: number;
  onDone: (jpegs: string[]) => void;
}) {
  const c = sceneColors(false);
  const prod = (it: PlacedItem) => (it.kind === "product" ? products.get(it.productId) : undefined);
  const urls = [
    ...new Set(
      plan.items.flatMap((it) => {
        const p = prod(it);
        return p ? [`/models/${p.model.file}`] : [];
      }),
    ),
  ];
  return (
    <Canvas
      frameloop="never"
      dpr={1}
      gl={{ preserveDrawingBuffer: true }}
      style={{ width, height }}
      camera={{ fov: 45, near: 0.02, far: 60 }}
    >
      <color attach="background" args={["#ecebe7"]} />
      <Lights plan={plan} c={c} />
      <Floor plan={plan} color={c.floor} />
      <Walls plan={plan} mode="orbit" color={c.wall} />
      {plan.openings.map((o) =>
        o.type === "door" ? (
          <Door key={o.id} plan={plan} o={o} mode="orbit" />
        ) : (
          <WindowGlass key={o.id} plan={plan} o={o} />
        ),
      )}
      <Services plan={plan} />
      <Partitions plan={plan} onDown={() => {}} />
      {plan.items.map((it) => (
        <Item3D key={it.id} it={it} product={prod(it)} onDown={() => {}} />
      ))}
      <Suspense fallback={null}>
        {urls.length > 0 && <WaitForModels urls={urls} />}
        <Shooter plan={plan} onDone={onDone} />
      </Suspense>
    </Canvas>
  );
}
