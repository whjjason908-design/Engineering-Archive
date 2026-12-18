'use strict';
// ---------------------------------------------------------------- Markdown (notes and .md attachments)
// Rebuilt in 1.9.8: index.html, the styles (.md-*) and the server routes for this file were committed in
// "added new icon, fix blur transitions in native window", the file itself was not, so every card with notes
// failed with "renderMarkdown is not defined". It provides what the other files use:
//   MARKDOWN_FILE                  which attachment names are Markdown
//   renderMarkdown(text, { card, att })  a .md-doc element; att = the .md attachment being shown, if any
//   mdPlain(text)                  the text without Markdown marks (card excerpts, titles from a note)
// Everything is built as DOM nodes; no text from a note is ever parsed as HTML.

const MARKDOWN_FILE = /\.(md|markdown|mdown|mkd)$/i;

// ---- plain text -------------------------------------------------------------------------------------------
function mdPlain(text) {
  let s = String(text || '').replace(/\r\n?/g, '\n');
  // A wall excerpt can end halfway through the machine-readable link.
  if(s.startsWith('```ea-compare\n'))s=s.replace(/^```ea-compare\n[^\n]*(?:\n```\n?)?/,'');
  s = s.replace(/^---\n[\s\S]*?\n---\n?/, '');                        // front matter
  s = s.replace(/^```[^\n]*\n?/gm, '').replace(/^~~~[^\n]*\n?/gm, '');  // fences (keep the code)
  s = s.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1');                        // pictures -> alt text
  s = s.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');                         // links -> their text
  s = s.replace(/^\s{0,3}#{1,6}\s+/gm, '');                              // headings
  s = s.replace(/^\s{0,3}>\s?(\[![A-Za-z]+\][+-]?\s*)?/gm, '');          // quotes, callouts
  s = s.replace(/^(\s*)(?:[-*+]|\d+[.)])\s+\[[ xX]\]\s+/gm, '$1');       // task items
  s = s.replace(/^(\s*)(?:[-*+]|\d+[.)])\s+/gm, '$1');                    // list markers
  s = s.replace(/^\s*(?:[-*_]\s*){3,}$/gm, '');                          // rules
  s = s.replace(/^\s*\|?(\s*:?-{3,}:?\s*\|)+\s*:?-*:?\s*\|?\s*$/gm, '');  // table separators
  s = s.replace(/\s*\|\s*/g, ' ');                                       // table pipes
  s = s.replace(/(\*\*|__|~~|==)(.+?)\1/g, '$2').replace(/(\*|_)(\S(?:.*?\S)?)\1/g, '$2').replace(/`([^`]+)`/g, '$1');
  return s.replace(/\n{3,}/g, '\n\n').trim();
}

// ---- inline: code, formulas, links, pictures, bold/italic/strike/highlight ---------------------------------------
function mdImageSrc(ref, ctx) {
  const card = ctx && ctx.card;
  if (!ref || /^(https?:|data:|file:|[a-z]:[\\/]|\/)/i.test(ref)) return null;   // outside pictures are not loaded
  const clean = decodeURIComponent(ref.split('#')[0].split('?')[0]).replace(/\\/g, '/');
  if (ctx && ctx.att && card && card.id) {                 // a .md file: pictures beside it, through the server
    return '/api/markdown/image?' + new URLSearchParams({ card: card.id, att: ctx.att.id, ref: clean });
  }
  // a note: a picture attached to the same card, by file name
  const name = clean.split('/').pop().toLowerCase();
  const a = card && card.id && (card.attachments || []).find((x) => (x.name || '').toLowerCase() === name);
  return a ? '/api/view?' + new URLSearchParams({ card: card.id, att: a.id }) : null;
}
function mdImage(alt, ref, ctx) {
  const src = mdImageSrc(ref, ctx);
  if (!src) return h('span', { class: 'md-img-missing', title: ref, text: alt || ref || L('圖片', 'Picture') });
  const img = h('img', { class: 'md-img', src, alt: alt || '', loading: 'lazy', decoding: 'async', title: alt || ref });
  img.addEventListener('click', () => img.classList.toggle('md-img-full'));
  img.addEventListener('error', () => img.replaceWith(h('span', { class: 'md-img-missing', title: ref, text: alt || ref })), { once: true });
  return img;
}
function mdLink(label, href, ctx) {
  href = (href || '').trim();
  // a bare or <…> address is its own text: never parse it again (it would match itself forever)
  const kids = label === href ? [document.createTextNode(label)] : null;
  if (/^(https?:|mailto:)/i.test(href)) {
    return h('a', { class: 'md-a', href, target: '_blank', rel: 'noopener noreferrer', title: href }, ...(kids || mdInline(label, ctx)));
  }
  if (href.startsWith('#')) {
    const a = h('a', { class: 'md-a', href }, ...mdInline(label, ctx));
    a.addEventListener('click', (e) => {
      e.preventDefault();
      const doc = a.closest('.md-doc'), id = mdSlug(decodeURIComponent(href.slice(1)));
      const t = doc && [...doc.querySelectorAll('.md-h')].find((x) => x.dataset.slug === id);
      if (t) t.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    return a;
  }
  // a path on the disk or a relative file: shown, not followed (the window cannot open local files by itself)
  return h('span', { class: 'md-a md-a-local', title: href }, ...(kids || mdInline(label, ctx)));
}
const MD_INLINE = new RegExp([
  /(`+)([\s\S]*?[^`])\1(?!`)/.source,                     // 1,2 code
  /!\[([^\]]*)\]\(\s*<?([^)\s>]*)>?(?:\s+"[^"]*")?\s*\)/.source, // 3,4 picture
  /\[([^\]]+)\]\(\s*<?([^)\s>]*)>?(?:\s+"[^"]*")?\s*\)/.source,  // 5,6 link
  /<((?:https?:\/\/|mailto:)[^>\s]+)>/.source,            // 7 autolink
  /(\*\*|__)(?=\S)([\s\S]*?\S)\8/.source,                 // 8,9 bold
  /~~(?=\S)([\s\S]*?\S)~~/.source,                        // 10 strike
  /==(?=\S)([\s\S]*?\S)==/.source,                        // 11 highlight
  /(?<![\w*])\*(?=\S)([^*]*?\S)\*(?!\*)/.source,          // 12 italic *
  /(?<![\w_])_(?=\S)([^_]*?\S)_(?![\w_])/.source,         // 13 italic _
  /(https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"])/.source,     // 14 bare URL
].join('|'), 'g');
function mdText(s) {
  // formulas ($…$, $$…$$, \(…\), \[…\]) use the same renderer as the rest of the window
  return typeof hasMath === 'function' && hasMath(s) ? mathText(s) : document.createTextNode(s);
}
function mdInline(text, ctx) {
  const out = [];
  let last = 0;
  const s = String(text || '');
  for (const m of s.matchAll(MD_INLINE)) {
    if (m.index > last) out.push(mdText(s.slice(last, m.index)));
    if (m[1] !== undefined) out.push(h('code', { class: 'md-ic', text: m[2].replace(/^ (.*) $/, '$1') }));
    else if (m[3] !== undefined) out.push(mdImage(m[3], m[4], ctx));
    else if (m[5] !== undefined) out.push(mdLink(m[5], m[6], ctx));
    else if (m[7] !== undefined) out.push(mdLink(m[7], m[7], ctx));
    else if (m[8] !== undefined) out.push(h('strong', {}, ...mdInline(m[9], ctx)));
    else if (m[10] !== undefined) out.push(h('del', {}, ...mdInline(m[10], ctx)));
    else if (m[11] !== undefined) out.push(h('mark', { class: 'md-mark' }, ...mdInline(m[11], ctx)));
    else if (m[12] !== undefined) out.push(h('em', {}, ...mdInline(m[12], ctx)));
    else if (m[13] !== undefined) out.push(h('em', {}, ...mdInline(m[13], ctx)));
    else if (m[14] !== undefined) out.push(mdLink(m[14], m[14], ctx));
    last = m.index + m[0].length;
  }
  if (last < s.length) out.push(mdText(s.slice(last)));
  return out;
}

// ---- code blocks: a light, language-agnostic colouring -------------------------------------------------------
const MD_KEYWORDS = new Set(('if else elif for while do switch case break continue return function def class struct enum const let var '
  + 'import from export as with try except catch finally throw raise new delete in of is not and or None null true false True False '
  + 'void int float double char bool long short unsigned signed static public private protected interface extends implements '
  + 'module endmodule always begin end wire reg input output assign parameter localparam generate genvar posedge negedge '
  + 'entity architecture signal process library use port map lambda yield async await pass global self this typeof').split(' '));
function mdHighlight(code, lang) {
  lang = (lang || '').toLowerCase();
  const frag = [];
  if (lang === 'diff' || lang === 'patch') {
    code.split('\n').forEach((line, i) => {
      if (i) frag.push('\n');
      const cls = /^\+(?!\+\+)/.test(line) ? 'md-t-add' : /^-(?!--)/.test(line) ? 'md-t-del' : /^(@@|diff |index |\+\+\+|---)/.test(line) ? 'md-t-meta' : null;
      frag.push(cls ? h('span', { class: cls, text: line }) : line);
    });
    return frag;
  }
  const hashComment = /^(py|python|sh|bash|shell|zsh|ps1|powershell|yaml|yml|toml|ini|r|rb|ruby|perl|make|makefile|cmake|conf|tcl)$/.test(lang);
  const tok = new RegExp([
    hashComment ? /#[^\n]*/.source : /\/\/[^\n]*|\/\*[\s\S]*?\*\//.source,   // 1 comment
    /("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)/.source,       // string
    /\b(0x[0-9a-fA-F_]+|0b[01_]+|\d[\d_]*(?:\.\d+)?(?:[eE][+-]?\d+)?[a-zA-Z]*)\b/.source, // number
    /([A-Za-z_$][\w$]*)(?=\s*[:=](?!=))/.source,                              // key
    /(\$[A-Za-z_][\w]*|\$\{[^}]*\}|%[A-Za-z_][\w]*%)/.source,                  // variable
    /([A-Za-z_][\w]*)/.source,                                               // word
  ].map((x, i) => (i === 0 ? '(' + x + ')' : x)).join('|'), 'g');
  let last = 0;
  for (const m of code.matchAll(tok)) {
    if (m.index > last) frag.push(code.slice(last, m.index));
    const cls = m[1] ? 'md-t-com' : m[2] ? 'md-t-str' : m[3] ? 'md-t-num' : m[4] && !MD_KEYWORDS.has(m[4]) && /^(json|yaml|yml|toml|ini|js|javascript|ts|typescript|py|python)$/.test(lang) ? 'md-t-key'
      : m[5] ? 'md-t-var' : (m[4] || m[6]) && MD_KEYWORDS.has(m[4] || m[6]) ? 'md-t-kw' : null;
    frag.push(cls ? h('span', { class: cls, text: m[0] }) : m[0]);
    last = m.index + m[0].length;
  }
  if (last < code.length) frag.push(code.slice(last));
  return frag;
}
function mdCodeBlock(code, lang, observation) {
  if(lang==='ea-compare'&&typeof Desk!=='undefined'){
    const ref=Desk.reference(code,observation);if(ref)return ref;
  }
  const copy = h('button', { class: 'btn btn-quiet md-copy', type: 'button', text: L('複製', 'Copy') });
  copy.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(code); copy.textContent = L('已複製', 'Copied'); }
    catch (_) { copy.textContent = L('無法複製', 'Cannot copy'); }
    setTimeout(() => { copy.textContent = L('複製', 'Copy'); }, 1500);
  });
  return h('div', { class: 'md-codeblock' },
    h('div', { class: 'md-codebar' }, h('span', { class: 'md-lang', text: lang || L('程式碼', 'code') }), copy),
    h('pre', { class: 'md-pre' }, h('code', { class: 'md-code' }, ...mdHighlight(code, lang))));
}

// ---- front matter: a small summary box ------------------------------------------------------------------------
function mdFrontMatter(lines) {
  const data = [];
  for (const line of lines) {
    const m = /^([A-Za-z_][\w -]*):\s*(.*)$/.exec(line);
    if (m) data.push([m[1].trim(), m[2].trim().replace(/^["']|["']$/g, '')]);
    else if (data.length && /^\s+-\s+/.test(line)) data[data.length - 1][1] += (data[data.length - 1][1] ? ', ' : '') + line.replace(/^\s+-\s+/, '').trim();
  }
  if (!data.length) return null;
  const take = (k) => { const i = data.findIndex(([n]) => n.toLowerCase() === k); return i < 0 ? null : data.splice(i, 1)[0][1]; };
  const title = take('title'), summary = take('summary') || take('description'), outcome = take('outcome') || take('result') || take('status');
  const tone = !outcome ? null : /^(pass|ok|done|good|success|yes|通過|完成)/i.test(outcome) ? 'ok'
    : /^(warn|partial|risk|marginal|注意)/i.test(outcome) ? 'warn' : /^(fail|ng|bad|no|失敗|不通過)/i.test(outcome) ? 'danger' : 'muted';
  return h('div', { class: 'md-meta' },
    title ? h('div', { class: 'md-meta-title', text: title }) : null,
    summary ? h('p', { class: 'md-meta-summary', text: summary }) : null,
    outcome ? h('div', { class: 'md-meta-row' }, h('span', { class: `md-outcome md-outcome-${tone}`, text: outcome })) : null,
    data.length ? h('dl', { class: 'md-meta-list' }, ...data.flatMap(([k, v]) => [h('dt', { text: k }), h('dd', { text: v })])) : null);
}

// ---- blocks ---------------------------------------------------------------------------------------------------
function mdSlug(s) { return String(s).toLowerCase().trim().replace(/[^\p{L}\p{N}\s-]/gu, '').replace(/\s+/g, '-'); }
const MD_LIST = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/;
const MD_FENCE = /^(\s*)(`{3,}|~{3,})\s*([\w+#.-]*)[^\n]*$/;
function mdTableRow(line) {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
  return s.split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
}
function mdBlocks(lines, ctx) {
  const out = [];
  let i = 0;
  const isBlank = (l) => !l || !l.trim();
  const startsBlock = (l) => /^\s{0,3}(#{1,6}\s|>|```|~~~|\$\$)/.test(l) || MD_LIST.test(l) || /^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(l);
  while (i < lines.length) {
    const line = lines[i];
    if (isBlank(line)) { i++; continue; }
    let m;
    if ((m = MD_FENCE.exec(line))) {                                   // code
      const fence = m[2], body = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith(fence)) body.push(lines[i++].slice(Math.min(m[1].length, lines[i - 1].search(/\S|$/))));
      i++;
      const lang = m[3];
      if (/^(math|latex|tex|katex)$/i.test(lang)) out.push(h('div', { class: 'md-math' }, mathText('$$' + body.join('\n') + '$$')));
      else out.push(mdCodeBlock(body.join('\n'), lang,lang==='ea-compare'&&i===3?ctx.observation:null));
      continue;
    }
    if (/^\s{0,3}\$\$/.test(line)) {                                     // display formula
      const body = [line.replace(/^\s*\$\$/, '')];
      let closed = /\$\$\s*$/.test(body[0]) && body[0].trim() !== '';
      if (closed) body[0] = body[0].replace(/\$\$\s*$/, '');
      i++;
      while (!closed && i < lines.length) { const l = lines[i++]; if (/\$\$\s*$/.test(l)) { body.push(l.replace(/\$\$\s*$/, '')); closed = true; } else body.push(l); }
      out.push(h('div', { class: 'md-math' }, mathText('$$' + body.join('\n').trim() + '$$')));
      continue;
    }
    if ((m = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line))) {           // heading
      const el = h('h' + m[1].length, { class: 'md-h' }, ...mdInline(m[2], ctx));
      el.dataset.slug = mdSlug(m[2]);
      out.push(el); i++; continue;
    }
    if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(line)) { out.push(h('hr', { class: 'md-hr' })); i++; continue; }
    if (/^\s{0,3}>/.test(line)) {                                       // quote / callout
      const body = [];
      while (i < lines.length && /^\s{0,3}>/.test(lines[i])) body.push(lines[i++].replace(/^\s{0,3}>\s?/, ''));
      const c = /^\[!(\w+)\][+-]?\s*(.*)$/.exec(body[0] || '');
      if (c) {
        const kind = c[1].toLowerCase();
        const tone = /^(tip|success|check|done|hint)$/.test(kind) ? ' md-callout-ok' : /^(warning|caution|attention|important)$/.test(kind) ? ' md-callout-warn'
          : /^(danger|error|bug|failure|fail)$/.test(kind) ? ' md-callout-danger' : '';
        out.push(h('div', { class: 'md-quote md-callout' + tone },
          h('div', { class: 'md-callout-title' }, ...mdInline(c[2] || c[1].charAt(0).toUpperCase() + c[1].slice(1).toLowerCase(), ctx)),
          ...mdBlocks(body.slice(1), ctx)));
      } else out.push(h('blockquote', { class: 'md-quote' }, ...mdBlocks(body, ctx)));
      continue;
    }
    if (/\|/.test(line) && i + 1 < lines.length && /\|/.test(lines[i + 1]) && /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(lines[i + 1])) {   // table
      const head = mdTableRow(line);
      const align = mdTableRow(lines[i + 1]).map((c) => (/^:-+:$/.test(c) ? 'md-center' : /-:$/.test(c) ? 'md-right' : /^:-/.test(c) ? 'md-left' : null));
      i += 2;
      const rows = [];
      while (i < lines.length && /\|/.test(lines[i]) && !isBlank(lines[i])) rows.push(mdTableRow(lines[i++]));
      out.push(h('div', { class: 'md-table-wrap' }, h('table', { class: 'md-table' },
        h('thead', {}, h('tr', {}, ...head.map((c, k) => h('th', { class: align[k] }, ...mdInline(c, ctx))))),
        h('tbody', {}, ...rows.map((r) => h('tr', {}, ...head.map((_, k) => h('td', { class: align[k] }, ...mdInline(r[k] || '', ctx)))))))));
      continue;
    }
    if (MD_LIST.test(line)) { const [node, next] = mdList(lines, i, ctx); out.push(node); i = next; continue; }
    const para = [];                                                     // paragraph
    while (i < lines.length && !isBlank(lines[i]) && !(para.length && startsBlock(lines[i]))) para.push(lines[i++].replace(/^\s+/, ''));
    out.push(h('p', { class: 'md-p' }, ...mdInline(para.join('\n').replace(/ {2,}\n/g, '\n'), ctx)));
  }
  return out;
}
function mdList(lines, i, ctx) {
  const first = MD_LIST.exec(lines[i]);
  const indent = first[1].length, ordered = /\d/.test(first[2]);
  const list = h(ordered ? 'ol' : 'ul', { class: 'md-list' });
  if (ordered && parseInt(first[2], 10) !== 1) list.start = parseInt(first[2], 10);
  while (i < lines.length) {
    const m = MD_LIST.exec(lines[i]);
    if (!m || m[1].length !== indent || /\d/.test(m[2]) !== ordered) {
      if (m && m[1].length < indent) break;
      if (!m) break;
      if (m[1].length > indent) { i++; continue; }      // stray deeper item without a parent: skip safely
      break;
    }
    // the item's own lines: continuation lines and anything indented deeper (nested lists, code)
    const body = [m[3]];
    i++;
    while (i < lines.length) {
      const l = lines[i];
      if (!l.trim()) {
        const next = lines.slice(i + 1).find((x) => x.trim());
        if (next !== undefined && next.search(/\S/) > indent) { body.push(''); i++; continue; }
        break;
      }
      const lm = MD_LIST.exec(l);
      if (lm && lm[1].length <= indent) break;
      if (!lm && l.search(/\S/) <= indent && /^\s{0,3}(#{1,6}\s|>|```|~~~)/.test(l)) break;
      body.push(l.slice(Math.min(indent + 2, l.search(/\S/))));
      i++;
    }
    const task = /^\[([ xX])\]\s+(.*)$/.exec(body[0]);
    const li = h('li', { class: 'md-li' + (task ? ' md-task' + (task[1] !== ' ' ? ' md-task-done' : '') : '') });
    if (task) {
      li.append(h('input', { class: 'md-check', type: 'checkbox', disabled: true, checked: task[1] !== ' ' }));
      body[0] = task[2];
    }
    const [lead, ...rest] = body;
    const firstBlock = [];
    let k = 0;
    while (k < rest.length && rest[k].trim() && !MD_LIST.test(rest[k]) && !MD_FENCE.test(rest[k])) firstBlock.push(rest[k++]);
    li.append(...mdInline([lead, ...firstBlock.map((x) => x.trim())].join('\n'), ctx));
    if (k < rest.length) li.append(...mdBlocks(rest.slice(k), ctx));
    list.append(li);
  }
  return [list, i];
}

function renderMarkdown(text, ctx = {}) {
  const doc = h('div', { class: 'md-doc' });
  let lines = String(text || '').replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n');
  if (lines[0] === '---') {
    const end = lines.indexOf('---', 1);
    if (end > 0) {
      const meta = mdFrontMatter(lines.slice(1, end));
      if (meta) doc.append(meta);
      lines = lines.slice(end + 1);
    }
  }
  try {
    // Read the human paragraph, so editing it in EA also updates a
    // reopened comparison. Never index a duplicate inside the JSON fence.
    if(lines[0]==='```ea-compare'&&lines[2]==='```'&&lines[4]?.startsWith('**A**')&&lines[6]?.startsWith('**B**')){
      const source=String(text||'').replace(/\r\n?/g,'\n'),i=source.indexOf('\n---\n\n');
      if(i>=0)ctx={...ctx,observation:source.slice(i+6).trim()};
    }
    doc.append(...mdBlocks(lines, ctx));
  } catch (e) {
    // never lose the note because of a parsing problem: show it as plain text
    console.error('Markdown', e);
    doc.append(h('p', { class: 'md-p', text: lines.join('\n') }));
  }
  return doc;
}
