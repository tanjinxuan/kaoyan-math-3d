/**
 * Enhanced mathematical expression parser, evaluator, domain inequality parser,
 * and automatic LaTeX converter for Kaoyan 3D visualization.
 */

const MATH_FUNCTIONS = {
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  cot: (v) => 1 / Math.tan(v),
  sec: (v) => 1 / Math.cos(v),
  csc: (v) => 1 / Math.sin(v),
  asin: Math.asin,
  arcsin: Math.asin,
  acos: Math.acos,
  arccos: Math.acos,
  atan: Math.atan,
  arctan: Math.atan,
  atan2: Math.atan2,
  sinh: Math.sinh,
  cosh: Math.cosh,
  tanh: Math.tanh,
  sqrt: Math.sqrt,
  cbrt: Math.cbrt,
  abs: Math.abs,
  exp: Math.exp,
  ln: Math.log,
  log: Math.log,
  log10: Math.log10,
  lg: Math.log10,
  min: Math.min,
  max: Math.max,
  pow: Math.pow,
  sign: Math.sign,
  floor: Math.floor,
  ceil: Math.ceil,
};

const MULTI_ARG_FUNCS = new Set(['min', 'max', 'pow', 'atan2']);

/**
 * Normalize common Unicode math symbols into ASCII syntax.
 */
export function normalizeMathInput(raw) {
  if (!raw) return '';
  return String(raw)
    .replace(/（/g, '(')
    .replace(/）/g, ')')
    .replace(/，/g, ',')
    .replace(/；/g, ';')
    .replace(/[−–—]/g, '-')
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/²/g, '^2')
    .replace(/³/g, '^3')
    .replace(/π/g, 'pi')
    .replace(/≤/g, '<=')
    .replace(/≥/g, '>=')
    .replace(/\*\*/g, '^')
    .trim();
}

function tokenize(source) {
  const tokens = [];
  const pattern = /\s*(?:(\d+(?:\.\d*)?|\.\d+)(?:([eE][+-]?\d+))?|([a-zA-Z_][a-zA-Z0-9_]*)|([()+\-*/^,]))/y;
  let offset = 0;
  while (offset < source.length) {
    pattern.lastIndex = offset;
    const match = pattern.exec(source);
    if (!match) {
      throw new Error(`表达式含有不支持的字符：“${source[offset]}”`);
    }
    offset = pattern.lastIndex;
    if (match[1] !== undefined) {
      tokens.push({ type: 'number', value: Number(match[1] + (match[2] || '')), raw: match[1] + (match[2] || '') });
    } else if (match[3] !== undefined) {
      tokens.push({ type: 'name', value: match[3].toLowerCase(), raw: match[3] });
    } else {
      tokens.push({ type: 'symbol', value: match[4], raw: match[4] });
    }
  }
  return tokens;
}

