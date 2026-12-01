import * as THREE from 'three';
import {
  compileExpression,
  compileInequalities,
  astUsesVar,
  normalizeMathInput,
} from './parser.js';
import {
  buildImplicitGeometry,
  buildSurfaceContours,
  extractZeroCrossingSegments,
} from './implicitSurface.js';

const SURFACE_PALETTE = [
  0x06b6d4, // cyan
  0xf59e0b, // amber
  0xa855f7, // purple
  0x10b981, // emerald
];

export function makeSurfaceMaterial(color, opacity = 0.82) {
  return new THREE.MeshPhysicalMaterial({
    color,
    transparent: opacity < 1,
    opacity,
    roughness: 0.34,
    metalness: 0.06,
    clearcoat: 0.15,
    side: THREE.DoubleSide,
    depthWrite: opacity >= 0.88,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });
}

/**
 * Bisect along segment P0 -> P1 where P0 is valid (in-domain) and P1 is invalid,
 * returning the boundary point [bx, by, bz] closest to the domain edge.
 */
function bisectValidEdge(x0, y0, z0, x1, y1, evalValidZ, iters = 12) {
  let ax = x0, ay = y0, az = z0;
  let bx = x1, by = y1;
  for (let i = 0; i < iters; i += 1) {
    const mx = 0.5 * (ax + bx);
    const my = 0.5 * (ay + by);
    const mz = evalValidZ(mx, my);
    if (Number.isFinite(mz)) {
      ax = mx;
      ay = my;
      az = mz;
    } else {
      bx = mx;
      by = my;
    }
  }
  return [ax, ay, az];
}

/**
 * Build an explicit surface z = zFn(x, y) over [-L, L]^2 that gracefully clips
 * NaN / out-of-domain regions and refines boundary edges via bisection.
 */
