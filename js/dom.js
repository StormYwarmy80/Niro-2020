// Text always goes in as text nodes, so imported files can never inject markup.
export function h(tag, props = {}, ...kids) {
  const svg = ['svg', 'path', 'line', 'circle', 'rect', 'text', 'g'].includes(tag);
  const el = svg ? document.createElementNS('http://www.w3.org/2000/svg', tag) : document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(9).filter(k => k != null && k !== false));
  return el;
}