function buildAST(tokens) {
  let index = 0;
  const peek = () => tokens[index];
  const take = (val) => {
    if (peek()?.value === val) {
      index += 1;
      return true;
    }
    return false;
  };
  const expect = (val) => {
    if (!take(val)) throw new Error(`表达式中缺少 “${val}”`);
  };

  function parsePrimary() {
    const token = peek();
    if (!token) throw new Error('表达式不完整');
    if (take('(')) {
      const inner = parseExpression();
      expect(')');
      return { type: 'group', expr: inner };
    }
    if (token.type === 'number') {
      index += 1;
      return { type: 'number', value: token.value, raw: token.raw };
    }
    if (token.type === 'name') {
      index += 1;
      const name = token.value;
      if (['x', 'y', 'z', 'r', 'theta', 't', 'u', 'v'].includes(name)) {
        return { type: 'var', name };
      }
      if (name === 'pi') return { type: 'const', name: 'pi', value: Math.PI };
      if (name === 'e') return { type: 'const', name: 'e', value: Math.E };

      const fn = MATH_FUNCTIONS[name];
      if (!fn) {
        // Support implicit variable concatenation like "xy", "xz", "yz"
        if (/^[xyz]{2,3}$/.test(name)) {
          let node = { type: 'var', name: name[0] };
          for (let i = 1; i < name.length; i += 1) {
            node = { type: 'binary', op: '*', left: node, right: { type: 'var', name: name[i] }, implicit: true };
          }
          return node;
        }
        throw new Error(`不支持的变量或函数：“${token.raw}”`);
      }
      expect('(');
      const args = [parseExpression()];
      while (take(',')) args.push(parseExpression());
      expect(')');

      if (name === 'pow' || name === 'atan2') {
        if (args.length !== 2) throw new Error(`${name} 需要 2 个参数`);
      } else if (MULTI_ARG_FUNCS.has(name)) {
        if (args.length < 2) throw new Error(`${name} 至少需要 2 个参数`);
      } else if (args.length !== 1) {
        throw new Error(`${name} 需要 1 个参数`);
      }
      return { type: 'call', name, fn, args };
    }
    throw new Error(`表达式无法解析：“${token.raw}”`);
  }

  function parsePower() {
    const base = parsePrimary();
    if (take('^')) {
      const exponent = parseUnary();
      return { type: 'binary', op: '^', left: base, right: exponent };
    }
    return base;
  }

  function parseUnary() {
    if (take('+')) return parseUnary();
    if (take('-')) {
      return { type: 'unary', op: '-', arg: parseUnary() };
    }
    return parsePower();
  }

  function parseTerm() {
    let left = parseUnary();
    while (true) {
      const next = peek();
      const explicitOp = next?.value === '*' || next?.value === '/';
      const implicitOp =
        next && (next.type === 'number' || next.type === 'name' || next.value === '(');
      if (!explicitOp && !implicitOp) break;
      const op = explicitOp ? tokens[index++].value : '*';
      const right = parseUnary();
      left = { type: 'binary', op, left, right, implicit: !explicitOp };
    }
    return left;
  }

  function parseExpression() {
    let left = parseTerm();
    while (peek()?.value === '+' || peek()?.value === '-') {
      const op = tokens[index++].value;
      const right = parseTerm();
      left = { type: 'binary', op, left, right };
    }
    return left;
  }

  const ast = parseExpression();
  if (index !== tokens.length) {
    throw new Error(`表达式中有多余内容：“${tokens[index].raw}”`);
  }
  return ast;
}

function compileAST(node) {
  switch (node.type) {
    case 'number': {
      const v = node.value;
      return () => v;
    }
    case 'const': {
      const v = node.value;
      return () => v;
    }
    case 'var': {
      switch (node.name) {
        case 'x': return (x) => x;
        case 'y': return (_x, y) => y;
        case 'z': return (_x, _y, z) => z;
        case 'r': return (x, y) => Math.hypot(x, y);
        case 'theta': return (x, y) => Math.atan2(y, x);
        case 't': return (x) => x;
        case 'u': return (x) => x;
        case 'v': return (_x, y) => y;
        default: return () => 0;
      }
    }
    case 'group':
      return compileAST(node.expr);
    case 'unary': {
      const arg = compileAST(node.arg);
      return (x, y, z) => -arg(x, y, z);
    }
    case 'binary': {
      const l = compileAST(node.left);
      const r = compileAST(node.right);
      if (node.op === '+') return (x, y, z) => l(x, y, z) + r(x, y, z);
      if (node.op === '-') return (x, y, z) => l(x, y, z) - r(x, y, z);
      if (node.op === '*') return (x, y, z) => l(x, y, z) * r(x, y, z);
      if (node.op === '/') return (x, y, z) => l(x, y, z) / r(x, y, z);
      if (node.op === '^') {
        // Handle odd integer roots or standard powers cleanly
        if (node.right.type === 'number' && node.right.value === 2) {
          return (x, y, z) => {
            const b = l(x, y, z);
            return b * b;
          };
        }
        if (node.right.type === 'number' && node.right.value === 3) {
          return (x, y, z) => {
            const b = l(x, y, z);
            return b * b * b;
          };
        }
        return (x, y, z) => Math.pow(l(x, y, z), r(x, y, z));
      }
      return () => NaN;
    }
    case 'call': {
      const compiledArgs = node.args.map(compileAST);
      const fn = node.fn;
      if (compiledArgs.length === 1) {
        const a0 = compiledArgs[0];
        return (x, y, z) => fn(a0(x, y, z));
      }
      if (compiledArgs.length === 2) {
        const [a0, a1] = compiledArgs;
        return (x, y, z) => fn(a0(x, y, z), a1(x, y, z));
      }
      return (x, y, z) => fn(...compiledArgs.map((a) => a(x, y, z)));
    }
    default:
      return () => NaN;
  }
}

