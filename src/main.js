import './styles/main.css';
import { SceneManager } from './scene/sceneManager.js';
import { buildEquationsScene, buildSolidScene } from './math/geometryBuilder.js';
import { buildSliceGroup } from './math/slicer.js';
import { equationToLatex, exprToLatex } from './math/parser.js';
import {
  EQUATION_PRESETS,
  SOLID_PRESETS,
  PYTHON_PRESETS,
  DEFAULT_HTML_TEMPLATE,
} from './data/presets.js';
import { renderLatex, renderMixedMathHtml } from './ui/katexHelper.js';
import { CodeSandboxController } from './sandbox/codeRunner.js';

const $ = (id) => document.getElementById(id);

// Hydrate any static `$...$` math inside labels on boot
document.querySelectorAll('span, p').forEach((el) => {
  if (el.children.length === 0 && el.textContent.includes('$')) {
    el.innerHTML = renderMixedMathHtml(el.textContent);
  }
});

// Initialize 3D Scene
const sceneManager = new SceneManager($('canvasMount'));

// Initialize Code Sandbox
const sandboxController = new CodeSandboxController({
  sandboxIframe: $('pyodideSandbox'),
  statusEl: $('pythonStatus'),
  plotContainer: null,
  fullscreenOverlay: $('sandboxFullscreenOverlay'),
  fullscreenTitle: $('sandboxFullscreenTitle'),
  fullscreenBody: $('sandboxFullscreenBody'),
  closeFullscreenBtn: $('closeSandboxFullscreen'),
});

// Application State
let activeMode = 'equation'; // 'equation' | 'solid' | 'code'
let activeDomainType = 'disk'; // 'disk' | 'x-type' | 'y-type' | 'auto'
let currentSolidSampler = null;
let activeSliceMode = 'none'; // 'none' | 'z-slice' | 'x-slice' | 'y-slice'
let slicePlaying = false;
let sliceAnimDir = 1;
let sliceRatio = 0.5;

// ================= POPULATE PRESET SELECTS =================
function initPresets() {
  const eqSelect = $('eqPresetSelect');
  EQUATION_PRESETS.forEach((p, idx) => {
    const opt = document.createElement('option');
    opt.value = p.id;
    opt.textContent = `${idx + 1}. [${p.tag}] ${p.title}`;
    eqSelect.appendChild(opt);
  });
  const eqCustomOpt = document.createElement('option');
  eqCustomOpt.value = '__custom__';
  eqCustomOpt.textContent = '✏️ 自定义曲面 / 联立方程';
  eqSelect.appendChild(eqCustomOpt);

  const solidSelect = $('solidPresetSelect');
  SOLID_PRESETS.forEach((p, idx) => {
    const opt = document.createElement('option');
    opt.value = p.id;
    opt.textContent = `${idx + 1}. [${p.tag}] ${p.title}`;
    solidSelect.appendChild(opt);
  });
  const solidCustomOpt = document.createElement('option');
  solidCustomOpt.value = '__custom__';
  solidCustomOpt.textContent = '✏️ 自定义积分区域 Ω';
  solidSelect.appendChild(solidCustomOpt);

  const pySelect = $('pyPresetSelect');
  PYTHON_PRESETS.forEach((p, idx) => {
    const opt = document.createElement('option');
    opt.value = p.id;
    opt.textContent = `${idx + 1}. ${p.title}`;
    pySelect.appendChild(opt);
  });
  $('pythonCode').value = PYTHON_PRESETS[0].code;
}

// ================= EQUATION MODE LOGIC =================
function updateEquationFormulaPreview(preset = null) {
  const rawEq = $('equationExpr').value;
  const rawCond = $('eqCondition').value.trim();
  if (preset) {
    renderLatex($('eqLatexPreview'), preset.latex, true);
    $('eqTipContent').innerHTML = renderMixedMathHtml(preset.tip);
  } else {
    let tex = equationToLatex(rawEq);
    if (rawCond) tex += ` \\quad \\left(${rawCond.replace(/<=/g, '\\le').replace(/>=/g, '\\ge')}\\right)`;
    renderLatex($('eqLatexPreview'), tex || '\\text{请输入方程}', true);
    $('eqTipContent').innerHTML = renderMixedMathHtml(
      '支持显式曲面 $z=f(x,y)$、二次隐式曲面 $F(x,y,z)=0$，也可用分号 `;` 隔开多个方程（如 `x^2+y^2+z^2=4; x+y+z=1`）自动标出黄色三维交线。'
    );
  }
}

