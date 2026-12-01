import katex from 'katex';

export function renderLatex(element, latex, displayMode = false) {
  if (!element) return;
  if (!latex) {
    element.innerHTML = '';
    return;
  }
  try {
    katex.render(latex, element, {
      displayMode,
      throwOnError: false,
      strict: false,
    });
  } catch {
    element.textContent = latex;
  }
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Render prose mixed with inline `$...$` LaTeX and `` `...` `` code spans safely.
 */
export function renderMixedMathHtml(text) {
  if (!text) return '';
  const tokens = String(text).split(/(\$[^$]+\$|`[^`]+`)/g);
  return tokens
    .map((part) => {
      if (part.startsWith('$') && part.endsWith('$') && part.length >= 2) {
        const tex = part.slice(1, -1);
        try {
          return katex.renderToString(tex, {
            displayMode: false,
            throwOnError: false,
            strict: false,
          });
        } catch {
          return escapeHtml(tex);
        }
      }
      if (part.startsWith('`') && part.endsWith('`') && part.length >= 2) {
        return `<code class="rounded bg-slate-800 px-1 py-0.5 font-mono text-[11px] text-cyan-200">${escapeHtml(
          part.slice(1, -1)
        )}</code>`;
      }
      return escapeHtml(part);
    })
    .join('');
}
