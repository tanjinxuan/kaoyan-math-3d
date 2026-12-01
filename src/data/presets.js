/**
 * Curated Kaoyan Mathematics (数一 / 数二 / 数三) presets for 3D quadric surfaces,
 * space curves, and classic double/triple integral bounded solids.
 */

export const EQUATION_PRESETS = [
  {
    id: 'paraboloid',
    title: '旋转抛物面',
    tag: '二次曲面',
    expr: 'z = x^2 + y^2',
    L: 2.2,
    cond: '',
    latex: 'z = x^2 + y^2',
    tip: '平行于 XOY 面的截痕为圆族，重积分中最常搭配平面或球面围成积分区域，优先考虑柱面坐标（极坐标）变换 $x=r\\cos\\theta,\\; y=r\\sin\\theta$。',
  },
  {
    id: 'cone',
    title: '二次圆锥面（上下双锥）',
    tag: '二次曲面',
    expr: 'z^2 = x^2 + y^2',
    L: 2.5,
    cond: '',
    latex: 'z^2 = x^2 + y^2 \\iff z = \\pm\\sqrt{x^2+y^2}',
    tip: '球坐标系下半顶角 $\\varphi = \\frac{\\pi}{4}$ 的常数锥面！考研上半锥常写为 $z = \\sqrt{x^2+y^2}$（可在下方限制条件填入 `z >= 0` 仅看上半锥）。',
  },
  {
    id: 'hemisphere',
    title: '上半球面（自动边界截断）',
    tag: '定义域裁剪',
    expr: 'z = sqrt(4 - x^2 - y^2)',
    L: 2.6,
    cond: '',
    latex: 'z = \\sqrt{4 - x^2 - y^2} \\quad (x^2+y^2 \\le 4)',
    tip: '已支持定义域自适应二分裁剪：即使绘图区间 $[-L,L]$ 超出 $x^2+y^2 \\le 4$，也会自动沿圆周 $z=0$ 平滑收口，不再报错。',
  },
  {
    id: 'saddle',
    title: '马鞍面（双曲抛物面）',
    tag: '多元极值',
    expr: 'z = x^2 - y^2',
    L: 2.2,
    cond: '',
    latex: 'z = x^2 - y^2',
    tip: '多元函数极值经典反例：$(0,0)$ 处一阶偏导均为 $0$（驻点），但 $AC - B^2 = (2)(-2) - 0 = -4 < 0$，故 $(0,0)$ 为鞍点而非极值点。',
  },
  {
    id: 'hyperboloid-1',
    title: '单叶双曲面',
    tag: '二次曲面',
    expr: 'x^2 + y^2 - z^2 = 1',
    L: 2.5,
    cond: '',
    latex: 'x^2 + y^2 - z^2 = 1',
    tip: '方程左端含一个负平方项，整体连通呈“冷却塔/细腰鼓”形，水平截面 $z=z_0$ 为半径 $\\sqrt{1+z_0^2}$ 的圆。',
  },
  {
    id: 'hyperboloid-2',
    title: '双叶双曲面',
    tag: '二次曲面',
    expr: 'z^2 - x^2 - y^2 = 1',
    L: 2.8,
    cond: '',
    latex: 'z^2 - x^2 - y^2 = 1 \\quad (|z| \\ge 1)',
    tip: '方程含两个负平方项，当 $|z| < 1$ 时无实数轨迹，曲面分为上下对称两叶（顶点在 $(0,0,\\pm 1)$）。',
  },
  {
    id: 'viviani-curve',
    title: '维维安尼交线（球面 ∩ 偏心柱）',
    tag: '双曲面交线',
    expr: 'x^2 + y^2 + z^2 = 4; x^2 + y^2 = 2x',
    L: 2.4,
    cond: '',
    latex: '\\begin{cases} x^2 + y^2 + z^2 = 4 \\\\ x^2 + y^2 = 2x \\end{cases}',
    tip: '支持用分号 `;` 同时绘制多个曲面并自动提取黄色三维交线！偏心圆柱 $(x-1)^2+y^2=1$ 内切于半径 $2$ 的球面，呈经典的“8 字马鞍”空间曲线。',
  },
  {
    id: 'plane-paraboloid',
    title: '斜平面截抛物面（斯托克斯曲线）',
    tag: '曲面积分',
    expr: 'z = x^2 + y^2; x + y + z = 2',
    L: 2.4,
    cond: '',
    latex: '\\begin{cases} z = x^2 + y^2 \\\\ x + y + z = 2 \\end{cases}',
    tip: '第一类/第二类曲线积分与斯托克斯公式高频几何背景：交线在 XOY 面上的投影是偏心圆 $(x+\\tfrac{1}{2})^2+(y+\\tfrac{1}{2})^2 = \\tfrac{9}{4}$。',
  },
];