function applyEquationLayerVisibility() {
  const showSurf = $('toggleEqSurface').checked;
  const showContours = $('toggleEqContours').checked;
  const showInter = $('toggleEqIntersections').checked;

  sceneManager.contentGroup.traverse((obj) => {
    if (obj.userData.role === 'surface') obj.visible = showSurf;
    else if (obj.userData.role === 'contours') obj.visible = showContours && showSurf;
    else if (obj.userData.role === 'intersection') obj.visible = showInter;
  });
}

function renderEquationMode(resetCamera = true) {
  const errEl = $('equationError');
  errEl.classList.add('hidden');
  try {
    const expr = $('equationExpr').value;
    const L = Number($('domainL').value);
    const cond = $('eqCondition').value;
    const result = buildEquationsScene(expr, L, cond);
    sceneManager.replaceContent(result.group, result.span, result.centerZ, resetCamera);
    applyEquationLayerVisibility();
  } catch (error) {
    errEl.textContent = error.message;
    errEl.classList.remove('hidden');
  }
}

function loadEquationPreset(presetId) {
  const preset = EQUATION_PRESETS.find((p) => p.id === presetId);
  if (!preset) return;
  $('equationExpr').value = preset.expr;
  $('domainL').value = preset.L;
  $('eqCondition').value = preset.cond || '';
  updateEquationFormulaPreview(preset);
  renderEquationMode(true);
}

// ================= SOLID MODE LOGIC =================
function setDomainTypeUI(domainType) {
  activeDomainType = domainType;
  document.querySelectorAll('.domainTypeBtn').forEach((btn) => {
    const active = btn.dataset.domain === domainType;
    btn.className = active
      ? 'domainTypeBtn rounded bg-emerald-700 py-1 font-medium text-white shadow-sm'
      : 'domainTypeBtn rounded py-1 text-slate-300 hover:text-white';
  });
  $('domainDiskFields').classList.toggle('hidden', domainType !== 'disk');
  $('domainXFields').classList.toggle('hidden', domainType !== 'x-type');
  $('domainYFields').classList.toggle('hidden', domainType !== 'y-type');
  $('domainAutoFields').classList.toggle('hidden', domainType !== 'auto');
}

function buildCustomSolidLatex() {
  const zTop = exprToLatex($('topExpr').value);
  const zBot = exprToLatex($('bottomExpr').value);
  let domTex = '';
  if (activeDomainType === 'disk') {
    const R = exprToLatex($('radiusExpr').value);
    const cx = $('centerXExpr').value.trim();
    const cy = $('centerYExpr').value.trim();
    const xTerm = cx && cx !== '0' ? `(x - ${exprToLatex(cx)})^2` : 'x^2';
    const yTerm = cy && cy !== '0' ? `(y - ${exprToLatex(cy)})^2` : 'y^2';
    domTex = `D_{xy}: ${xTerm} + ${yTerm} \\le \\left(${R}\\right)^2`;
  } else if (activeDomainType === 'x-type') {
    domTex = `D_{xy}: ${exprToLatex($('xMinExpr').value)} \\le x \\le ${exprToLatex($('xMaxExpr').value)},\\; ${exprToLatex($('y1Expr').value)} \\le y \\le ${exprToLatex($('y2Expr').value)}`;
  } else if (activeDomainType === 'y-type') {
    domTex = `D_{xy}: ${exprToLatex($('yMinExpr').value)} \\le y \\le ${exprToLatex($('yMaxExpr').value)},\\; ${exprToLatex($('x1Expr').value)} \\le x \\le ${exprToLatex($('x2Expr').value)}`;
  } else {
    domTex = `D_{xy}: z_1(x,y) \\le z_2(x,y)`;
  }
  return `\\Omega:\\; ${zBot} \\le z \\le ${zTop}, \\quad ${domTex}`;
}