export function compileExpression(rawSource) {
  const source = normalizeMathInput(rawSource);
  if (!source) throw new Error('表达式不能为空');
  const tokens = tokenize(source);
  const ast = buildAST(tokens);
  const fn = compileAST(ast);
  fn.ast = ast;
  return fn;
}

/**
 * Check whether an AST references variable name `varName`.
 */
export function astUsesVar(node, varName) {
  if (!node) return false;
  if (node.type === 'var') return node.name === varName;
  if (node.type === 'group') return astUsesVar(node.expr, varName);
  if (node.type === 'unary') return astUsesVar(node.arg, varName);
  if (node.type === 'binary') return astUsesVar(node.left, varName) || astUsesVar(node.right, varName);
  if (node.type === 'call') return node.args.some((a) => astUsesVar(a, varName));
  return false;
}

/**
 * Convert parsed AST to clean KaTeX LaTeX string.
 */
function astToLatex(node, parentPrec = 0) {
  if (!node) return '';
  switch (node.type) {
    case 'number':
      return node.raw;
    case 'const':
      return node.name === 'pi' ? '\\pi' : 'e';
    case 'var':
      return node.name === 'theta' ? '\\theta' : node.name;
    case 'group':
      return `\\left(${astToLatex(node.expr, 0)}\\right)`;
    case 'unary': {
      const inner = astToLatex(node.arg, 3);
      const s = `-${inner}`;
      return parentPrec > 3 ? `\\left(${s}\\right)` : s;
    }
    case 'binary': {
      if (node.op === '/') {
        return `\\frac{${astToLatex(node.left, 0)}}{${astToLatex(node.right, 0)}}`;
      }
      if (node.op === '^') {
        const baseNeedsParens =
          node.left.type === 'binary' || node.left.type === 'unary' || node.left.type === 'call';
        const baseStr = baseNeedsParens
          ? `\\left(${astToLatex(node.left, 0)}\\right)`
          : astToLatex(node.left, 4);
        return `${baseStr}^{${astToLatex(node.right, 0)}}`;
      }
      const prec = node.op === '+' || node.op === '-' ? 1 : 2;
      const leftStr = astToLatex(node.left, prec);
      const rightPrec = node.op === '-' ? prec + 0.5 : prec;
      const rightStr = astToLatex(node.right, rightPrec);
      let combined;
      if (node.op === '*') {
        const needDot = !node.implicit || (node.right.type === 'number');
        combined = needDot ? `${leftStr} \\cdot ${rightStr}` : `${leftStr}${rightStr}`;
      } else {
        combined = `${leftStr} ${node.op} ${rightStr}`;
      }
      return parentPrec > prec ? `\\left(${combined}\\right)` : combined;
    }
    case 'call': {
      const argsLatex = node.args.map((a) => astToLatex(a, 0));
      if (node.name === 'sqrt') return `\\sqrt{${argsLatex[0]}}`;
      if (node.name === 'cbrt') return `\\sqrt[3]{${argsLatex[0]}}`;
      if (node.name === 'abs') return `\\left|${argsLatex[0]}\\right|`;
      if (node.name === 'pow') return `\\left(${argsLatex[0]}\\right)^{${argsLatex[1]}}`;
      const texFnMap = {
        sin: '\\sin', cos: '\\cos', tan: '\\tan', cot: '\\cot', sec: '\\sec', csc: '\\csc',
        asin: '\\arcsin', arcsin: '\\arcsin', acos: '\\arccos', arccos: '\\arccos',
        atan: '\\arctan', arctan: '\\arctan', sinh: '\\sinh', cosh: '\\cosh', tanh: '\\tanh',
        ln: '\\ln', log: '\\ln', log10: '\\lg', lg: '\\lg', exp: '\\exp', min: '\\min', max: '\\max',
      };
      const fnTex = texFnMap[node.name] || `\\operatorname{${node.name}}`;
      return `${fnTex}\\left(${argsLatex.join(', ')}\\right)`;
    }
    default:
      return '';
  }
}

