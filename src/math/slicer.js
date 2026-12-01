import * as THREE from 'three';

/**
 * Dynamic 3D cross-section & "piercing ray" (穿线法 / 截面法) visualizer
 * for Kaoyan triple and double integrals.
 */
export function buildSliceGroup(sampler, sliceMode, ratio) {
  const group = new THREE.Group();
  if (!sampler || sliceMode === 'none') return { group, infoText: '' };

  const { topFn, bottomFn, inDomainXY, bounds } = sampler;
  const { minX, maxX, minY, maxY, minZ, maxZ, zProjPlane } = bounds;
  const clampedRatio = Math.max(0.02, Math.min(0.98, ratio));

  if (sliceMode === 'z-slice') {
    // 先二后一（截面法）：水平平面 z = z0 截立体得到截面 Dz
    const z0 = minZ + clampedRatio * (maxZ - minZ);
    const steps = 76;
    const dx = (maxX - minX) / steps;
    const dy = (maxY - minY) / steps;

    const isInside = (x, y) => {
      if (!inDomainXY(x, y)) return false;
      const t = topFn(x, y, 0);
      const b = bottomFn(x, y, 0);
      return Number.isFinite(t) && Number.isFinite(b) && b <= z0 + 1e-6 && z0 <= t + 1e-6 && b <= t + 1e-6;
    };

    const stride = steps + 1;
    const inside = new Uint8Array(stride * stride);
    const vMap = new Int32Array(stride * stride).fill(-1);
    const pos = [];
    const idx = [];
    let area = 0;

    for (let r = 0; r <= steps; r += 1) {
      const y = minY + r * dy;
      for (let c = 0; c <= steps; c += 1) {
        const x = minX + c * dx;
        const k = r * stride + c;
        if (isInside(x, y)) {
          inside[k] = 1;
          vMap[k] = pos.length / 3;
          pos.push(x, y, z0);
        }
      }
    }

    for (let r = 0; r < steps; r += 1) {
      const ym = minY + (r + 0.5) * dy;
      for (let c = 0; c < steps; c += 1) {
        const xm = minX + (c + 0.5) * dx;
        if (isInside(xm, ym)) area += dx * dy;
      }
    }

    const bisect2D = (xIn, yIn, xOut, yOut) => {
      let ax = xIn, ay = yIn, bx = xOut, by = yOut;
      for (let i = 0; i < 10; i += 1) {
        const mx = 0.5 * (ax + bx);
        const my = 0.5 * (ay + by);
        if (isInside(mx, my)) { ax = mx; ay = my; }
        else { bx = mx; by = my; }
      }
      const id = pos.length / 3;
      pos.push(ax, ay, z0);
      return id;
    };

    const outlinePts = [];
    const emitTri = (k0, k1, k2) => {
      const ks = [k0, k1, k2];
      const vs = [inside[k0] === 1, inside[k1] === 1, inside[k2] === 1];
      const cnt = (vs[0] ? 1 : 0) + (vs[1] ? 1 : 0) + (vs[2] ? 1 : 0);
      if (cnt === 0) return;
      if (cnt === 3) {
        idx.push(vMap[k0], vMap[k1], vMap[k2]);
        return;
      }
      const gx = (k) => minX + (k % stride) * dx;
      const gy = (k) => minY + Math.floor(k / stride) * dy;
      if (cnt === 1) {
        const rot = vs[0] ? 0 : (vs[1] ? 1 : 2);
        const a = ks[rot], b = ks[(rot + 1) % 3], c = ks[(rot + 2) % 3];
        const pAB = bisect2D(gx(a), gy(a), gx(b), gy(b));
        const pAC = bisect2D(gx(a), gy(a), gx(c), gy(c));
        idx.push(vMap[a], pAB, pAC);
        outlinePts.push(
          pos[pAB * 3], pos[pAB * 3 + 1], z0,
          pos[pAC * 3], pos[pAC * 3 + 1], z0
        );
      } else {
        const inv = !vs[0] ? 0 : (!vs[1] ? 1 : 2);
        const a = ks[(inv + 1) % 3], b = ks[(inv + 2) % 3], c = ks[inv];
        const pAC = bisect2D(gx(a), gy(a), gx(c), gy(c));
        const pBC = bisect2D(gx(b), gy(b), gx(c), gy(c));
        idx.push(vMap[a], vMap[b], pBC, vMap[a], pBC, pAC);
        outlinePts.push(
          pos[pBC * 3], pos[pBC * 3 + 1], z0,
          pos[pAC * 3], pos[pAC * 3 + 1], z0
        );
      }
    };

    for (let r = 0; r < steps; r += 1) {
      for (let c = 0; c < steps; c += 1) {
        const a = r * stride + c;
        emitTri(a, a + 1, a + stride);
        emitTri(a + 1, a + stride + 1, a + stride);
      }
    }

    if (idx.length >= 3) {
      const sliceGeo = new THREE.BufferGeometry();
      sliceGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      sliceGeo.setIndex(idx);
      sliceGeo.computeVertexNormals();
      const sliceMesh = new THREE.Mesh(
        sliceGeo,
        new THREE.MeshBasicMaterial({
          color: 0xf43f5e,
          transparent: true,
          opacity: 0.78,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      );
      group.add(sliceMesh);
    }

    if (outlinePts.length >= 6) {
      const lineGeo = new THREE.BufferGeometry();
      lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(outlinePts, 3));
      group.add(new THREE.LineSegments(lineGeo, new THREE.LineBasicMaterial({ color: 0xfda4af })));
    }

    // Translucent horizontal guide plane
    const pad = 0.12 * Math.max(1, maxX - minX, maxY - minY);
    const pw = (maxX - minX) + 2 * pad;
    const ph = (maxY - minY) + 2 * pad;
    const refGeo = new THREE.PlaneGeometry(pw, ph);
    const refPlane = new THREE.Mesh(
      refGeo,
      new THREE.MeshBasicMaterial({
        color: 0xf43f5e,
        transparent: true,
        opacity: 0.1,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    refPlane.position.set(0.5 * (minX + maxX), 0.5 * (minY + maxY), z0);
    group.add(refPlane);

    return {
      group,
      infoText: `水平截面 z = ${z0.toFixed(2)} · 截面面积 S(z) ≈ ${area.toFixed(3)}`,
    };
  }

  // x-slice or y-slice ("先一后二 · 穿线法")
  const isXFixed = sliceMode === 'x-slice';
  const fixedVal = isXFixed
    ? minX + clampedRatio * (maxX - minX)
    : minY + clampedRatio * (maxY - minY);
  const varMin = isXFixed ? minY : minX;
  const varMax = isXFixed ? maxY : maxX;
  const samples = 140;

  const ribbonPos = [];
  const ribbonIdx = [];
  const topCurve = [];
  const botCurve = [];
  const validSamples = [];

  let prevValid = false;
  for (let i = 0; i <= samples; i += 1) {
    const s = varMin + ((varMax - varMin) * i) / samples;
    const x = isXFixed ? fixedVal : s;
    const y = isXFixed ? s : fixedVal;
    if (!inDomainXY(x, y)) {
      prevValid = false;
      continue;
    }
    const zt = topFn(x, y, 0);
    const zb = bottomFn(x, y, 0);
    if (!Number.isFinite(zt) || !Number.isFinite(zb) || zt < zb - 1e-6) {
      prevValid = false;
      continue;
    }
    const ct = Math.max(zt, zb);
    const base = ribbonPos.length / 3;
    ribbonPos.push(x, y, zb, x, y, ct);
    topCurve.push(x, y, ct);
    botCurve.push(x, y, zb);
    validSamples.push({ x, y, zb, zt: ct });
    if (prevValid) {
      ribbonIdx.push(base - 2, base, base - 1, base - 1, base, base + 1);
    }
    prevValid = true;
  }

  if (ribbonIdx.length >= 3) {
    const ribGeo = new THREE.BufferGeometry();
    ribGeo.setAttribute('position', new THREE.Float32BufferAttribute(ribbonPos, 3));
    ribGeo.setIndex(ribbonIdx);
    ribGeo.computeVertexNormals();
    group.add(
      new THREE.Mesh(
        ribGeo,
        new THREE.MeshBasicMaterial({
          color: 0xf43f5e,
          transparent: true,
          opacity: 0.62,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      )
    );
  }

  let infoText = isXFixed ? `竖直截面 x = ${fixedVal.toFixed(2)}` : `竖直截面 y = ${fixedVal.toFixed(2)}`;

  // Add "穿线法" vertical piercing needle at midpoint of valid slice!
  if (validSamples.length > 0) {
    const mid = validSamples[Math.floor(validSamples.length / 2)];
    const markerRadius = Math.max(0.035, 0.028 * Math.max(1, maxX - minX, maxY - minY));
    const extend = 0.25 * Math.max(1, maxZ - minZ);

    // Dashed guide line from projection plane up past top exit
    const rayGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(mid.x, mid.y, Math.min(zProjPlane, mid.zb - extend)),
      new THREE.Vector3(mid.x, mid.y, mid.zt + extend),
    ]);
    const rayMat = new THREE.LineDashedMaterial({
      color: 0x94a3b8,
      dashSize: markerRadius * 2.2,
      gapSize: markerRadius * 1.4,
    });
    const rayLine = new THREE.Line(rayGeo, rayMat);
    rayLine.computeLineDistances();
    group.add(rayLine);

    // Solid highlighted segment inside Ω: [zb, zt]
    const segGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(mid.x, mid.y, mid.zb),
      new THREE.Vector3(mid.x, mid.y, mid.zt),
    ]);
    group.add(new THREE.Line(segGeo, new THREE.LineBasicMaterial({ color: 0xfef08a })));

    // Entry sphere (下限穿入点 - sky blue) & Exit sphere (上限穿出点 - amber)
    const sphereGeo = new THREE.SphereGeometry(markerRadius, 16, 16);
    const entryDot = new THREE.Mesh(sphereGeo, new THREE.MeshBasicMaterial({ color: 0x38bdf8 }));
    entryDot.position.set(mid.x, mid.y, mid.zb);
    group.add(entryDot);

    const exitDot = new THREE.Mesh(sphereGeo.clone(), new THREE.MeshBasicMaterial({ color: 0xfbbf24 }));
    exitDot.position.set(mid.x, mid.y, mid.zt);
    group.add(exitDot);

    // Projection dot on Dxy
    const projDot = new THREE.Mesh(
      new THREE.SphereGeometry(markerRadius * 0.75, 12, 12),
      new THREE.MeshBasicMaterial({ color: 0x34d399 })
    );
    projDot.position.set(mid.x, mid.y, zProjPlane);
    group.add(projDot);

    infoText += ` · 穿线点 (${mid.x.toFixed(2)}, ${mid.y.toFixed(2)})：穿入 z₁=${mid.zb.toFixed(2)} → 穿出 z₂=${mid.zt.toFixed(2)}`;
  }

  return { group, infoText };
}