export const SOLID_PRESETS = [
  {
    id: 'ice-cream',
    title: '冰淇淋体（圆锥面 + 球面）',
    tag: '球/柱坐标真题',
    config: {
      topExpr: 'sqrt(2 - x^2 - y^2)',
      bottomExpr: 'sqrt(x^2 + y^2)',
      domainType: 'disk',
      radiusExpr: '1',
      centerXExpr: '0',
      centerYExpr: '0',
      thetaMinExpr: '0',
      thetaMaxExpr: '2*pi',
      extraInequalities: '',
    },
    defaultSlice: 'x-slice',
    latex: '\\Omega:\\; \\sqrt{x^2+y^2} \\le z \\le \\sqrt{2-x^2-y^2}, \\quad D_{xy}: x^2+y^2 \\le 1',
    integralLatex: 'V = \\int_0^{2\\pi} d\\theta \\int_0^{\\pi/4} \\sin\\varphi\\,d\\varphi \\int_0^{\\sqrt{2}} r^2\\,dr = \\frac{4(\\sqrt{2}-1)}{3}\\pi \\approx 1.735',
    tip: '数一三重积分最经典模型：两面交于 $z=1,\\; x^2+y^2=1$。被积函数含 $x^2+y^2+z^2$ 时首选球坐标（$\\varphi \\in [0, \\frac{\\pi}{4}],\\; r \\in [0, \\sqrt{2}]$）；仅含 $x^2+y^2$ 或 $z$ 时也可用柱坐标“先一后二”。',
  },
  {
    id: 'viviani-solid',
    title: '维维安尼体（偏心圆截半球）',
    tag: '偏心极坐标',
    config: {
      topExpr: 'sqrt(4 - x^2 - y^2)',
      bottomExpr: '0',
      domainType: 'disk',
      radiusExpr: '1',
      centerXExpr: '1',
      centerYExpr: '0',
      thetaMinExpr: '0',
      thetaMaxExpr: '2*pi',
      extraInequalities: '',
    },
    defaultSlice: 'x-slice',
    latex: '\\Omega:\\; 0 \\le z \\le \\sqrt{4-x^2-y^2}, \\quad D_{xy}: x^2+y^2 \\le 2x \\iff (x-1)^2+y^2 \\le 1',
    integralLatex: 'V = \\int_{-\\pi/2}^{\\pi/2} d\\theta \\int_0^{2\\cos\\theta} \\sqrt{4-r^2}\\,r\\,dr = \\frac{8}{9}(3\\pi - 4) \\approx 4.822',
    tip: '极坐标高频易错点：圆心在 $(1,0)$ 且过原点，极角范围是 $[-\\frac{\\pi}{2}, \\frac{\\pi}{2}]$（而非 $[0, 2\\pi]$！），极径上限为 $r = 2\\cos\\theta$。注意 $\\int_0^{\\pi/2} \\cos^3\\theta\\,d\\theta$ 与绝对值符号问题！',
  },
  {
    id: 'steinmetz',
    title: '牟合方盖（正交双圆柱交体）',
    tag: '先二后一秒杀',
    config: {
      topExpr: 'min(sqrt(1 - x^2), sqrt(1 - y^2))',
      bottomExpr: '-min(sqrt(1 - x^2), sqrt(1 - y^2))',
      domainType: 'x-type',
      xMinExpr: '-1',
      xMaxExpr: '1',
      y1Expr: '-1',
      y2Expr: '1',
      extraInequalities: '',
    },
    defaultSlice: 'z-slice',
    latex: '\\Omega:\\; x^2+z^2 \\le 1,\\; y^2+z^2 \\le 1',
    integralLatex: 'V = \\int_{-1}^{1} S(z)\\,dz = \\int_{-1}^{1} \\left(2\\sqrt{1-z^2}\\right)^2 dz = 4\\int_{-1}^{1}(1-z^2)dz = \\frac{16}{3} \\approx 5.333',
    tip: '开启右侧“水平截面 z = z₀（先二后一）”拖动观察：任意高度 $z_0$ 的水平截面都是边长为 $2\\sqrt{1-z_0^2}$ 的正方形！用截面法一行算出体积 $\\frac{16}{3}$。',
  },
  {
    id: 'tilted-paraboloid',
    title: '抛物面与斜面围成立体',
    tag: '自然交界域',
    config: {
      topExpr: '2 - x - y',
      bottomExpr: 'x^2 + y^2',
      domainType: 'auto',
      autoLExpr: '2.2',
      extraInequalities: '',
    },
    defaultSlice: 'x-slice',
    latex: '\\Omega:\\; x^2 + y^2 \\le z \\le 2 - x - y',
    integralLatex: 'D_{xy}: \\left(x+\\tfrac{1}{2}\\right)^2 + \\left(y+\\tfrac{1}{2}\\right)^2 \\le \\tfrac{5}{2}, \\quad V = \\iint_{D_{xy}} (2-x-y-x^2-y^2)\\,dxdy = \\frac{25\\pi}{8} \\approx 9.817',
    tip: '联立上下曲面消去 $z$ 得投影圆 $(x+\\tfrac{1}{2})^2+(y+\\tfrac{1}{2})^2 \\le \\tfrac{5}{2}$。计算二重积分时做平移极坐标 $x = -\\tfrac{1}{2}+r\\cos\\theta,\\; y = -\\tfrac{1}{2}+r\\sin\\theta$ 可大幅简化运算！',
  },
  {
    id: 'tetrahedron',
    title: '第一卦限坐标面四面体',
    tag: 'X-型直角坐标',
    config: {
      topExpr: '1 - x - y',
      bottomExpr: '0',
      domainType: 'x-type',
      xMinExpr: '0',
      xMaxExpr: '1',
      y1Expr: '0',
      y2Expr: '1 - x',
      extraInequalities: '',
    },
    defaultSlice: 'x-slice',
    latex: '\\Omega:\\; x \\ge 0,\\; y \\ge 0,\\; z \\ge 0,\\; x + y + z \\le 1',
    integralLatex: 'V = \\int_0^1 dx \\int_0^{1-x} dy \\int_0^{1-x-y} dz = \\frac{1}{6} \\approx 0.167',
    tip: '直角坐标化三重积分为累次积分的标准模板，同时也是高斯公式（散度定理）与轮换对称性 $\\iiint_\\Omega x\\,dV = \\iiint_\\Omega y\\,dV = \\iiint_\\Omega z\\,dV$ 的高频载体。',
  },
  {
    id: 'parabola-sqrt-prism',
    title: '抛物线与根式曲线柱截体',
    tag: '交换积分次序',
    config: {
      topExpr: 'x + y',
      bottomExpr: '0',
      domainType: 'x-type',
      xMinExpr: '0',
      xMaxExpr: '1',
      y1Expr: 'x^2',
      y2Expr: 'sqrt(x)',
      extraInequalities: '',
    },
    defaultSlice: 'x-slice',
    latex: '\\Omega:\\; 0 \\le z \\le x + y, \\quad D_{xy}: 0 \\le x \\le 1,\\; x^2 \\le y \\le \\sqrt{x}',
    integralLatex: 'V = \\int_0^1 dx \\int_{x^2}^{\\sqrt{x}} (x + y)\\,dy = \\int_0^1 dy \\int_{y^2}^{\\sqrt{y}} (x + y)\\,dx = \\frac{3}{10} = 0.300',
    tip: '点击右侧“Z 俯视 (XOY)”可直接俯瞰底面投影域 $D_{xy}$（由 $y=x^2$ 与 $y=\\sqrt{x}$ 围成的叶形区域），直观验证交换积分次序后的上下限！',
  },
  {
    id: 'double-paraboloid',
    title: '双抛物面橄榄立体',
    tag: '先二后一 / 柱坐标',
    config: {
      topExpr: '4 - x^2 - y^2',
      bottomExpr: 'x^2 + y^2',
      domainType: 'disk',
      radiusExpr: 'sqrt(2)',
      centerXExpr: '0',
      centerYExpr: '0',
      thetaMinExpr: '0',
      thetaMaxExpr: '2*pi',
      extraInequalities: '',
    },
    defaultSlice: 'z-slice',
    latex: '\\Omega:\\; x^2 + y^2 \\le z \\le 4 - x^2 - y^2 \\quad (D_{xy}: x^2+y^2 \\le 2)',
    integralLatex: 'V = \\int_0^{2\\pi} d\\theta \\int_0^{\\sqrt{2}} (4 - 2r^2)r\\,dr = 4\\pi \\approx 12.566',
    tip: '若用“先二后一”（截面法），需在交界高度 $z = 2$ 处拆分为两段积分：$\\int_0^2 \\pi z\\,dz + \\int_2^4 \\pi(4-z)\\,dz = 4\\pi$；用柱坐标“先一后二”则无需分段。',
  },
];

