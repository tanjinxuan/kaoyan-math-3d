import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

export function disposeGroup(group) {
  if (!group) return;
  group.traverse((object) => {
    if (object.geometry) object.geometry.dispose();
    if (object.material) {
      const mats = Array.isArray(object.material) ? object.material : [object.material];
      for (const mat of mats) {
        if (mat.map) mat.map.dispose();
        mat.dispose();
      }
    }
  });
}

function makeTextSprite(text, color = '#e2e8f0', fontSize = 44, scale = 0.28) {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.font = `600 ${fontSize}px ui-sans-serif, system-ui, -apple-system, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(2, 6, 23, 0.9)';
  ctx.shadowBlur = 6;
  ctx.fillStyle = color;
  ctx.fillText(text, canvas.width / 2, canvas.height / 2);

  const texture = new THREE.CanvasTexture(canvas);
  texture.minFilter = THREE.LinearFilter;
  const spriteMat = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: false,
  });
  const sprite = new THREE.Sprite(spriteMat);
  sprite.scale.set(scale * 2, scale, 1);
  return sprite;
}

export class SceneManager {
  constructor(mountContainer) {
    THREE.Object3D.DEFAULT_UP.set(0, 0, 1);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x070b14);

    this.camera = new THREE.PerspectiveCamera(
      44,
      window.innerWidth / window.innerHeight,
      0.04,
      2500
    );
    this.camera.up.set(0, 0, 1);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      preserveDrawingBuffer: true,
    });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.domElement.setAttribute('aria-label', '可旋转的三维积分区域与曲面模型');
    mountContainer.appendChild(this.renderer.domElement);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.065;
    this.controls.enablePan = true;

    // Studio 3-point lighting for crisp curvature shading
    const hemiLight = new THREE.HemisphereLight(0xe2e8f0, 0x1e293b, 0.85);
    hemiLight.position.set(0, 0, 10);
    this.scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xffffff, 1.05);
    keyLight.position.set(6, 4.5, 8);
    this.scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x93c5fd, 0.55);
    rimLight.position.set(-6, -5, -4);
    this.scene.add(rimLight);

    this.axesGroup = new THREE.Group();
    this.gridGroup = new THREE.Group();
    this.contentGroup = new THREE.Group();
    this.sliceGroup = new THREE.Group();
    this.scene.add(this.gridGroup, this.axesGroup, this.contentGroup, this.sliceGroup);

    this.currentSpan = 2;
    this.currentCenterZ = 0;
    this.axesVisible = true;
    this.gridVisible = true;
    this.cameraAnim = null;

    this._onResize = this._onResize.bind(this);
    window.addEventListener('resize', this._onResize);

    this._animate = this._animate.bind(this);
    this._animate();
  }

  _onResize() {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  }

  _animate() {
    requestAnimationFrame(this._animate);
    if (this.cameraAnim) {
      const now = performance.now();
      const t = Math.min(1, (now - this.cameraAnim.start) / this.cameraAnim.duration);
      const ease = 1 - Math.pow(1 - t, 3);
      this.camera.position.lerpVectors(this.cameraAnim.fromPos, this.cameraAnim.toPos, ease);
      this.controls.target.lerpVectors(this.cameraAnim.fromTarget, this.cameraAnim.toTarget, ease);
      if (t >= 1) this.cameraAnim = null;
    }
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }

  rebuildAxesAndGrid(span = 2) {
    this.currentSpan = span;

    disposeGroup(this.axesGroup);
    this.scene.remove(this.axesGroup);
    this.axesGroup = new THREE.Group();
    this.axesGroup.visible = this.axesVisible;

    const axisLen = span * 1.45;
    const negLen = span * 1.15;
    const coneH = span * 0.11;
    const coneR = span * 0.032;
    const labelScale = Math.max(0.16, span * 0.14);

    // Choose clean tick step (0.5, 1, 2, 5, ...)
    const rawStep = span / 3;
    const mag = Math.pow(10, Math.floor(Math.log10(Math.max(1e-3, rawStep))));
    const norm = rawStep / mag;
    let tickStep = mag;
    if (norm >= 3.5) tickStep = 5 * mag;
    else if (norm >= 1.6) tickStep = 2 * mag;

    const addAxisWithTicks = (dir, colorHex, cssColor, label) => {
      // Positive solid ray
      const posGeo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, 0, 0),
        dir.clone().multiplyScalar(axisLen),
      ]);
      this.axesGroup.add(new THREE.Line(posGeo, new THREE.LineBasicMaterial({ color: colorHex })));

      // Negative dashed ray
      const negGeo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, 0, 0),
        dir.clone().multiplyScalar(-negLen),
      ]);
      const negLine = new THREE.Line(
        negGeo,
        new THREE.LineDashedMaterial({
          color: colorHex,
          transparent: true,
          opacity: 0.35,
          dashSize: span * 0.06,
          gapSize: span * 0.05,
        })
      );
      negLine.computeLineDistances();
      this.axesGroup.add(negLine);

      // Arrow cone
      const cone = new THREE.Mesh(
        new THREE.ConeGeometry(coneR, coneH, 16),
        new THREE.MeshBasicMaterial({ color: colorHex })
      );
      cone.position.copy(dir).multiplyScalar(axisLen + coneH * 0.35);
      // ConeGeometry points +Y by default
      cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      this.axesGroup.add(cone);

      // Axis letter label
      const axisSprite = makeTextSprite(label, cssColor, 46, labelScale * 1.15);
      axisSprite.position.copy(dir).multiplyScalar(axisLen + coneH * 1.35);
      this.axesGroup.add(axisSprite);

      // Numeric tick marks & labels
      const tickHalf = span * 0.025;
      const perp = dir.z !== 0 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1);
      const tickPts = [];
      for (let v = -Math.floor(negLen / tickStep) * tickStep; v <= axisLen - coneH * 0.5; v += tickStep) {
        if (Math.abs(v) < 1e-6) continue;
        const p = dir.clone().multiplyScalar(v);
        tickPts.push(
          p.x - perp.x * tickHalf, p.y - perp.y * tickHalf, p.z - perp.z * tickHalf,
          p.x + perp.x * tickHalf, p.y + perp.y * tickHalf, p.z + perp.z * tickHalf
        );
        const formatted = Number(v.toFixed(2)).toString();
        const tickSprite = makeTextSprite(formatted, '#94a3b8', 32, labelScale * 0.8);
        const offset = perp.clone().multiplyScalar(-span * 0.09);
        tickSprite.position.copy(p).add(offset);
        this.axesGroup.add(tickSprite);
      }
      if (tickPts.length > 0) {
        const tGeo = new THREE.BufferGeometry();
        tGeo.setAttribute('position', new THREE.Float32BufferAttribute(tickPts, 3));
        this.axesGroup.add(
          new THREE.LineSegments(
            tGeo,
            new THREE.LineBasicMaterial({ color: colorHex, transparent: true, opacity: 0.65 })
          )
        );
      }
    };

    addAxisWithTicks(new THREE.Vector3(1, 0, 0), 0xf87171, '#fca5a5', 'X');
    addAxisWithTicks(new THREE.Vector3(0, 1, 0), 0x4ade80, '#86efac', 'Y');
    addAxisWithTicks(new THREE.Vector3(0, 0, 1), 0x60a5fa, '#93c5fd', 'Z');
    this.scene.add(this.axesGroup);

    // Reference XOY grid
    disposeGroup(this.gridGroup);
    this.scene.remove(this.gridGroup);
    this.gridGroup = new THREE.Group();
    this.gridGroup.visible = this.gridVisible;

    const gridSize = Math.ceil(span / tickStep) * tickStep * 2.4;
    const divisions = Math.max(4, Math.round(gridSize / (tickStep * 0.5)));
    const grid = new THREE.GridHelper(gridSize, divisions, 0x334155, 0x1e293b);
    grid.rotation.x = Math.PI / 2;
    grid.position.z = -0.005 * span;
    if (Array.isArray(grid.material)) {
      grid.material.forEach((m) => { m.transparent = true; m.opacity = 0.45; });
    } else {
      grid.material.transparent = true;
      grid.material.opacity = 0.45;
    }
    this.gridGroup.add(grid);
    this.scene.add(this.gridGroup);
  }

  replaceContent(newGroup, span, centerZ, resetCamera = true) {
    disposeGroup(this.contentGroup);
    this.scene.remove(this.contentGroup);
    this.contentGroup = newGroup;
    this.scene.add(this.contentGroup);

    this.clearSlice();
    this.currentCenterZ = Number.isFinite(centerZ) ? centerZ : 0;
    this.rebuildAxesAndGrid(span);
    if (resetCamera) {
      this.setViewPreset('default', false);
    }
  }

  replaceSlice(newSliceGroup) {
    disposeGroup(this.sliceGroup);
    this.scene.remove(this.sliceGroup);
    this.sliceGroup = newSliceGroup;
    this.scene.add(this.sliceGroup);
  }

  clearSlice() {
    disposeGroup(this.sliceGroup);
    this.scene.remove(this.sliceGroup);
    this.sliceGroup = new THREE.Group();
    this.scene.add(this.sliceGroup);
  }

  setViewPreset(preset = 'default', animate = true) {
    const r = this.currentSpan;
    const cz = this.currentCenterZ;
    const toTarget = new THREE.Vector3(0, 0, cz);
    let toPos;

    switch (preset) {
      case 'x-front': // X 正向看 YOZ 面
        toPos = new THREE.Vector3(r * 4.4, 0.001, cz);
        break;
      case 'y-front': // Y 正向看 XOZ 面
        toPos = new THREE.Vector3(0.001, r * 4.4, cz);
        break;
      case 'z-top': // 俯视看 XOY 投影域 Dxy
        toTarget.set(0, 0, 0);
        toPos = new THREE.Vector3(0.001, -0.001, r * 4.4 + Math.abs(cz));
        break;
      case 'default':
      default:
        // Classic Kaoyan textbook octant-I perspective (+X toward viewer-left, +Y right, +Z up)
        toPos = new THREE.Vector3(r * 3.5, r * 2.3, cz + r * 1.75);
        break;
    }

    this.camera.near = Math.max(0.02, r * 0.015);
    this.camera.far = Math.max(1200, r * 120);
    this.camera.updateProjectionMatrix();

    if (animate) {
      this.cameraAnim = {
        start: performance.now(),
        duration: 360,
        fromPos: this.camera.position.clone(),
        toPos,
        fromTarget: this.controls.target.clone(),
        toTarget,
      };
    } else {
      this.cameraAnim = null;
      this.camera.position.copy(toPos);
      this.controls.target.copy(toTarget);
      this.controls.update();
    }
  }

  setAxesVisible(visible) {
    this.axesVisible = visible;
    this.axesGroup.visible = visible;
  }

  setGridVisible(visible) {
    this.gridVisible = visible;
    this.gridGroup.visible = visible;
  }

  exportScreenshot(filename = 'kaoyan-math-3d.png') {
    this.renderer.render(this.scene, this.camera);
    const url = this.renderer.domElement.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
  }
}