export function exprToLatex(rawSource) {
  try {
    const fn = compileExpression(rawSource);
    return astToLatex(fn.ast);
  } catch {
    return rawSource || '';
  }
}

export function equationToLatex(rawSource) {
  const cleaned = normalizeMathInput(rawSource);
  if (!cleaned) return '';
  const parts = cleaned.split(';').map((s) => s.trim()).filter(Boolean);
  return parts
    .map((part) => {
      const eqIdx = part.indexOf('=');
      if (eqIdx > 0 && part[eqIdx - 1] !== '<' && part[eqIdx - 1] !== '>' && part[eqIdx + 1] !== '=') {
        const lhs = part.slice(0, eqIdx).trim();
        const rhs = part.slice(eqIdx + 1).trim();
        return `${exprToLatex(lhs)} = ${exprToLatex(rhs)}`;
      }
      return exprToLatex(part);
    })
    .join(', \\quad ');
}

/**
 * Parse comma- or semicolon-separated inequality conditions, e.g.:
 *   "x >= 0, y >= 0, x^2 + y^2 <= 4"
 *   "0 <= x <= 1"
 * Returns a predicate `(x, y, z) => boolean`.
 */
export function compileInequalities(rawSource) {
  const cleaned = normalizeMathInput(rawSource);
  if (!cleaned) return () => true;

  const clauses = cleaned.split(/[,;]/).map((c) => c.trim()).filter(Boolean);
  const checks = [];

  for (const clause of clauses) {
    // Match chained or binary comparisons: <=, >=, <, >
    const parts = clause.split(/(<=|>=|<|>)/);
    if (parts.length < 3 || parts.length % 2 === 0) {
      throw new Error(`不等式格式有误：“${clause}”（示例：x >= 0, x^2 + y^2 <= 4）`);
    }
    const exprs = [];
    const ops = [];
    for (let i = 0; i < parts.length; i += 2) {
      exprs.push(compileExpression(parts[i]));
      if (i + 1 < parts.length) ops.push(parts[i + 1]);
    }
    for (let i = 0; i < ops.length; i += 1) {
      const leftFn = exprs[i];
      const rightFn = exprs[i + 1];
      const op = ops[i];
      if (op === '<=') checks.push((x, y, z) => leftFn(x, y, z) <= rightFn(x, y, z) + 1e-7);
      else if (op === '<') checks.push((x, y, z) => leftFn(x, y, z) < rightFn(x, y, z));
      else if (op === '>=') checks.push((x, y, z) => leftFn(x, y, z) >= rightFn(x, y, z) - 1e-7);
      else if (op === '>') checks.push((x, y, z) => leftFn(x, y, z) > rightFn(x, y, z));
    }
  }

  return (x, y, z = 0) => checks.every((check) => {
    const ok = check(x, y, z);
    return Boolean(ok);
  });
}