export const PYTHON_PRESETS = [
  {
    id: 'sphere-plane',
    title: '球面与平面交线（斯托克斯公式）',
    code: `import numpy as np
import plotly.graph_objects as go

R = 3
theta = np.linspace(0, 2 * np.pi, 100)
phi = np.linspace(0, np.pi, 60)
THETA, PHI = np.meshgrid(theta, phi)
Xs = R * np.sin(PHI) * np.cos(THETA)
Ys = R * np.sin(PHI) * np.sin(THETA)
Zs = R * np.cos(PHI)

x = np.linspace(-3.5, 3.5, 50)
y = np.linspace(-3.5, 3.5, 50)
X, Y = np.meshgrid(x, y)
Z = -X - Y

t = np.linspace(0, 2 * np.pi, 300)
u = np.array([1, -1, 0]) / np.sqrt(2)
v = np.array([1, 1, -2]) / np.sqrt(6)
curve = R * (np.cos(t)[:, None] * u + np.sin(t)[:, None] * v)
Xc, Yc, Zc = curve.T

fig = go.Figure(data=[
    go.Surface(x=Xs, y=Ys, z=Zs, name="球面 x²+y²+z²=9", opacity=0.28, colorscale="Blues", showscale=False),
    go.Surface(x=X, y=Y, z=Z, name="平面 x+y+z=0", opacity=0.36, colorscale="Teal", showscale=False),
    go.Scatter3d(x=Xc, y=Yc, z=Zc, mode="lines", name="大圆交线 Γ", line=dict(color="#fbbf24", width=8))
])
fig.update_layout(
    title="斯托克斯公式：平面 x+y+z=0 截球面所得空间大圆 Γ",
    scene=dict(xaxis_title="X", yaxis_title="Y", zaxis_title="Z", aspectmode="cube"),
    template="plotly_dark"
)
fig.show()`,
  },
  {
    id: 'gradient-contours',
    title: '多元函数曲面与底部等高线投影',
    code: `import numpy as np
import plotly.graph_objects as go

x = np.linspace(-2.5, 2.5, 90)
y = np.linspace(-2.5, 2.5, 90)
X, Y = np.meshgrid(x, y)
Z = (X**2 + 3 * Y**2) * np.exp(-(X**2 + Y**2))

fig = go.Figure(data=[
    go.Surface(
        x=X, y=Y, z=Z,
        colorscale="Viridis",
        contours=dict(
            z=dict(show=True, usecolormap=True, highlightcolor="limegreen", project_z=True)
        ),
        name="z = (x²+3y²)e^{-(x²+y²)}"
    )
])
fig.update_layout(
    title="多元极值分析：z = (x² + 3y²)·exp(-(x² + y²)) 驻点与等高线投影",
    scene=dict(xaxis_title="X", yaxis_title="Y", zaxis_title="Z"),
    template="plotly_dark"
)
fig.show()`,
  },
  {
    id: 'helix-tangent',
    title: '空间螺旋线与切向量（曲线积分）',
    code: `import numpy as np
import plotly.graph_objects as go

t = np.linspace(0, 4 * np.pi, 400)
a, b = 2.0, 0.35
x = a * np.cos(t)
y = a * np.sin(t)
z = b * t

# Sample tangent vectors along helix
ts = np.linspace(0.5, 3.8 * np.pi, 12)
xs, ys, zs = a * np.cos(ts), a * np.sin(ts), b * ts
ux, uy, uz = -a * np.sin(ts), a * np.cos(ts), np.full_like(ts, b)

fig = go.Figure(data=[
    go.Scatter3d(x=x, y=y, z=z, mode="lines", name="螺旋线 r(t)", line=dict(color="#38bdf8", width=7)),
    go.Cone(x=xs, y=ys, z=zs, u=ux, v=uy, w=uz, sizemode="absolute", sizeref=0.55, colorscale="Hot", showscale=False, name="切向量 r'(t)")
])
fig.update_layout(
    title="空间曲线切向量场：r(t) = (2cos t, 2sin t, 0.35t)",
    scene=dict(xaxis_title="X", yaxis_title="Y", zaxis_title="Z", aspectmode="data"),
    template="plotly_dark"
)
fig.show()`,
  },
];

