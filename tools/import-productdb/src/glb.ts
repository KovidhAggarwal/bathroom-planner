import { NodeIO, type Node } from "@gltf-transform/core";

export interface GlbInfo {
  bboxMm: { min: [number, number, number]; max: [number, number, number] };
  triangles: number;
}

const TRIANGLES = 4;
const TRIANGLE_STRIP = 5;
const TRIANGLE_FAN = 6;

/** Read a GLB and measure it: world-space box of triangle meshes (lines skipped) in mm, and triangle count. */
export async function inspectGlb(file: string): Promise<GlbInfo> {
  const doc = await new NodeIO().read(file);
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  let triangles = 0;

  const visit = (node: Node) => {
    const mesh = node.getMesh();
    if (mesh) {
      const m = node.getWorldMatrix();
      for (const prim of mesh.listPrimitives()) {
        const mode = prim.getMode();
        if (mode !== TRIANGLES && mode !== TRIANGLE_STRIP && mode !== TRIANGLE_FAN) continue;
        const pos = prim.getAttribute("POSITION");
        if (!pos) continue;
        const count = prim.getIndices()?.getCount() ?? pos.getCount();
        triangles += mode === TRIANGLES ? Math.floor(count / 3) : Math.max(0, count - 2);
        const v = [0, 0, 0];
        for (let i = 0; i < pos.getCount(); i++) {
          pos.getElement(i, v);
          const x = v[0]!,
            y = v[1]!,
            z = v[2]!;
          const w = [
            m[0]! * x + m[4]! * y + m[8]! * z + m[12]!,
            m[1]! * x + m[5]! * y + m[9]! * z + m[13]!,
            m[2]! * x + m[6]! * y + m[10]! * z + m[14]!,
          ];
          for (let k = 0; k < 3; k++) {
            if (w[k]! < min[k]!) min[k] = w[k]!;
            if (w[k]! > max[k]!) max[k] = w[k]!;
          }
        }
      }
    }
    for (const child of node.listChildren()) visit(child);
  };

  const scene = doc.getRoot().getDefaultScene() ?? doc.getRoot().listScenes()[0];
  if (!scene) throw new Error(`${file}: no scene`);
  for (const n of scene.listChildren()) visit(n);
  if (!Number.isFinite(min[0])) throw new Error(`${file}: no triangle meshes`);

  const mm = (a: number[]) => a.map((n) => Math.round(n * 10000) / 10) as [number, number, number];
  return { bboxMm: { min: mm(min), max: mm(max) }, triangles };
}