function updateSolidFormulaPreview(preset = null) {
  if (preset) {
    renderLatex($('solidLatexPreview'), preset.latex, false);
    renderLatex($('solidIntegralLatex'), preset.integralLatex || '', false);
    $('solidIntegralLatex').classList.toggle('hidden', !preset.integralLatex);
    $('solidTipContent').innerHTML = renderMixedMathHtml(preset.tip);
  } else {
    renderLatex($('solidLatexPreview'), buildCustomSolidLatex(), false);
    $('solidIntegralLatex').classList.add('hidden');
    $('solidTipContent').innerHTML = renderMixedMathHtml(
      '可切换右侧 **穿线切片**（直观观察先一后二上下限穿入/穿出点）或 **先二后一水平截面**（观察截面面积 $S(z)$），并用顶部数值体积 $V$ 核对你的手算积分结果！'
    );
  }
}

function applySolidLayerVisibility() {
  const group = sceneManager.contentGroup;
  group.visible = $('toggleSolidAll').checked;
  const topMesh = group.getObjectByName('topMesh');
  const botMesh = group.getObjectByName('bottomMesh');
  const cylMesh = group.getObjectByName('cylMesh');
  const projMesh = group.getObjectByName('projMesh');
  const topContours = group.getObjectByName('topContours');
  const botContours = group.getObjectByName('botContours');
  const showContours = $('toggleSolidContours').checked;

  if (topMesh) topMesh.visible = $('toggleTop').checked;
  if (botMesh) botMesh.visible = $('toggleBottom').checked;
  if (cylMesh) cylMesh.visible = $('toggleCyl').checked;
  if (projMesh) projMesh.visible = $('toggleProj').checked;
  if (topContours) topContours.visible = showContours && $('toggleTop').checked;
  if (botContours) botContours.visible = showContours && $('toggleBottom').checked;
}

function refreshSliceVisualization() {
  if (activeMode !== 'solid' || !currentSolidSampler || activeSliceMode === 'none') {
    sceneManager.clearSlice();
    $('sliceSliderWrap').classList.add('hidden');
    $('playSliceBtn').classList.add('hidden');
    return;
  }
  $('sliceSliderWrap').classList.remove('hidden');
  $('playSliceBtn').classList.remove('hidden');
  const { group, infoText } = buildSliceGroup(currentSolidSampler, activeSliceMode, sliceRatio);
  sceneManager.replaceSlice(group);
  $('sliceReadout').textContent = infoText;
}

function setSliceMode(mode) {
  activeSliceMode = mode;
  if (mode === 'none') {
    slicePlaying = false;
    $('playSliceBtn').textContent = '▶ 自动演示';
  }
  document.querySelectorAll('.sliceModeBtn').forEach((btn) => {
    const active = btn.dataset.slice === mode;
    btn.className = active
      ? 'sliceModeBtn rounded bg-rose-600 py-1 font-medium text-white shadow-sm'
      : 'sliceModeBtn rounded bg-slate-800 py-1 text-slate-300 hover:text-white';
  });
  refreshSliceVisualization();
}

function renderSolidMode(resetCamera = true) {
  const errEl = $('solidError');
  errEl.classList.add('hidden');
  try {
    const result = buildSolidScene({
      topExpr: $('topExpr').value,
      bottomExpr: $('bottomExpr').value,
      domainType: activeDomainType,
      radiusExpr: $('radiusExpr').value,
      centerXExpr: $('centerXExpr').value,
      centerYExpr: $('centerYExpr').value,
      thetaMinExpr: $('thetaMinExpr').value,
      thetaMaxExpr: $('thetaMaxExpr').value,
      xMinExpr: $('xMinExpr').value,
      xMaxExpr: $('xMaxExpr').value,
      y1Expr: $('y1Expr').value,
      y2Expr: $('y2Expr').value,
      yMinExpr: $('yMinExpr').value,
      yMaxExpr: $('yMaxExpr').value,
      x1Expr: $('x1Expr').value,
      x2Expr: $('x2Expr').value,
      autoLExpr: $('autoLExpr').value,
      extraInequalities: $('solidExtraCond').value,
    });

    currentSolidSampler = result.sampler;
    $('volumeBadge').textContent = `V ≈ ${result.volume.toFixed(3)}`;
    sceneManager.replaceContent(result.group, result.span, result.centerZ, resetCamera);
    applySolidLayerVisibility();
    refreshSliceVisualization();
  } catch (error) {
    errEl.textContent = error.message;
    errEl.classList.remove('hidden');
  }
}

