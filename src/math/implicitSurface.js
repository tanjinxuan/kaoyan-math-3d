import * as THREE from 'three';

/**
 * Marching Tetrahedra iso-surface extractor (Kuhn 6-tetrahedra subdivision per voxel)
 * with welded edge vertices and smooth central-difference gradient normals.
 * Also includes triangle scalar zero-crossing extractors for contour gridlines
 * and multi-surface intersection curves.
 */

// 6 tetrahedra sharing the main diagonal (0 -> 7) of a unit cube
// Cube corners bitmask: bit0=dx, bit1=dy, bit2=dz
// 0:(0,0,0), 1:(1,0,0), 2:(0,1,0), 3:(1,1,0), 4:(0,0,1), 5:(1,0,1), 6:(0,1,1), 7:(1,1,1)
const TETRAHEDRA = [
  [0, 5, 1, 7],
  [0, 1, 3, 7],
  [0, 3, 2, 7],
  [0, 2, 6, 7],
  [0, 6, 4, 7],
  [0, 4, 5, 7],
];

/**
 * Extract iso-surface F(x, y, z) = 0 inside bounding box.
 * @param {(x:number, y:number, z:number)=>number} fieldFn
 * @param {{xmin:number, xmax:number, ymin:number, ymax:number, zmin:number, zmax:number}} bounds
 * @param {number} resolution Grid cells per axis (default 44)
 * @param {(x:number, y:number, z:number)=>boolean} [clipFn] Optional domain filter
 * @returns {THREE.BufferGeometry}
 */