export function buildAdaptiveExplicitGeometry(xmin, xmax, ymin, ymax, zFn, clipFn = null, steps = 88) {
  const evalValidZ = (x, y) => {
    const z = zFn(x, y);
    if (!Number.isFinite(z)) return NaN;
    if (Math.abs(z) > (xmax - xmin) * 25) return NaN;
    if (clipFn && !clipFn(x, y, z)) return NaN;
    return z;
  };

  const stride = steps + 1;
  const gx = new Float64Array(stride * stride);
  const gy = new Float64Array(stride * stride);
  const gz = new Float64Array(stride * stride);
  const vIdx = new Int32Array(stride * stride).fill(-1);

  const positions = [];
  const indices = [];

  for (let r = 0; r <= steps; r += 1) {
    const y = ymin + ((ymax - ymin) * r) / steps;
    for (let c = 0; c <= steps; c += 1) {
      const x = xmin + ((xmax - xmin) * c) / steps;
      const k = r * stride + c;
      gx[k] = x;
      gy[k] = y;
      const z = evalValidZ(x, y);
      gz[k] = z;
      if (Number.isFinite(z)) {
        vIdx[k] = positions.length / 3;
        positions.push(x, y, z);
      }
    }
  }

  const addVertex = (pt) => {
    const id = positions.length / 3;
    positions.push(pt[0], pt[1], pt[2]);
    return id;
  };

  const processTriangle = (k0, k1, k2) => {
    const ok0 = vIdx[k0] >= 0;
    const ok1 = vIdx[k1] >= 0;
    const ok2 = vIdx[k2] >= 0;
    const count = (ok0 ? 1 : 0) + (ok1 ? 1 : 0) + (ok2 ? 1 : 0);
    if (count === 0) return;
    if (count === 3) {
      // Guard against steep jump across asymptotes
      const zMax = Math.max(gz[k0], gz[k1], gz[k2]);
      const zMin = Math.min(gz[k0], gz[k1], gz[k2]);
      if (zMax - zMin > (xmax - xmin) * 4.5) return;
      indices.push(vIdx[k0], vIdx[k1], vIdx[k2]);
      return;
    }

    // Rotate indices so valid vertices come first while preserving winding order
    const ks = [k0, k1, k2];
    const oks = [ok0, ok1, ok2];
    if (count === 1) {
      let rot = 0;
      if (oks[1]) rot = 1;
      else if (oks[2]) rot = 2;
      const a = ks[rot];
      const b = ks[(rot + 1) % 3];
      const c = ks[(rot + 2) % 3];
      const pAB = addVertex(bisectValidEdge(gx[a], gy[a], gz[a], gx[b], gy[b], evalValidZ));
      const pAC = addVertex(bisectValidEdge(gx[a], gy[a], gz[a], gx[c], gy[c], evalValidZ));
      indices.push(vIdx[a], pAB, pAC);
    } else if (count === 2) {
      // Find the single invalid vertex and put it at slot 2
      let inv = 2;
      if (!oks[0]) inv = 0;
      else if (!oks[1]) inv = 1;
      const a = ks[(inv + 1) % 3];
      const b = ks[(inv + 2) % 3];
      const c = ks[inv];
      const pAC = addVertex(bisectValidEdge(gx[a], gy[a], gz[a], gx[c], gy[c], evalValidZ));
      const pBC = addVertex(bisectValidEdge(gx[b], gy[b], gz[b], gx[c], gy[c], evalValidZ));
      indices.push(vIdx[a], vIdx[b], pBC);
      indices.push(vIdx[a], pBC, pAC);
    }
  };

  for (let r = 0; r < steps; r += 1) {
    for (let c = 0; c < steps; c += 1) {
      const a = r * stride + c;
      const b = a + 1;
      const d = a + stride;
      const e = d + 1;
      processTriangle(a, b, d);
      processTriangle(b, e, d);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/**
 * Parse one or more semicolon-separated equations (explicit z=f(x,y) or implicit F(x,y,z)=0)
 * and build a THREE.Group containing shaded surfaces, contour gridlines, and 3D intersection curves.
 */
export function buildEquationsScene(rawInput, L, conditionInput = '') {
  const cleaned = normalizeMathInput(rawInput);
  if (!cleaned) throw new Error('请输入曲面或平面方程，例如 z = x^2 + y^2 或 x^2 + y^2 + z^2 = 4');
  if (!Number.isFinite(L) || L <= 0) throw new Error('绘图区间 L 必须是大于 0 的有限数字');

  const clipFn = conditionInput.trim() ? compileInequalities(conditionInput) : null;
  const rawParts = cleaned.split(';').map((s) => s.trim()).filter(Boolean);
  if (rawParts.length === 0) throw new Error('请输入有效方程');
  if (rawParts.length > 4) throw new Error('单次最多同时绘制 4 个曲面方程');

  const rootGroup = new THREE.Group();
  const surfaceRecords = [];
  let minZ = Infinity;
  let maxZ = -Infinity;

  rawParts.forEach((eqText, idx) => {
    let lhsText;
    let rhsText;
    const pieces = eqText.split('=');
    if (pieces.length === 1) {
      // Shorthand: user typed "x^2 + y^2" -> treat as "z = x^2 + y^2"
      lhsText = 'z';
      rhsText = pieces[0].trim();
    } else if (pieces.length === 2 && pieces[0].trim() && pieces[1].trim()) {
      lhsText = pieces[0].trim();
      rhsText = pieces[1].trim();
    } else {
      throw new Error(`等式格式有误：“${eqText}”（示例：z = x^2 + y^2 或 x^2 + y^2 + z^2 = 4）`);
    }

    const lhsFn = compileExpression(lhsText);
    const rhsFn = compileExpression(rhsText);
    const implicitField = (x, y, z) => lhsFn(x, y, z) - rhsFn(x, y, z);

    // Check if strictly explicit z = f(x, y) or f(x, y) = z
    const lhsIsZ = lhsFn.ast.type === 'var' && lhsFn.ast.name === 'z' && !astUsesVar(rhsFn.ast, 'z');
    const rhsIsZ = rhsFn.ast.type === 'var' && rhsFn.ast.name === 'z' && !astUsesVar(lhsFn.ast, 'z');

    let geometry;
    if (lhsIsZ || rhsIsZ) {
      const explicitFn = lhsIsZ ? rhsFn : lhsFn;
      geometry = buildAdaptiveExplicitGeometry(-L, L, -L, L, explicitFn, clipFn, 88);
    } else {
      const bounds = { xmin: -L, xmax: L, ymin: -L, ymax: L, zmin: -L, zmax: L };
      geometry = buildImplicitGeometry(implicitField, bounds, 50, clipFn);
    }

    const posAttr = geometry.getAttribute('position');
    if (!posAttr || posAttr.count < 3 || (geometry.getIndex() && geometry.getIndex().count < 3)) {
      geometry.dispose();
      throw new Error(`方程 “${eqText}” 在区间 [-${L}, ${L}]³ 内无实数图像，请尝试增大区间 L 或检查定义域`);
    }

    for (let i = 0; i < posAttr.count; i += 1) {
      const z = posAttr.getZ(i);
      if (Number.isFinite(z)) {
        minZ = Math.min(minZ, z);
        maxZ = Math.max(maxZ, z);
      }
    }

    const color = SURFACE_PALETTE[idx % SURFACE_PALETTE.length];
    const opacity = rawParts.length > 1 ? 0.68 : 0.84;
    const mesh = new THREE.Mesh(geometry, makeSurfaceMaterial(color, opacity));
    mesh.name = `surfaceMesh_${idx}`;
    mesh.userData.role = 'surface';
    rootGroup.add(mesh);

    const contourGeo = buildSurfaceContours(geometry, L, 8);
    if (contourGeo) {
      const contourMat = new THREE.LineBasicMaterial({
        color: 0xe2e8f0,
        transparent: true,
        opacity: 0.24,
      });
      const contourLines = new THREE.LineSegments(contourGeo, contourMat);
      contourLines.userData.role = 'contours';
      rootGroup.add(contourLines);
    }

    surfaceRecords.push({ geometry, implicitField, eqText, color });
  });

  // Extract pairwise 3D intersection curves when 2+ surfaces are plotted!
  let intersectionCount = 0;
  if (surfaceRecords.length >= 2) {
    for (let i = 0; i < surfaceRecords.length; i += 1) {
      for (let j = i + 1; j < surfaceRecords.length; j += 1) {
        const segs = extractZeroCrossingSegments(
          surfaceRecords[i].geometry,
          surfaceRecords[j].implicitField,
          0
        );
        if (segs.length >= 6) {
          intersectionCount += segs.length / 6;
          const lineGeo = new THREE.BufferGeometry();
          lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(segs, 3));
          const lineMat = new THREE.LineBasicMaterial({
            color: 0xfef08a, // bright warm yellow highlight
            linewidth: 2,
          });
          const curve = new THREE.LineSegments(lineGeo, lineMat);
          curve.userData.role = 'intersection';
          rootGroup.add(curve);
        }
      }
    }
  }

  const centerZ = Number.isFinite(minZ) && Number.isFinite(maxZ)
    ? Math.max(-L, Math.min(L, 0.5 * (minZ + maxZ)))
    : 0;

  return {
    group: rootGroup,
    centerZ,
    span: L,
    surfaceCount: surfaceRecords.length,
    hasIntersection: intersectionCount > 0,
  };
}

/**
 * Build a parameterized UV patch solid (top cap, bottom cap, side walls, XY projection)
 * where (u, v) in [0, 1]^2 maps smoothly to (x(u,v), y(u,v)), with optional auto-clipping z_top >= z_bottom.
 */
function buildParameterizedSolid({
  mapUV,
  uSteps,
  vSteps,
  topFn,
  bottomFn,
  extraCond,
  periodicV = false,
}) {
  const stride = vSteps + 1;
  const totalPts = (uSteps + 1) * stride;
  const px = new Float64Array(totalPts);
  const py = new Float64Array(totalPts);
  const zt = new Float64Array(totalPts);
  const zb = new Float64Array(totalPts);
  const valid = new Uint8Array(totalPts);

  let minX = Infinity, maxX = -Infinity;
  let minY = Infinity, maxY = -Infinity;
  let minZ = Infinity, maxZ = -Infinity;
  let validCount = 0;

  for (let iu = 0; iu <= uSteps; iu += 1) {
    const u = iu / uSteps;
    for (let iv = 0; iv <= vSteps; iv += 1) {
      const v = iv / vSteps;
      const k = iu * stride + iv;
      const [x, y] = mapUV(u, v);
      px[k] = x;
      py[k] = y;
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      if (extraCond && !extraCond(x, y, 0)) continue;

      const topZ = topFn(x, y, 0);
      const botZ = bottomFn(x, y, 0);
      if (!Number.isFinite(topZ) || !Number.isFinite(botZ)) continue;
      if (topZ < botZ - 1e-6) continue;

      const clampedTop = Math.max(topZ, botZ);
      zt[k] = clampedTop;
      zb[k] = botZ;
      valid[k] = 1;
      validCount += 1;

      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
      minZ = Math.min(minZ, botZ); maxZ = Math.max(maxZ, clampedTop);
    }
  }

  if (validCount < 3) {
    throw new Error('在该投影域内没有满足“下底面 ≤ 上顶面”的有效立体区域，请检查上下底面高低顺序或投影域范围');
  }

  // Numerical volume estimate via cell midpoint rule in UV Jacobian coordinates
  let volume = 0;
  for (let iu = 0; iu < uSteps; iu += 1) {
    const u0 = iu / uSteps;
    const u1 = (iu + 1) / uSteps;
    const um = 0.5 * (u0 + u1);
    const du = u1 - u0;
    for (let iv = 0; iv < vSteps; iv += 1) {
      const v0 = iv / vSteps;
      const v1 = (iv + 1) / vSteps;
      const vm = 0.5 * (v0 + v1);
      const dv = v1 - v0;
      const [xm, ym] = mapUV(um, vm);
      if (!Number.isFinite(xm) || !Number.isFinite(ym)) continue;
      if (extraCond && !extraCond(xm, ym, 0)) continue;
      const tZ = topFn(xm, ym, 0);
      const bZ = bottomFn(xm, ym, 0);
      if (!Number.isFinite(tZ) || !Number.isFinite(bZ) || tZ <= bZ) continue;

      // Numerical Jacobian |d(x,y)/d(u,v)|
      const eps = 1e-4;
      const [xu1, yu1] = mapUV(Math.min(1, um + eps), vm);
      const [xu0, yu0] = mapUV(Math.max(0, um - eps), vm);
      const [xv1, yv1] = mapUV(um, Math.min(1, vm + eps));
      const [xv0, yv0] = mapUV(um, Math.max(0, vm - eps));
      const dux = Math.max(1e-8, Math.min(1, um + eps) - Math.max(0, um - eps));
      const dvx = Math.max(1e-8, Math.min(1, vm + eps) - Math.max(0, vm - eps));
      const dxdu = (xu1 - xu0) / dux;
      const dydu = (yu1 - yu0) / dux;
      const dxdv = (xv1 - xv0) / dvx;
      const dydv = (yv1 - yv0) / dvx;
      const jac = Math.abs(dxdu * dydv - dydu * dxdv);
      if (Number.isFinite(jac)) {
        volume += (tZ - bZ) * jac * du * dv;
      }
    }
  }

  // Helper to build top, bottom, and projection meshes with smooth boundary bisection where h(x,y)=top-bottom=0
  const evalClampedPair = (x, y) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    if (extraCond && !extraCond(x, y, 0)) return null;
    const t = topFn(x, y, 0);
    const b = bottomFn(x, y, 0);
    if (!Number.isFinite(t) || !Number.isFinite(b) || t < b - 1e-6) return null;
    return [Math.max(t, b), b];
  };

  const bisectBoundaryXY = (xIn, yIn, xOut, yOut) => {
    let ax = xIn, ay = yIn;
    let bx = xOut, by = yOut;
    let bestT = topFn(ax, ay, 0);
    let bestB = bottomFn(ax, ay, 0);
    for (let i = 0; i < 12; i += 1) {
      const mx = 0.5 * (ax + bx);
      const my = 0.5 * (ay + by);
      const pair = evalClampedPair(mx, my);
      if (pair) {
        ax = mx; ay = my;
        bestT = pair[0]; bestB = pair[1];
      } else {
        bx = mx; by = my;
      }
    }
    const midZ = 0.5 * (bestT + bestB);
    // If clipped by top==bottom intersection, snap top & bottom together to seal the seam cleanly!
    const gap = Math.abs(bestT - bestB);
    const outPair = (() => {
      const ot = topFn(xOut, yOut, 0);
      const ob = bottomFn(xOut, yOut, 0);
      return Number.isFinite(ot) && Number.isFinite(ob) && ot < ob;
    })();
    if (outPair || gap < 0.05 * Math.max(1, maxZ - minZ)) {
      return [ax, ay, midZ, midZ];
    }
    return [ax, ay, bestT, bestB];
  };

  const topPos = [];
  const topIdx = [];
  const botPos = [];
  const botIdx = [];
  const projPos = [];
  const projIdx = [];

  const topVertMap = new Int32Array(totalPts).fill(-1);
  const botVertMap = new Int32Array(totalPts).fill(-1);
  const projVertMap = new Int32Array(totalPts).fill(-1);

  const zProjPlane = Math.min(0, minZ) - 0.015 * Math.max(1, maxX - minX, maxY - minY);

  for (let k = 0; k < totalPts; k += 1) {
    if (!valid[k]) continue;
    topVertMap[k] = topPos.length / 3;
    topPos.push(px[k], py[k], zt[k]);
    botVertMap[k] = botPos.length / 3;
    botPos.push(px[k], py[k], zb[k]);
    projVertMap[k] = projPos.length / 3;
    projPos.push(px[k], py[k], zProjPlane);
  }

  // Boundary rim segments (for side walls where top > bottom along outer UV borders or extraCond borders)
  const wallQuads = []; // [x0, y0, zb0, zt0, x1, y1, zb1, zt1]

  const addClippedTri = (k0, k1, k2) => {
    const v0 = valid[k0] === 1;
    const v1 = valid[k1] === 1;
    const v2 = valid[k2] === 1;
    const cnt = (v0 ? 1 : 0) + (v1 ? 1 : 0) + (v2 ? 1 : 0);
    if (cnt === 0) return;
    if (cnt === 3) {
      topIdx.push(topVertMap[k0], topVertMap[k1], topVertMap[k2]);
      botIdx.push(botVertMap[k0], botVertMap[k2], botVertMap[k1]);
      projIdx.push(projVertMap[k0], projVertMap[k1], projVertMap[k2]);
      return;
    }

    const ks = [k0, k1, k2];
    const vs = [v0, v1, v2];
    const pushBndVert = (pt) => {
      const ti = topPos.length / 3;
      topPos.push(pt[0], pt[1], pt[2]);
      const bi = botPos.length / 3;
      botPos.push(pt[0], pt[1], pt[3]);
      const pi = projPos.length / 3;
      projPos.push(pt[0], pt[1], zProjPlane);
      return [ti, bi, pi];
    };

    if (cnt === 1) {
      let rot = 0;
      if (vs[1]) rot = 1;
      else if (vs[2]) rot = 2;
      const a = ks[rot];
      const b = ks[(rot + 1) % 3];
      const c = ks[(rot + 2) % 3];
      const ptAB = bisectBoundaryXY(px[a], py[a], px[b], py[b]);
      const ptAC = bisectBoundaryXY(px[a], py[a], px[c], py[c]);
      const [tAB, bAB, pAB] = pushBndVert(ptAB);
      const [tAC, bAC, pAC] = pushBndVert(ptAC);
      topIdx.push(topVertMap[a], tAB, tAC);
      botIdx.push(botVertMap[a], bAC, bAB);
      projIdx.push(projVertMap[a], pAB, pAC);
      if (Math.abs(ptAB[2] - ptAB[3]) > 1e-4 || Math.abs(ptAC[2] - ptAC[3]) > 1e-4) {
        wallQuads.push([ptAB[0], ptAB[1], ptAB[3], ptAB[2], ptAC[0], ptAC[1], ptAC[3], ptAC[2]]);
      }
    } else if (cnt === 2) {
      let inv = 2;
      if (!vs[0]) inv = 0;
      else if (!vs[1]) inv = 1;
      const a = ks[(inv + 1) % 3];
      const b = ks[(inv + 2) % 3];
      const c = ks[inv];
      const ptAC = bisectBoundaryXY(px[a], py[a], px[c], py[c]);
      const ptBC = bisectBoundaryXY(px[b], py[b], px[c], py[c]);
      const [tAC, bAC, pAC] = pushBndVert(ptAC);
      const [tBC, bBC, pBC] = pushBndVert(ptBC);
      topIdx.push(topVertMap[a], topVertMap[b], tBC, topVertMap[a], tBC, tAC);
      botIdx.push(botVertMap[a], bBC, botVertMap[b], botVertMap[a], bAC, bBC);
      projIdx.push(projVertMap[a], projVertMap[b], pBC, projVertMap[a], pBC, pAC);
      if (Math.abs(ptBC[2] - ptBC[3]) > 1e-4 || Math.abs(ptAC[2] - ptAC[3]) > 1e-4) {
        wallQuads.push([ptBC[0], ptBC[1], ptBC[3], ptBC[2], ptAC[0], ptAC[1], ptAC[3], ptAC[2]]);
      }
    }
  };

  for (let iu = 0; iu < uSteps; iu += 1) {
    for (let iv = 0; iv < vSteps; iv += 1) {
      const a = iu * stride + iv;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      addClippedTri(a, c, b);
      addClippedTri(b, c, d);
    }
  }

  // Add outer UV perimeter walls (u=0, u=uSteps, and if !periodicV then v=0, v=vSteps)
  const addBoundaryEdgeChain = (indexList) => {
    for (let i = 0; i < indexList.length - 1; i += 1) {
      const ka = indexList[i];
      const kb = indexList[i + 1];
      if (!valid[ka] || !valid[kb]) continue;
      if (Math.hypot(px[ka] - px[kb], py[ka] - py[kb]) < 1e-7) continue;
      if (zt[ka] - zb[ka] < 1e-5 && zt[kb] - zb[kb] < 1e-5) continue;
      wallQuads.push([px[ka], py[ka], zb[ka], zt[ka], px[kb], py[kb], zb[kb], zt[kb]]);
    }
  };

  const u0Chain = [];
  const uMaxChain = [];
  for (let iv = 0; iv <= vSteps; iv += 1) {
    u0Chain.push(iv);
    uMaxChain.push(uSteps * stride + iv);
  }
  addBoundaryEdgeChain(u0Chain);
  addBoundaryEdgeChain(uMaxChain);

  if (!periodicV) {
    const v0Chain = [];
    const vMaxChain = [];
    for (let iu = 0; iu <= uSteps; iu += 1) {
      v0Chain.push(iu * stride);
      vMaxChain.push(iu * stride + vSteps);
    }
    addBoundaryEdgeChain(v0Chain);
    addBoundaryEdgeChain(vMaxChain);
  }

  const makeGeo = (pos, idx) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  };

  const topGeo = makeGeo(topPos, topIdx);
  const botGeo = makeGeo(botPos, botIdx);
  const projGeo = makeGeo(projPos, projIdx);

  // Build side wall mesh subdivided vertically for clean shading
  const wallPos = [];
  const wallIdx = [];
  const hSteps = 8;
  for (const q of wallQuads) {
    const [x0, y0, b0, t0, x1, y1, b1, t1] = q;
    const base = wallPos.length / 3;
    for (let h = 0; h <= hSteps; h += 1) {
      const s = h / hSteps;
      wallPos.push(x0, y0, b0 + s * (t0 - b0));
      wallPos.push(x1, y1, b1 + s * (t1 - b1));
    }
    for (let h = 0; h < hSteps; h += 1) {
      const r0 = base + h * 2;
      wallIdx.push(r0, r0 + 1, r0 + 2, r0 + 1, r0 + 3, r0 + 2);
    }
  }
  const wallGeo = makeGeo(wallPos, wallIdx);

  const span = Math.max(
    1,
    Math.abs(minX), Math.abs(maxX),
    Math.abs(minY), Math.abs(maxY),
    0.5 * (maxZ - minZ)
  );

  return {
    topGeo,
    botGeo,
    wallGeo,
    projGeo,
    bounds: { minX, maxX, minY, maxY, minZ, maxZ, zProjPlane },
    span,
    centerZ: 0.5 * (minZ + maxZ),
    volume,
  };
}