function loadSolidPreset(presetId) {
  const preset = SOLID_PRESETS.find((p) => p.id === presetId);
  if (!preset) return;
  const c = preset.config;
  $('topExpr').value = c.topExpr;
  $('bottomExpr').value = c.bottomExpr;
  setDomainTypeUI(c.domainType);
  if (c.radiusExpr !== undefined) $('radiusExpr').value = c.radiusExpr;
  if (c.centerXExpr !== undefined) $('centerXExpr').value = c.centerXExpr;
  if (c.centerYExpr !== undefined) $('centerYExpr').value = c.centerYExpr;
  if (c.thetaMinExpr !== undefined) $('thetaMinExpr').value = c.thetaMinExpr;
  if (c.thetaMaxExpr !== undefined) $('thetaMaxExpr').value = c.thetaMaxExpr;
  if (c.xMinExpr !== undefined) $('xMinExpr').value = c.xMinExpr;
  if (c.xMaxExpr !== undefined) $('xMaxExpr').value = c.xMaxExpr;
  if (c.y1Expr !== undefined) $('y1Expr').value = c.y1Expr;
  if (c.y2Expr !== undefined) $('y2Expr').value = c.y2Expr;
  if (c.yMinExpr !== undefined) $('yMinExpr').value = c.yMinExpr;
  if (c.yMaxExpr !== undefined) $('yMaxExpr').value = c.yMaxExpr;
  if (c.x1Expr !== undefined) $('x1Expr').value = c.x1Expr;
  if (c.x2Expr !== undefined) $('x2Expr').value = c.x2Expr;
  if (c.autoLExpr !== undefined) $('autoLExpr').value = c.autoLExpr;
  $('solidExtraCond').value = c.extraInequalities || '';

  updateSolidFormulaPreview(preset);
  renderSolidMode(true);
}

// ================= TOP-LEVEL MODE SWITCHING =================
function setAppMode(mode) {
  activeMode = mode;
  slicePlaying = false;
  $('playSliceBtn').textContent = '▶ 自动演示';

  $('equationPanel').classList.toggle('hidden', mode !== 'equation');
  $('solidPanel').classList.toggle('hidden', mode !== 'solid');
  $('codePanel').classList.toggle('hidden', mode !== 'code');
  $('syntaxFooter').classList.toggle('hidden', mode === 'code');

  $('equationLayers').classList.toggle('hidden', mode !== 'equation');
  $('solidLayers').classList.toggle('hidden', mode !== 'solid');
  $('slicingBox').classList.toggle('hidden', mode !== 'solid');

  $('rightPanel').classList.toggle('hidden', mode === 'code');
  $('bottomHint').classList.toggle('hidden', mode === 'code');
  $('leftPanel').classList.toggle('code-mode', mode === 'code');

  document.querySelectorAll('.modeBtn').forEach((btn) => {
    const active = btn.dataset.mode === mode;
    btn.className = active
      ? 'modeBtn rounded-lg bg-cyan-600 px-2 py-1.5 font-medium text-white shadow-sm'
      : 'modeBtn rounded-lg px-2 py-1.5 font-medium text-slate-300 hover:text-white';
  });

  if (mode === 'equation') {
    const preset = EQUATION_PRESETS.find((p) => p.id === $('eqPresetSelect').value);
    updateEquationFormulaPreview(preset || null);
    renderEquationMode(true);
  } else if (mode === 'solid') {
    const preset = SOLID_PRESETS.find((p) => p.id === $('solidPresetSelect').value);
    updateSolidFormulaPreview(preset || null);
    renderSolidMode(true);
  }
}