export function buildImplicitGeometry(fieldFn, bounds, resolution = 46, clipFn = null) {
  const { xmin, xmax, ymin, ymax, zmin, zmax } = bounds;
  const nx = resolution;
  const ny = resolution;
  const nz = resolution;
  const dx = (xmax - xmin) / nx;
  const dy = (ymax - ymin) / ny;
  const dz = (zmax - zmin) / nz;

  const strideX = 1;
  const strideY = nx + 1;
  const strideZ = (nx + 1) * (ny + 1);
  const totalGridPts = (nx + 1) * (ny + 1) * (nz + 1);

  const values = new Float64Array(totalGridPts);
  let idx = 0;
  for (let k = 0; k <= nz; k += 1) {
    const z = zmin + k * dz;
    for (let j = 0; j <= ny; j += 1) {
      const y = ymin + j * dy;
      for (let i = 0; i <= nx; i += 1) {
        const x = xmin + i * dx;
        const v = fieldFn(x, y, z);
        values[idx++] = Number.isFinite(v) ? v : NaN;
      }
    }
  }

  const positions = [];
  const indices = [];
  const edgeVertexMap = new Map();

  const cornerOffsets = [
    [0, 0, 0, 0],
    [1, 0, 0, strideX],
    [0, 1, 0, strideY],
    [1, 1, 0, strideX + strideY],
    [0, 0, 1, strideZ],
    [1, 0, 1, strideX + strideZ],
    [0, 1, 1, strideY + strideZ],
    [1, 1, 1, strideX + strideY + strideZ],
  ];

  function getInterpolatedVertex(gA, gB, xA, yA, zA, xB, yB, zB, vA, vB) {
    const lo = gA < gB ? gA : gB;
    const hi = gA < gB ? gB : gA;
    // Safe unique key for grid vertex pair (totalGridPts < 200,000)
    const key = lo * totalGridPts + hi;
    const cached = edgeVertexMap.get(key);
    if (cached !== undefined) return cached;

    const denom = vA - vB;
    let t = Math.abs(denom) > 1e-12 ? vA / denom : 0.5;
    t = Math.max(0, Math.min(1, t));

    // 2 steps of secant/bisection refinement for sharper curves (e.g., cones & spheres)
    let px = xA + t * (xB - xA);
    let py = yA + t * (yB - yA);
    let pz = zA + t * (zB - zA);
    let ax = xA, ay = yA, az = zA, fa = vA;
    let bx = xB, by = yB, bz = zB, fb = vB;
    for (let iter = 0; iter < 3; iter += 1) {
      const fm = fieldFn(px, py, pz);
      if (!Number.isFinite(fm)) break;
      if ((fa > 0) === (fm > 0)) {
        ax = px; ay = py; az = pz; fa = fm;
      } else {
        bx = px; by = py; bz = pz; fb = fm;
      }
      const d = fa - fb;
      const ratio = Math.abs(d) > 1e-12 ? Math.max(0.05, Math.min(0.95, fa / d)) : 0.5;
      px = ax + ratio * (bx - ax);
      py = ay + ratio * (by - ay);
      pz = az + ratio * (bz - az);
    }

    const vertIndex = positions.length / 3;
    positions.push(px, py, pz);
    edgeVertexMap.set(key, vertIndex);
    return vertIndex;
  }

  // Max jump filter to prevent false surfaces across asymptotes (like 1/x = z)
  const maxStepScale = Math.max(dx, dy, dz) * 35;

  for (let k = 0; k < nz; k += 1) {
    const z0 = zmin + k * dz;
    for (let j = 0; j < ny; j += 1) {
      const y0 = ymin + j * dy;
      const rowBase = k * strideZ + j * strideY;
      for (let i = 0; i < nx; i += 1) {
        const x0 = xmin + i * dx;
        const base = rowBase + i;

        // Quick reject if all 8 corners have same sign and are finite
        const v0 = values[base];
        const v1 = values[base + strideX];
        const v2 = values[base + strideY];
        const v3 = values[base + strideX + strideY];
        const v4 = values[base + strideZ];
        const v5 = values[base + strideX + strideZ];
        const v6 = values[base + strideY + strideZ];
        const v7 = values[base + strideX + strideY + strideZ];

        const allPos = v0 > 0 && v1 > 0 && v2 > 0 && v3 > 0 && v4 > 0 && v5 > 0 && v6 > 0 && v7 > 0;
        if (allPos) continue;
        const allNeg = v0 <= 0 && v1 <= 0 && v2 <= 0 && v3 <= 0 && v4 <= 0 && v5 <= 0 && v6 <= 0 && v7 <= 0;
        if (allNeg) continue;

        const cVals = [v0, v1, v2, v3, v4, v5, v6, v7];

        for (let tIdx = 0; tIdx < 6; tIdx += 1) {
          const tet = TETRAHEDRA[tIdx];
          const tv0 = cVals[tet[0]];
          const tv1 = cVals[tet[1]];
          const tv2 = cVals[tet[2]];
          const tv3 = cVals[tet[3]];
          if (Number.isNaN(tv0) || Number.isNaN(tv1) || Number.isNaN(tv2) || Number.isNaN(tv3)) continue;

          const inside = [tv0 <= 0, tv1 <= 0, tv2 <= 0, tv3 <= 0];
          const count = (inside[0] ? 1 : 0) + (inside[1] ? 1 : 0) + (inside[2] ? 1 : 0) + (inside[3] ? 1 : 0);
          if (count === 0 || count === 4) continue;

          // Reject singular pole discontinuities
          const maxAbs = Math.max(Math.abs(tv0), Math.abs(tv1), Math.abs(tv2), Math.abs(tv3));
          if (maxAbs > 1e5 && Math.min(Math.abs(tv0), Math.abs(tv1), Math.abs(tv2), Math.abs(tv3)) > maxStepScale) {
            continue;
          }

          const edgeVert = (aLocal, bLocal) => {
            const ca = tet[aLocal];
            const cb = tet[bLocal];
            const oa = cornerOffsets[ca];
            const ob = cornerOffsets[cb];
            return getInterpolatedVertex(
              base + oa[3],
              base + ob[3],
              x0 + oa[0] * dx,
              y0 + oa[1] * dy,
              z0 + oa[2] * dz,
              x0 + ob[0] * dx,
              y0 + ob[1] * dy,
              z0 + ob[2] * dz,
              cVals[ca],
              cVals[cb]
            );
          };

          const inIdx = [];
          const outIdx = [];
          for (let m = 0; m < 4; m += 1) {
            if (inside[m]) inIdx.push(m);
            else outIdx.push(m);
          }

          const emitTri = (ia, ib, ic) => {
            if (clipFn) {
              const cx = (positions[ia * 3] + positions[ib * 3] + positions[ic * 3]) / 3;
              const cy = (positions[ia * 3 + 1] + positions[ib * 3 + 1] + positions[ic * 3 + 1]) / 3;
              const cz = (positions[ia * 3 + 2] + positions[ib * 3 + 2] + positions[ic * 3 + 2]) / 3;
              if (!clipFn(cx, cy, cz)) return;
            }
            indices.push(ia, ib, ic);
          };

          if (inIdx.length === 1) {
            const p0 = edgeVert(inIdx[0], outIdx[0]);
            const p1 = edgeVert(inIdx[0], outIdx[1]);
            const p2 = edgeVert(inIdx[0], outIdx[2]);
            emitTri(p0, p1, p2);
          } else if (inIdx.length === 3) {
            const p0 = edgeVert(outIdx[0], inIdx[0]);
            const p1 = edgeVert(outIdx[0], inIdx[1]);
            const p2 = edgeVert(outIdx[0], inIdx[2]);
            emitTri(p0, p2, p1);
          } else {
            // 2 inside, 2 outside -> quad split into 2 triangles
            const p00 = edgeVert(inIdx[0], outIdx[0]);
            const p01 = edgeVert(inIdx[0], outIdx[1]);
            const p10 = edgeVert(inIdx[1], outIdx[0]);
            const p11 = edgeVert(inIdx[1], outIdx[1]);
            emitTri(p00, p01, p11);
            emitTri(p00, p11, p10);
          }
        }
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);

  // Compute smooth gradient normals where well-defined, fallback to vertex normals at singularities (e.g. cone apex)
  geometry.computeVertexNormals();
  const normals = geometry.getAttribute('normal').array;
  const eps = Math.min(dx, dy, dz) * 0.25;
  for (let v = 0; v < positions.length; v += 3) {
    const px = positions[v];
    const py = positions[v + 1];
    const pz = positions[v + 2];
    const gx = fieldFn(px + eps, py, pz) - fieldFn(px - eps, py, pz);
    const gy = fieldFn(px, py + eps, pz) - fieldFn(px, py - eps, pz);
    const gz = fieldFn(px, py, pz + eps) - fieldFn(px, py, pz - eps);
    const len = Math.hypot(gx, gy, gz);
    if (Number.isFinite(len) && len > 1e-7) {
      // Align gradient sign with existing geometric normal so DoubleSide lighting stays consistent
      const dot = gx * normals[v] + gy * normals[v + 1] + gz * normals[v + 2];
      const sign = dot >= 0 ? 1 / len : -1 / len;
      normals[v] = gx * sign;
      normals[v + 1] = gy * sign;
      normals[v + 2] = gz * sign;
    }
  }
  geometry.getAttribute('normal').needsUpdate = true;
  return geometry;
}

/**
 * Extract 3D line segments on `geometry` where `scalarFn(x, y, z) === level`.
 * Used for:
 *  - Surface coordinate contour lines (x = k, y = k, z = k)
 *  - Exact 3D intersection curves between two surfaces F1=0 and F2=0
 *  - Cross-section slicing curves
 */
export function extractZeroCrossingSegments(geometry, scalarFn, level = 0) {
  const posAttr = geometry.getAttribute('position');
  if (!posAttr || posAttr.count === 0) return [];
  const pos = posAttr.array;
  const indexAttr = geometry.getIndex();
  const triCount = indexAttr ? indexAttr.count / 3 : posAttr.count / 3;

  // Pre-evaluate scalarFn at each vertex
  const vertVals = new Float64Array(posAttr.count);
  for (let i = 0; i < posAttr.count; i += 1) {
    vertVals[i] = scalarFn(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]) - level;
  }

  const segments = [];

  for (let t = 0; t < triCount; t += 1) {
    const ia = indexAttr ? indexAttr.getX(t * 3) : t * 3;
    const ib = indexAttr ? indexAttr.getX(t * 3 + 1) : t * 3 + 1;
    const ic = indexAttr ? indexAttr.getX(t * 3 + 2) : t * 3 + 2;

    const va = vertVals[ia];
    const vb = vertVals[ib];
    const vc = vertVals[ic];
    if (!Number.isFinite(va) || !Number.isFinite(vb) || !Number.isFinite(vc)) continue;

    const pts = [];
    const checkEdge = (i1, i2, v1, v2) => {
      if ((v1 > 0 && v2 > 0) || (v1 < 0 && v2 < 0)) return;
      if (v1 === 0 && v2 === 0) return;
      const denom = v1 - v2;
      const ratio = Math.abs(denom) > 1e-12 ? v1 / denom : 0.5;
      pts.push(
        pos[i1 * 3] + ratio * (pos[i2 * 3] - pos[i1 * 3]),
        pos[i1 * 3 + 1] + ratio * (pos[i2 * 3 + 1] - pos[i1 * 3 + 1]),
        pos[i1 * 3 + 2] + ratio * (pos[i2 * 3 + 2] - pos[i1 * 3 + 2])
      );
    };

    checkEdge(ia, ib, va, vb);
    checkEdge(ib, ic, vb, vc);
    checkEdge(ic, ia, vc, va);

    if (pts.length >= 6) {
      segments.push(pts[0], pts[1], pts[2], pts[3], pts[4], pts[5]);
    }
  }

  return segments;
}

/**
 * Build coordinate-plane isoline wireframe geometry (x, y, z contours) for a surface mesh.
 */
export function buildSurfaceContours(geometry, span, divisions = 8) {
  const step = Math.max(0.25, Number(((2 * span) / divisions).toFixed(2)));
  const allSegments = [];
  const axesFns = [
    (x) => x,
    (_x, y) => y,
    (_x, _y, z) => z,
  ];

  for (const axisFn of axesFns) {
    for (let k = -divisions; k <= divisions; k += 1) {
      const level = k * step;
      const segs = extractZeroCrossingSegments(geometry, axisFn, level);
      for (let i = 0; i < segs.length; i += 1) allSegments.push(segs[i]);
    }
  }

  if (allSegments.length === 0) return null;
  const lineGeo = new THREE.BufferGeometry();
  lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(allSegments, 3));
  return lineGeo;
}
