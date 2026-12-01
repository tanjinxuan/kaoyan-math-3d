/**
 * Sandboxed browser-side HTML/JS previewer & Pyodide Python + Plotly runner.
 * Fixes the `figureProxy.destroy is not a function` bug when Pyodide returns
 * a primitive JS string for `_figure_json`, and adds resilient CDN fallback + fullscreen modal.
 */

const PYODIDE_CDNS = [
  'https://cdn.jsdelivr.net/pyodide/v0.27.4/full/',
  'https://cdn.jsdelivr.net/pyodide/v0.26.4/full/',
];

const PLOTLY_CDNS = [
  'https://cdn.plot.ly/plotly-2.35.2.min.js',
  'https://cdn.plot.ly/plotly-4.1.1.min.js',
];

function loadScriptWithFallback(urls) {
  return new Promise((resolve, reject) => {
    let idx = 0;
    const tryNext = () => {
      if (idx >= urls.length) {
        reject(new Error('图表库脚本加载失败，请检查网络连接后重试。'));
        return;
      }
      const script = document.createElement('script');
      script.src = urls[idx++];
      script.onload = () => resolve();
      script.onerror = () => {
        script.remove();
        tryNext();
      };
      document.head.appendChild(script);
    };
    tryNext();
  });
}

export class CodeSandboxController {
  constructor({
    sandboxIframe,
    statusEl,
    plotContainer,
    fullscreenOverlay,
    fullscreenTitle,
    fullscreenBody,
    closeFullscreenBtn,
  }) {
    this.sandboxIframe = sandboxIframe;
    this.statusEl = statusEl;
    this.plotContainer = plotContainer;
    this.fullscreenOverlay = fullscreenOverlay;
    this.fullscreenTitle = fullscreenTitle;
    this.fullscreenBody = fullscreenBody;
    this.closeFullscreenBtn = closeFullscreenBtn;

    this.pythonReadyPromise = null;
    this.plotlyReadyPromise = null;
    this.runCounter = 0;
    this.pendingRun = null;

    window.addEventListener('message', (event) => {
      if (event.source !== this.sandboxIframe.contentWindow) return;
      const msg = event.data;
      if (!msg) return;
      if (msg.type === 'status') {
        this.setStatus(msg.text, false);
      } else if (msg.type === 'plot' && this.pendingRun?.id === msg.id) {
        this.pendingRun.resolve(msg.json);
        this.pendingRun = null;
      } else if (msg.type === 'error' && this.pendingRun?.id === msg.id) {
        this.pendingRun.reject(new Error(msg.message));
        this.pendingRun = null;
      }
    });

    if (this.closeFullscreenBtn) {
      this.closeFullscreenBtn.addEventListener('click', () => this.closeFullscreen());
    }
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !this.fullscreenOverlay.classList.contains('hidden')) {
        this.closeFullscreen();
      }
    });
  }

  setStatus(text, isError = false) {
    if (!this.statusEl) return;
    this.statusEl.textContent = text;
    this.statusEl.className = isError
      ? 'mt-2 rounded-lg border border-rose-500/40 bg-rose-950/50 px-2.5 py-1.5 text-[11px] leading-relaxed text-rose-200'
      : 'mt-2 text-[11px] text-cyan-300/90';
    if (!text) this.statusEl.className = 'hidden';
  }

  ensurePlotly() {
    if (window.Plotly) return Promise.resolve();
    if (!this.plotlyReadyPromise) {
      this.plotlyReadyPromise = loadScriptWithFallback(PLOTLY_CDNS).catch((err) => {
        this.plotlyReadyPromise = null;
        throw err;
      });
    }
    return this.plotlyReadyPromise;
  }

  ensurePythonRuntime() {
    if (this.pythonReadyPromise) return this.pythonReadyPromise;

    const sandboxHtml = `<!doctype html>
<html>
<head><meta charset="utf-8"></head>
<body>
<script>
  const CDNS = ${JSON.stringify(PYODIDE_CDNS)};
  let pyodideInstance = null;
  let initPromise = null;

  function loadPyodideScript(baseUrl) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = baseUrl + 'pyodide.js';
      s.onload = () => resolve(baseUrl);
      s.onerror = () => { s.remove(); reject(new Error('Failed ' + baseUrl)); };
      document.head.appendChild(s);
    });
  }

  async function prepareRuntime() {
    if (initPromise) return initPromise;
    initPromise = (async () => {
      parent.postMessage({ type: 'status', text: '首次启动：正在加载浏览器内 Python (Pyodide)…' }, '*');
      let activeBase = null;
      for (const base of CDNS) {
        try {
          activeBase = await loadPyodideScript(base);
          break;
        } catch (_e) {}
      }
      if (!activeBase) throw new Error('无法从 CDN 加载 Pyodide，请检查网络连接。');

      pyodideInstance = await loadPyodide({ indexURL: activeBase });
      parent.postMessage({ type: 'status', text: '正在安装并初始化 NumPy 与 Plotly…' }, '*');
      await pyodideInstance.loadPackage(['micropip', 'numpy']);
      await pyodideInstance.runPythonAsync("import micropip\\nawait micropip.install('plotly')");
      parent.postMessage({ type: 'ready' }, '*');
      return pyodideInstance;
    })();
    return initPromise;
  }

  window.addEventListener('message', async (event) => {
    const req = event.data;
    if (!req || req.type !== 'run') return;
    try {
      const py = await prepareRuntime();
      if (/\\bmatplotlib\\b/.test(req.code)) {
        throw new Error('网页沙箱支持交互式 3D Plotly 绘图；请使用 plotly.graph_objects 并调用 fig.show()。');
      }
      py.globals.set('_user_source', req.code);
      const wrapper = [
        "import plotly.basedatatypes as _basedatatypes",
        "_captured = {}",
        "def _capture_show(self, *args, **kwargs):",
        "    _captured['figure'] = self.to_json()",
        "_basedatatypes.BaseFigure.show = _capture_show",
        "_namespace = {'__name__': '__main__'}",
        "exec(_user_source, _namespace, _namespace)",
        "_figure_json = _captured.get('figure')",
        "if _figure_json is None:",
        "    _fig_candidate = _namespace.get('fig', _namespace.get('figure'))",
        "    if _fig_candidate is not None and hasattr(_fig_candidate, 'to_json'):",
        "        _figure_json = _fig_candidate.to_json()",
        "if _figure_json is None:",
        "    raise RuntimeError('未检测到 Plotly 图表对象，请创建 fig 并调用 fig.show()。')"
      ].join("\\n");

      await py.runPythonAsync(wrapper);
      const figureVal = py.globals.get('_figure_json');
      const figureJson = typeof figureVal === 'string' ? figureVal : String(figureVal);
      if (figureVal && typeof figureVal.destroy === 'function') {
        figureVal.destroy();
      }
      parent.postMessage({ type: 'plot', id: req.id, json: figureJson }, '*');
    } catch (error) {
      parent.postMessage({
        type: 'error',
        id: req.id,
        message: error?.message || String(error)
      }, '*');
    }
  });

  prepareRuntime().catch((err) => {
    parent.postMessage({ type: 'error', message: err?.message || String(err) }, '*');
  });
<\/script>
</body>
</html>`;

    this.pythonReadyPromise = new Promise((resolve, reject) => {
      const timer = window.setTimeout(() => {
        this.pythonReadyPromise = null;
        reject(new Error('Python 运行环境加载超时，请检查网络连接后重试。'));
      }, 180000);

      const onInitMsg = (event) => {
        if (event.source !== this.sandboxIframe.contentWindow) return;
        const msg = event.data;
        if (msg?.type === 'ready') {
          window.clearTimeout(timer);
          window.removeEventListener('message', onInitMsg);
          resolve();
        } else if (msg?.type === 'error' && !msg.id) {
          window.clearTimeout(timer);
          window.removeEventListener('message', onInitMsg);
          this.pythonReadyPromise = null;
          reject(new Error(msg.message));
        }
      };
      window.addEventListener('message', onInitMsg);
      this.sandboxIframe.srcdoc = sandboxHtml;
    });

    return this.pythonReadyPromise;
  }

  async runPython(code) {
    if (!code.trim()) {
      this.setStatus('请先输入 Python / Plotly 绘图代码。', true);
      return;
    }
    this.setStatus('正在准备浏览器内 Python 与 Plotly 环境…', false);
    try {
      await Promise.all([this.ensurePythonRuntime(), this.ensurePlotly()]);
      this.setStatus('正在执行 Python 绘图脚本…', false);
      const id = ++this.runCounter;
      const jsonPromise = new Promise((resolve, reject) => {
        this.pendingRun = { id, resolve, reject };
      });
      this.sandboxIframe.contentWindow.postMessage({ type: 'run', id, code }, '*');
      const figureJson = await jsonPromise;
      await this.openPlotlyFullscreen(figureJson);
      this.setStatus('图表生成成功。', false);
    } catch (error) {
      this.setStatus(error?.message || String(error), true);
    }
  }

  async openPlotlyFullscreen(figureJson) {
    const figure = JSON.parse(figureJson);
    this.fullscreenTitle.textContent = figure.layout?.title?.text || figure.layout?.title || 'Python / Plotly 交互式 3D 图表预览';
    this.fullscreenBody.innerHTML = '';
    const plotDiv = document.createElement('div');
    plotDiv.id = 'pythonPlotCanvas';
    plotDiv.style.width = '100%';
    plotDiv.style.height = '100%';
    this.fullscreenBody.appendChild(plotDiv);
    this.fullscreenOverlay.classList.remove('hidden');

    const layout = {
      ...figure.layout,
      autosize: true,
      paper_bgcolor: figure.layout?.paper_bgcolor || '#070b14',
      plot_bgcolor: figure.layout?.plot_bgcolor || '#070b14',
      margin: { l: 16, r: 16, t: 54, b: 16 },
    };

    await window.Plotly.newPlot(plotDiv, figure.data, layout, {
      responsive: true,
      displayModeBar: true,
      scrollZoom: true,
      displaylogo: false,
    });
  }

  openHtmlFullscreen(rawHtml) {
    const page =
      /<html[\s>]/i.test(rawHtml) || /<!doctype/i.test(rawHtml)
        ? rawHtml
        : `<!doctype html><html><head><meta charset="utf-8"></head><body>${rawHtml}</body></html>`;

    this.fullscreenTitle.textContent = 'HTML / JavaScript 隔离沙箱全屏预览';
    this.fullscreenBody.innerHTML = '';
    const frame = document.createElement('iframe');
    frame.title = 'HTML 全屏代码预览';
    frame.setAttribute('sandbox', 'allow-scripts allow-forms');
    frame.className = 'h-full w-full border-0 bg-slate-950';
    frame.srcdoc = page;
    this.fullscreenBody.appendChild(frame);
    this.fullscreenOverlay.classList.remove('hidden');
  }

  closeFullscreen() {
    const plotDiv = document.getElementById('pythonPlotCanvas');
    if (plotDiv && window.Plotly) {
      window.Plotly.purge(plotDiv);
    }
    this.fullscreenBody.innerHTML = '';
    this.fullscreenOverlay.classList.add('hidden');
  }
}