// ================= EVENT BINDINGS =================
function bindEvents() {
  // Mode buttons
  document.querySelectorAll('.modeBtn').forEach((btn) => {
    btn.addEventListener('click', () => setAppMode(btn.dataset.mode));
  });

  // Panel Collapse / Expand (especially helpful on mobile!)
  const setupCollapse = (btnId, bodyId) => {
    const btn = $(btnId);
    const body = $(bodyId);
    btn.addEventListener('click', () => {
      const isHidden = body.classList.toggle('hidden');
      btn.textContent = isHidden ? '展开' : '收起';
    });
  };
  setupCollapse('toggleLeftBodyBtn', 'leftPanelBody');
  setupCollapse('toggleRightBodyBtn', 'rightPanelBody');

  // Equation mode bindings
  $('eqPresetSelect').addEventListener('change', (e) => {
    if (e.target.value !== '__custom__') loadEquationPreset(e.target.value);
  });
  const onCustomEqEdit = () => {
    $('eqPresetSelect').value = '__custom__';
    updateEquationFormulaPreview(null);
  };
  $('equationExpr').addEventListener('input', onCustomEqEdit);
  $('eqCondition').addEventListener('input', onCustomEqEdit);
  $('equationBtn').addEventListener('click', () => renderEquationMode(true));

  ['equationExpr', 'domainL', 'eqCondition'].forEach((id) => {
    $(id).addEventListener('keydown', (e) => {
      if (e.key === 'Enter') renderEquationMode(true);
    });
  });

  // Equation layers
  ['toggleEqSurface', 'toggleEqContours', 'toggleEqIntersections'].forEach((id) => {
    $(id).addEventListener('change', applyEquationLayerVisibility);
  });

  // Solid mode bindings
  $('solidPresetSelect').addEventListener('change', (e) => {
    if (e.target.value !== '__custom__') loadSolidPreset(e.target.value);
  });
  document.querySelectorAll('.domainTypeBtn').forEach((btn) => {
    btn.addEventListener('click', () => {
      $('solidPresetSelect').value = '__custom__';
      setDomainTypeUI(btn.dataset.domain);
      updateSolidFormulaPreview(null);
    });
  });

  const solidInputIds = [
    'topExpr', 'bottomExpr', 'radiusExpr', 'centerXExpr', 'centerYExpr',
    'thetaMinExpr', 'thetaMaxExpr', 'xMinExpr', 'xMaxExpr', 'y1Expr', 'y2Expr',
    'yMinExpr', 'yMaxExpr', 'x1Expr', 'x2Expr', 'autoLExpr', 'solidExtraCond',
  ];
  solidInputIds.forEach((id) => {
    const el = $(id);
    el.addEventListener('input', () => {
      $('solidPresetSelect').value = '__custom__';
      updateSolidFormulaPreview(null);
    });
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') renderSolidMode(true);
    });
  });
  $('updateSolidBtn').addEventListener('click', () => renderSolidMode(true));

  // Solid layers
  ['toggleSolidAll', 'toggleTop', 'toggleBottom', 'toggleCyl', 'toggleProj', 'toggleSolidContours'].forEach((id) => {
    $(id).addEventListener('change', applySolidLayerVisibility);
  });

  // Shared Axes & Grid toggles
  $('toggleAxes').addEventListener('change', (e) => sceneManager.setAxesVisible(e.target.checked));
  $('toggleGrid').addEventListener('change', (e) => sceneManager.setGridVisible(e.target.checked));

  // Slicing controls
  document.querySelectorAll('.sliceModeBtn').forEach((btn) => {
    btn.addEventListener('click', () => setSliceMode(btn.dataset.slice));
  });
  $('sliceSlider').addEventListener('input', (e) => {
    sliceRatio = Number(e.target.value) / 100;
    refreshSliceVisualization();
  });
  $('playSliceBtn').addEventListener('click', () => {
    slicePlaying = !slicePlaying;
    $('playSliceBtn').textContent = slicePlaying ? '⏸ 暂停演示' : '▶ 自动演示';
  });

  // Camera view presets & PNG export
  document.querySelectorAll('.viewPresetBtn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.viewPresetBtn').forEach((b) => {
        b.className = b === btn
          ? 'viewPresetBtn rounded-lg bg-indigo-600/90 py-1.5 font-medium text-white hover:bg-indigo-500'
          : 'viewPresetBtn rounded-lg bg-slate-800 py-1.5 text-slate-200 hover:bg-slate-700';
      });
      sceneManager.setViewPreset(btn.dataset.view, true);
    });
  });
  $('exportPngBtn').addEventListener('click', () => {
    sceneManager.exportScreenshot(`kaoyan-3d-${activeMode}.png`);
  });

  // Keyboard 1~4 view shortcuts when not typing
  window.addEventListener('keydown', (e) => {
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (activeMode === 'code') return;
    const map = { '1': 'default', '2': 'z-top', '3': 'x-front', '4': 'y-front' };
    if (map[e.key]) {
      sceneManager.setViewPreset(map[e.key], true);
    }
  });

  // Code Sandbox sub-tabs & buttons
  const switchCodeTab = (tab) => {
    const isPy = tab === 'python';
    $('pythonCodeSection').classList.toggle('hidden', !isPy);
    $('htmlCodeSection').classList.toggle('hidden', isPy);
    $('pythonCodeMode').className = isPy
      ? 'rounded-md bg-cyan-600 px-2 py-1.5 font-medium text-white'
      : 'rounded-md px-2 py-1.5 font-medium text-slate-300 hover:text-white';
    $('htmlCodeMode').className = !isPy
      ? 'rounded-md bg-cyan-600 px-2 py-1.5 font-medium text-white'
      : 'rounded-md px-2 py-1.5 font-medium text-slate-300 hover:text-white';
  };
  $('pythonCodeMode').addEventListener('click', () => switchCodeTab('python'));
  $('htmlCodeMode').addEventListener('click', () => switchCodeTab('html'));

  $('pyPresetSelect').addEventListener('change', (e) => {
    const p = PYTHON_PRESETS.find((item) => item.id === e.target.value);
    if (p) $('pythonCode').value = p.code;
  });

  $('runPythonCode').addEventListener('click', async () => {
    const btn = $('runPythonCode');
    btn.disabled = true;
    try {
      await sandboxController.runPython($('pythonCode').value);
    } finally {
      btn.disabled = false;
    }
  });

  $('loadDemoHtmlBtn').addEventListener('click', () => {
    $('htmlCode').value = DEFAULT_HTML_TEMPLATE;
    $('codeError').classList.add('hidden');
  });

  $('previewCodeBtn').addEventListener('click', () => {
    const code = $('htmlCode').value.trim();
    const err = $('codeError');
    err.classList.add('hidden');
    if (!code) {
      err.textContent = '请先输入或点击“填入心形线示例”再预览。';
      err.classList.remove('hidden');
      return;
    }
    const page =
      /<html[\s>]/i.test(code) || /<!doctype/i.test(code)
        ? code
        : `<!doctype html><html><head><meta charset="utf-8"></head><body>${code}</body></html>`;
    const frame = $('codePreview');
    frame.srcdoc = page;
    frame.classList.remove('hidden');
  });

  $('fullscreenHtmlBtn').addEventListener('click', () => {
    const code = $('htmlCode').value.trim();
    const err = $('codeError');
    err.classList.add('hidden');
    if (!code) {
      err.textContent = '请先输入或点击“填入心形线示例”再全屏预览。';
      err.classList.remove('hidden');
      return;
    }
    sandboxController.openHtmlFullscreen(code);
  });
}

// Slice auto-play animation loop
let lastSliceFrame = performance.now();
function tickSliceAnimation(now) {
  const dt = Math.min(0.05, (now - lastSliceFrame) / 1000);
  lastSliceFrame = now;
  if (slicePlaying && activeMode === 'solid' && activeSliceMode !== 'none') {
    sliceRatio += sliceAnimDir * dt * 0.28;
    if (sliceRatio >= 0.95) {
      sliceRatio = 0.95;
      sliceAnimDir = -1;
    } else if (sliceRatio <= 0.05) {
      sliceRatio = 0.05;
      sliceAnimDir = 1;
    }
    $('sliceSlider').value = String(Math.round(sliceRatio * 100));
    refreshSliceVisualization();
  }
  requestAnimationFrame(tickSliceAnimation);
}

// Boot
initPresets();
bindEvents();
loadEquationPreset(EQUATION_PRESETS[0].id);
requestAnimationFrame(tickSliceAnimation);