/**
 * High-level builder for Bounded Solid Ω across all 4 domain modes:
 *   - 'disk': (x - x0)^2 + (y - y0)^2 <= R^2 (with optional rMin, thetaMin, thetaMax)
 *   - 'x-type': a <= x <= b, y1(x) <= y <= y2(x)
 *   - 'y-type': c <= y <= d, x1(y) <= x <= x2(y)
 *   - 'auto': natural intersection z_bottom(x,y) <= z_top(x,y) inside [-L, L]^2 (+ optional inequalities)
 */
export function buildSolidScene(config) {
  const {
    topExpr,
    bottomExpr,
    domainType = 'disk',
    radiusExpr = '1',
    centerXExpr = '0',
    centerYExpr = '0',
    thetaMinExpr = '0',
    thetaMaxExpr = '2*pi',
    xMinExpr = '0',
    xMaxExpr = '1',
    y1Expr = '0',
    y2Expr = '1 - x',
    yMinExpr = '0',
    yMaxExpr = '1',
    x1Expr = '0',
    x2Expr = '1 - y',
    autoLExpr = '2.5',
    extraInequalities = '',
  } = config;

  if (!topExpr?.trim() || !bottomExpr?.trim()) {
    throw new Error('请填写上顶面和下底面的 z 方程');
  }

  const topFn = compileExpression(topExpr);
  const bottomFn = compileExpression(bottomExpr);
  const extraCond = extraInequalities?.trim() ? compileInequalities(extraInequalities) : null;

  let mapUV;
  let uSteps = 56;
  let vSteps = 96;
  let periodicV = false;
  let inDomainXY;

  if (domainType === 'disk') {
    const R = compileExpression(radiusExpr)(0, 0, 0);
    const cx = compileExpression(centerXExpr || '0')(0, 0, 0);
    const cy = compileExpression(centerYExpr || '0')(0, 0, 0);
    const th0 = compileExpression(thetaMinExpr || '0')(0, 0, 0);
    const th1 = compileExpression(thetaMaxExpr || '2*pi')(0, 0, 0);
    if (!Number.isFinite(R) || R <= 0) throw new Error('半径 R 必须是大于 0 的有限数字');
    if (!Number.isFinite(cx) || !Number.isFinite(cy)) throw new Error('圆心坐标必须是有效常数');
    if (!Number.isFinite(th0) || !Number.isFinite(th1) || th1 <= th0) {
      throw new Error('极角范围需要满足 θ₁ < θ₂');
    }
    periodicV = Math.abs((th1 - th0) - 2 * Math.PI) < 1e-4;
    uSteps = 44;
    vSteps = 108;
    mapUV = (u, v) => {
      const r = R * u;
      const th = th0 + v * (th1 - th0);
      return [cx + r * Math.cos(th), cy + r * Math.sin(th)];
    };
    inDomainXY = (x, y) => {
      const dx = x - cx;
      const dy = y - cy;
      if (dx * dx + dy * dy > R * R + 1e-6) return false;
      if (!periodicV) {
        let ang = Math.atan2(dy, dx);
        while (ang < th0 - 1e-6) ang += 2 * Math.PI;
        if (ang > th1 + 1e-6) return false;
      }
      return extraCond ? extraCond(x, y, 0) : true;
    };
  } else if (domainType === 'x-type') {
    const a = compileExpression(xMinExpr)(0, 0, 0);
    const b = compileExpression(xMaxExpr)(0, 0, 0);
    if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) {
      throw new Error('X-型区域要求常数下限 a < 上限 b');
    }
    const y1Fn = compileExpression(y1Expr);
    const y2Fn = compileExpression(y2Expr);
    uSteps = 72;
    vSteps = 72;
    mapUV = (u, v) => {
      const x = a + u * (b - a);
      const low = y1Fn(x, 0, 0);
      const high = y2Fn(x, 0, 0);
      if (!Number.isFinite(low) || !Number.isFinite(high) || high < low - 1e-6) return [NaN, NaN];
      return [x, low + v * Math.max(0, high - low)];
    };
    inDomainXY = (x, y) => {
      if (x < a - 1e-6 || x > b + 1e-6) return false;
      const low = y1Fn(x, 0, 0);
      const high = y2Fn(x, 0, 0);
      if (!Number.isFinite(low) || !Number.isFinite(high) || y < low - 1e-6 || y > high + 1e-6) return false;
      return extraCond ? extraCond(x, y, 0) : true;
    };
  } else if (domainType === 'y-type') {
    const c = compileExpression(yMinExpr)(0, 0, 0);
    const d = compileExpression(yMaxExpr)(0, 0, 0);
    if (!Number.isFinite(c) || !Number.isFinite(d) || d <= c) {
      throw new Error('Y-型区域要求常数下限 c < 上限 d');
    }
    const x1Fn = compileExpression(x1Expr);
    const x2Fn = compileExpression(x2Expr);
    uSteps = 72;
    vSteps = 72;
    mapUV = (u, v) => {
      const y = c + u * (d - c);
      const low = x1Fn(0, y, 0);
      const high = x2Fn(0, y, 0);
      if (!Number.isFinite(low) || !Number.isFinite(high) || high < low - 1e-6) return [NaN, NaN];
      return [low + v * Math.max(0, high - low), y];
    };
    inDomainXY = (x, y) => {
      if (y < c - 1e-6 || y > d + 1e-6) return false;
      const low = x1Fn(0, y, 0);
      const high = x2Fn(0, y, 0);
      if (!Number.isFinite(low) || !Number.isFinite(high) || x < low - 1e-6 || x > high + 1e-6) return false;
      return extraCond ? extraCond(x, y, 0) : true;
    };
  } else {
    // 'auto': natural intersection domain inside [-L, L]^2
    const L = Number(autoLExpr) || 2.5;
    if (!Number.isFinite(L) || L <= 0) throw new Error('搜索范围 L 必须是大于 0 的有限数字');
    uSteps = 84;
    vSteps = 84;
    mapUV = (u, v) => [-L + 2 * L * u, -L + 2 * L * v];
    inDomainXY = (x, y) => {
      if (Math.abs(x) > L + 1e-6 || Math.abs(y) > L + 1e-6) return false;
      return extraCond ? extraCond(x, y, 0) : true;
    };
  }

  const solidData = buildParameterizedSolid({
    mapUV,
    uSteps,
    vSteps,
    topFn,
    bottomFn,
    extraCond,
    periodicV,
  });

  const group = new THREE.Group();

  const topMesh = new THREE.Mesh(solidData.topGeo, makeSurfaceMaterial(0xf59e0b, 0.72));
  topMesh.name = 'topMesh';
  group.add(topMesh);

  const bottomMesh = new THREE.Mesh(solidData.botGeo, makeSurfaceMaterial(0x0ea5e9, 0.58));
  bottomMesh.name = 'bottomMesh';
  group.add(bottomMesh);

  const cylMesh = new THREE.Mesh(solidData.wallGeo, makeSurfaceMaterial(0x14b8a6, 0.44));
  cylMesh.name = 'cylMesh';
  group.add(cylMesh);

  const projMesh = new THREE.Mesh(
    solidData.projGeo,
    new THREE.MeshBasicMaterial({
      color: 0x10b981,
      transparent: true,
      opacity: 0.28,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  projMesh.name = 'projMesh';
  group.add(projMesh);

  // Add subtle contour gridlines on top and bottom caps
  const topContours = buildSurfaceContours(solidData.topGeo, solidData.span, 7);
  if (topContours) {
    const lines = new THREE.LineSegments(
      topContours,
      new THREE.LineBasicMaterial({ color: 0xfef3c7, transparent: true, opacity: 0.26 })
    );
    lines.name = 'topContours';
    lines.userData.role = 'contours';
    group.add(lines);
  }

  const botContours = buildSurfaceContours(solidData.botGeo, solidData.span, 7);
  if (botContours) {
    const lines = new THREE.LineSegments(
      botContours,
      new THREE.LineBasicMaterial({ color: 0xe0f2fe, transparent: true, opacity: 0.22 })
    );
    lines.name = 'botContours';
    lines.userData.role = 'contours';
    group.add(lines);
  }

  return {
    group,
    bounds: solidData.bounds,
    span: solidData.span,
    centerZ: solidData.centerZ,
    volume: solidData.volume,
    sampler: {
      topFn,
      bottomFn,
      inDomainXY,
      bounds: solidData.bounds,
    },
  };
}