export const DEFAULT_HTML_TEMPLATE = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <style>
    body { margin: 0; background: #0f172a; color: #e2e8f0; font-family: system-ui, sans-serif; display: grid; place-items: center; height: 100vh; }
    canvas { border-radius: 12px; background: #020617; box-shadow: 0 10px 30px rgba(0,0,0,.4); }
  </style>
</head>
<body>
  <canvas id="c" width="520" height="360"></canvas>
  <script>
    // 示例：极坐标心形线 r = a(1 + cos θ) 动态绘制（二重积分经典曲线）
    const canvas = document.getElementById('c');
    const ctx = canvas.getContext('2d');
    let progress = 0;
    function draw() {
      ctx.clearRect(0, 0, 520, 360);
      ctx.strokeStyle = '#334155';
      ctx.beginPath();
      ctx.moveTo(40, 180); ctx.lineTo(480, 180);
      ctx.moveTo(220, 20); ctx.lineTo(220, 340);
      ctx.stroke();

      ctx.strokeStyle = '#22d3ee';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      const maxT = Math.min(Math.PI * 2, progress);
      for (let t = 0; t <= maxT; t += 0.02) {
        const r = 85 * (1 + Math.cos(t));
        const x = 220 + r * Math.cos(t);
        const y = 180 - r * Math.sin(t);
        if (t === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.fillStyle = '#94a3b8';
      ctx.font = '13px sans-serif';
      ctx.fillText('心形线 r = a(1 + cos θ) · 面积 S = (3/2)πa²', 135, 336);
      progress = progress >= Math.PI * 2 + 0.8 ? 0 : progress + 0.05;
      requestAnimationFrame(draw);
    }
    draw();
  </script>
</body>
</html>`;
