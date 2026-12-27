// One stylesheet for everything the plugin draws. The look follows ChatCLI's
// logo: a dark ground and its teal-to-blue prompt as the brand mark.

export const css = `
:root {
  --cc-ground: #070B10;
  --cc-panel: #0C1219;
  --cc-raised: #131C25;
  --cc-border: #1D2B35;
  --cc-text: #E6EDF3;
  --cc-dim: #8A9BA8;
  --cc-brand: #2DD4BF;
  --cc-brand-2: #0EA5E9;
  --cc-ok: #4ADE80;
  --cc-fail: #FF6B6B;
  --cc-info: #7CC8FA;
}

/* ---- command blocks in the terminal ---- */
.chatcli-bar { pointer-events: none; }
.chatcli-bar::before {
  content: '';
  position: absolute;
  top: 1px; bottom: 1px; left: -9px;
  width: 2px; border-radius: 2px;
  opacity: .55;
}
.chatcli-bar.chatcli-ok::before { background: var(--cc-ok); }
.chatcli-bar.chatcli-fail::before { background: var(--cc-fail); opacity: .9; }

.chatcli-chip-host { overflow: visible !important; }
.chatcli-chip {
  position: absolute; right: 0; top: 0; height: 100%;
  display: flex; align-items: center; gap: 6px;
  white-space: nowrap;
  font: 11px/1 -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
  color: var(--cc-dim);
  padding: 0 6px; border-radius: 4px;
  /* Opaque: it may sit on top of a long command line. */
  background: var(--cc-ground);
  transition: background .12s ease, box-shadow .12s ease;
}
.chatcli-chip .chatcli-chip-status { opacity: .7; }
.chatcli-chip.chatcli-fail .chatcli-chip-status { color: var(--cc-fail); opacity: 1; }
.chatcli-chip.chatcli-ok .chatcli-chip-status { color: var(--cc-ok); }
.chatcli-chip:hover {
  background: var(--cc-panel);
  box-shadow: 0 0 0 1px var(--cc-border);
}
.chatcli-chip:hover .chatcli-chip-status { opacity: 1; }
.chatcli-chip-actions { display: none; gap: 4px; }
.chatcli-chip:hover .chatcli-chip-actions { display: inline-flex; }
.chatcli-chip button {
  font: inherit; color: var(--cc-text);
  background: var(--cc-raised); border: 1px solid var(--cc-border);
  border-radius: 3px; padding: 2px 6px; cursor: pointer;
}
.chatcli-chip button:hover { border-color: var(--cc-brand); color: var(--cc-brand); }

/* ---- shared ---- */
.chatcli-root, .chatcli-root * { box-sizing: border-box; }
.chatcli-root {
  font: 13px/1.5 -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
  color: var(--cc-text);
  -webkit-app-region: no-drag;
}
.chatcli-root button { font: inherit; color: inherit; cursor: pointer; }
/* The brand mark: ChatCLI's prompt, drawn with a mask so it takes the gradient. */
.chatcli-mark {
  display: inline-block; flex: none;
  width: 1.05em; height: 1.05em; margin-right: .4em; vertical-align: -.16em;
  background: linear-gradient(135deg, #5EEAD4, var(--cc-brand-2));
  -webkit-mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='3.4' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M4 5.5 11.5 12 4 18.5'/%3E%3Cpath d='M13.5 18.5h6.5'/%3E%3C/svg%3E") center / contain no-repeat;
  mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='3.4' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M4 5.5 11.5 12 4 18.5'/%3E%3Cpath d='M13.5 18.5h6.5'/%3E%3C/svg%3E") center / contain no-repeat;
  filter: drop-shadow(0 0 6px color-mix(in srgb, var(--cc-brand) 55%, transparent));
}
.chatcli-label {
  font-size: 10px; letter-spacing: .12em; text-transform: uppercase; color: var(--cc-dim);
}

/* ---- floating button ---- */
.chatcli-fab {
  position: fixed; right: 14px; bottom: 14px; z-index: 40;
  height: 28px; padding: 0 10px; border-radius: 14px;
  display: flex; align-items: center; gap: 6px;
  background: color-mix(in srgb, var(--cc-panel) 78%, transparent);
  backdrop-filter: blur(10px);
  border: 1px solid var(--cc-border);
  opacity: .55; transition: opacity .15s ease, border-color .15s ease;
}
.chatcli-fab:hover { opacity: 1; border-color: var(--cc-brand); }

/* ---- panel ---- */
.chatcli-panel {
  position: fixed; right: 0; bottom: 0; z-index: 30;
  display: flex; flex-direction: column;
  background:
    radial-gradient(120% 60% at 100% 0%, rgba(124, 92, 255, .16), transparent 60%),
    color-mix(in srgb, var(--cc-ground) 94%, transparent);
  backdrop-filter: blur(14px);
  border-left: 1px solid var(--cc-border);
}
.chatcli-resize {
  position: absolute; left: -3px; top: 0; bottom: 0; width: 6px; cursor: col-resize; z-index: 2;
}
.chatcli-resize:hover, .chatcli-resize.chatcli-dragging { background: color-mix(in srgb, var(--cc-brand) 45%, transparent); }

.chatcli-head {
  display: flex; align-items: center; gap: 8px;
  padding: 8px 10px; border-bottom: 1px solid var(--cc-border);
  flex: none;
}
.chatcli-head-title { font-weight: 600; letter-spacing: .02em; }
.chatcli-dot { width: 7px; height: 7px; border-radius: 50%; background: var(--cc-dim); flex: none; }
.chatcli-dot.chatcli-ready { background: var(--cc-ok); box-shadow: 0 0 8px var(--cc-ok); }
.chatcli-dot.chatcli-starting { background: var(--cc-brand); animation: chatcli-pulse 1s ease-in-out infinite; }
.chatcli-dot.chatcli-error { background: var(--cc-fail); }
.chatcli-status { color: var(--cc-dim); font-size: 11px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1; min-width: 0; }
.chatcli-head select {
  font: inherit; font-size: 12px; color: var(--cc-text);
  background: var(--cc-raised); border: 1px solid var(--cc-border); border-radius: 4px; padding: 2px 4px;
}
.chatcli-icon {
  width: 24px; height: 24px; border-radius: 4px; border: 1px solid transparent; background: transparent;
  display: inline-flex; align-items: center; justify-content: center; color: var(--cc-dim); flex: none;
}
.chatcli-icon:hover { color: var(--cc-text); border-color: var(--cc-border); background: var(--cc-raised); }

.chatcli-body { flex: 1; overflow-y: auto; padding: 12px 12px 4px; min-height: 0; user-select: text; }
.chatcli-body::-webkit-scrollbar { width: 8px; }
.chatcli-body::-webkit-scrollbar-thumb { background: var(--cc-border); border-radius: 4px; }

.chatcli-empty { color: var(--cc-dim); padding: 18px 6px; }
.chatcli-empty h3 { color: var(--cc-text); font-size: 14px; margin: 0 0 10px; font-weight: 600; }
.chatcli-empty li { margin: 6px 0; }
.chatcli-empty ul { padding-left: 18px; margin: 0; }
.chatcli-empty code, .chatcli-md code {
  font: 12px/1.4 Menlo, 'DejaVu Sans Mono', Consolas, monospace;
  background: var(--cc-raised); border: 1px solid var(--cc-border); border-radius: 3px; padding: 0 4px;
}

.chatcli-item { margin: 0 0 12px; }
.chatcli-setup { padding: 6px 2px; }
.chatcli-setup h3 { color: var(--cc-text); font-size: 14px; margin: 0 0 8px; font-weight: 600; }
.chatcli-setup .chatcli-btn { margin-top: 10px; }
.chatcli-setup h4 { color: var(--cc-dim); font-size: 11px; margin: 16px 0 6px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; }
.chatcli-setup p { margin: 0 0 8px; }
.chatcli-card { border: 1px solid var(--cc-border); background: var(--cc-panel); border-radius: 6px; padding: 10px; }
.chatcli-card p { margin: 0 0 8px; }
.chatcli-card .chatcli-btn { margin-top: 0; }
.chatcli-hint { color: var(--cc-dim); font-size: 11px; margin: 8px 0 0; overflow-wrap: anywhere; }
.chatcli-btn.chatcli-primary {
  border-color: transparent; color: #04121a; font-weight: 600; padding: 5px 12px;
  background: linear-gradient(135deg, var(--cc-brand), var(--cc-brand-2));
}
.chatcli-btn.chatcli-primary:hover { filter: brightness(1.08); border-color: transparent; }
.chatcli-btn:disabled { opacity: 0.6; cursor: default; }
.chatcli-progress { height: 3px; background: var(--cc-raised); border-radius: 2px; margin-top: 8px; overflow: hidden; }
.chatcli-progress span { display: block; height: 100%; background: linear-gradient(90deg, var(--cc-brand), var(--cc-brand-2)); transition: width 0.2s; }
.chatcli-field {
  display: block; width: 100%; box-sizing: border-box; margin: 4px 0 8px; padding: 5px 7px; font: inherit; font-size: 12px;
  color: var(--cc-text); background: var(--cc-ground); border: 1px solid var(--cc-border); border-radius: 4px; outline: none;
}
.chatcli-field:focus { border-color: var(--cc-brand); }
.chatcli-form-row { display: block; font-size: 12px; }
.chatcli-form-row code { font-size: 11px; color: var(--cc-text); }
.chatcli-choice { display: flex; flex-wrap: wrap; gap: 4px 14px; margin: 4px 0 8px; font-size: 12px; }
.chatcli-choice label { display: inline-flex; align-items: center; gap: 5px; cursor: pointer; }
.chatcli-choice input { accent-color: var(--cc-brand); margin: 0; }
.chatcli-actions { display: flex; flex-wrap: wrap; gap: 6px; }
.chatcli-user {
  margin-left: 28px; padding: 7px 10px; border-radius: 8px 8px 2px 8px;
  background: color-mix(in srgb, var(--cc-brand) 14%, var(--cc-panel));
  border: 1px solid color-mix(in srgb, var(--cc-brand) 35%, var(--cc-border));
  white-space: pre-wrap; overflow-wrap: anywhere;
}
.chatcli-user-attachments { margin-top: 5px; display: flex; flex-wrap: wrap; gap: 4px; }
.chatcli-tag {
  font: 11px/1.6 Menlo, 'DejaVu Sans Mono', Consolas, monospace;
  background: var(--cc-raised); border: 1px solid var(--cc-border); border-radius: 3px; padding: 0 5px;
  display: inline-flex; align-items: center; gap: 4px; max-width: 100%;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.chatcli-tag button { border: 0; background: transparent; padding: 0 2px; color: var(--cc-dim); }
.chatcli-tag button:hover { color: var(--cc-fail); }

.chatcli-notice { font-size: 12px; color: var(--cc-dim); padding: 4px 8px; border-left: 2px solid var(--cc-info); }
.chatcli-notice.chatcli-error { color: var(--cc-fail); border-left-color: var(--cc-fail); white-space: pre-wrap; overflow-wrap: anywhere; }

.chatcli-fold { border: 1px solid var(--cc-border); border-radius: 6px; background: color-mix(in srgb, var(--cc-panel) 78%, transparent); }
.chatcli-fold > summary {
  list-style: none; cursor: pointer; padding: 5px 8px; display: flex; align-items: center; gap: 6px;
  font-size: 12px; color: var(--cc-dim);
}
.chatcli-fold > summary::-webkit-details-marker { display: none; }
.chatcli-fold > summary::before { content: '▸'; font-size: 9px; transition: transform .1s; }
.chatcli-fold[open] > summary::before { transform: rotate(90deg); }
.chatcli-fold-title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--cc-text); }
.chatcli-fold-body {
  border-top: 1px solid var(--cc-border); padding: 6px 8px; max-height: 260px; overflow: auto;
  font: 11.5px/1.45 Menlo, 'DejaVu Sans Mono', Consolas, monospace; white-space: pre-wrap; overflow-wrap: anywhere;
  color: var(--cc-dim);
}
.chatcli-tool-status { font-size: 10px; letter-spacing: .08em; text-transform: uppercase; flex: none; }
.chatcli-tool-completed { color: var(--cc-ok); }
.chatcli-tool-failed { color: var(--cc-fail); }
.chatcli-tool-in_progress, .chatcli-tool-pending { color: var(--cc-brand); }

.chatcli-plan { border: 1px solid var(--cc-border); border-radius: 6px; padding: 6px 10px; }
.chatcli-plan ul { list-style: none; margin: 4px 0 0; padding: 0; }
.chatcli-plan li { display: flex; gap: 6px; font-size: 12px; padding: 1px 0; }
.chatcli-plan li.chatcli-done { color: var(--cc-dim); text-decoration: line-through; }
.chatcli-plan li.chatcli-doing { color: var(--cc-brand); }

.chatcli-working { display: flex; align-items: center; gap: 8px; color: var(--cc-dim); font-size: 12px; margin-bottom: 10px; }
.chatcli-spark { width: 6px; height: 6px; border-radius: 50%; background: var(--cc-brand); box-shadow: 0 0 10px var(--cc-brand); animation: chatcli-pulse 1s ease-in-out infinite; }
@keyframes chatcli-pulse { 0%, 100% { opacity: .35; transform: scale(.8); } 50% { opacity: 1; transform: scale(1.1); } }

/* ---- markdown ---- */
.chatcli-md { overflow-wrap: anywhere; }
.chatcli-md > :first-child { margin-top: 0; }
.chatcli-md > :last-child { margin-bottom: 0; }
.chatcli-md p { margin: 0 0 8px; white-space: pre-wrap; }
.chatcli-md h1, .chatcli-md h2, .chatcli-md h3, .chatcli-md h4 { margin: 12px 0 6px; font-size: 13.5px; font-weight: 650; }
.chatcli-md h1 { font-size: 15px; }
.chatcli-md ul, .chatcli-md ol { margin: 0 0 8px; padding-left: 20px; }
.chatcli-md li { margin: 2px 0; }
.chatcli-md a { color: var(--cc-info); text-decoration: none; cursor: pointer; }
.chatcli-md a:hover { text-decoration: underline; }
.chatcli-md blockquote { margin: 0 0 8px; padding: 2px 10px; border-left: 2px solid var(--cc-border); color: var(--cc-dim); }
.chatcli-md hr { border: 0; border-top: 1px solid var(--cc-border); margin: 10px 0; }
.chatcli-md table { border-collapse: collapse; margin: 0 0 8px; font-size: 12px; display: block; overflow-x: auto; }
.chatcli-md th, .chatcli-md td { border: 1px solid var(--cc-border); padding: 3px 7px; text-align: left; }
.chatcli-md th { background: var(--cc-raised); }
.chatcli-code { margin: 0 0 8px; border: 1px solid var(--cc-border); border-radius: 6px; overflow: hidden; background: #08080F; }
.chatcli-code-head {
  display: flex; align-items: center; gap: 4px; padding: 3px 6px 3px 9px;
  background: var(--cc-raised); border-bottom: 1px solid var(--cc-border);
}
.chatcli-code-head .chatcli-label { flex: 1; }
.chatcli-code-head button {
  font-size: 11px; background: transparent; border: 1px solid transparent; border-radius: 3px; padding: 1px 6px; color: var(--cc-dim);
}
.chatcli-code-head button:hover { color: var(--cc-text); border-color: var(--cc-border); }
.chatcli-code-head button.chatcli-primary { color: var(--cc-brand); }
.chatcli-code-head button.chatcli-primary:hover { border-color: var(--cc-brand); }
.chatcli-code pre {
  margin: 0; padding: 8px 10px; overflow-x: auto;
  font: 12px/1.45 Menlo, 'DejaVu Sans Mono', Consolas, monospace; color: var(--cc-text); white-space: pre;
}

/* ---- permission ---- */
.chatcli-perm {
  margin: 0 10px 8px; padding: 8px 10px; border-radius: 6px; flex: none;
  border: 1px solid color-mix(in srgb, var(--cc-brand) 55%, var(--cc-border));
  background: color-mix(in srgb, var(--cc-brand) 9%, var(--cc-panel));
}
.chatcli-perm-title { margin: 2px 0 4px; overflow-wrap: anywhere; }
.chatcli-perm-detail {
  font: 11.5px/1.4 Menlo, 'DejaVu Sans Mono', Consolas, monospace; color: var(--cc-dim);
  max-height: 96px; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; margin-bottom: 6px;
}
.chatcli-perm-actions { display: flex; flex-wrap: wrap; gap: 6px; }
.chatcli-btn {
  border: 1px solid var(--cc-border); background: var(--cc-raised); border-radius: 4px; padding: 3px 9px; font-size: 12px;
}
.chatcli-btn:hover { border-color: var(--cc-text); }
.chatcli-btn.chatcli-allow { border-color: color-mix(in srgb, var(--cc-ok) 60%, var(--cc-border)); }
.chatcli-btn.chatcli-reject { border-color: color-mix(in srgb, var(--cc-fail) 60%, var(--cc-border)); }

/* ---- composer ---- */
.chatcli-composer { flex: none; padding: 0 10px 8px; position: relative; }
.chatcli-attachments { display: flex; flex-wrap: wrap; gap: 4px; margin-bottom: 6px; }
.chatcli-input {
  display: flex; align-items: flex-end; gap: 6px;
  border: 1px solid var(--cc-border); border-radius: 8px; background: var(--cc-panel); padding: 6px 6px 6px 10px;
}
.chatcli-input:focus-within { border-color: color-mix(in srgb, var(--cc-brand) 70%, var(--cc-border)); }
.chatcli-input textarea {
  flex: 1; resize: none; border: 0; outline: 0; background: transparent; color: var(--cc-text);
  font: inherit; max-height: 160px; min-height: 20px; padding: 2px 0;
}
.chatcli-input textarea::placeholder { color: color-mix(in srgb, var(--cc-dim) 70%, transparent); }
.chatcli-send {
  flex: none; height: 26px; min-width: 26px; padding: 0 8px; border-radius: 5px; border: 1px solid var(--cc-brand);
  background: color-mix(in srgb, var(--cc-brand) 18%, transparent); color: var(--cc-brand) !important;
}
.chatcli-send:disabled { opacity: .35; cursor: default; }
.chatcli-send.chatcli-stop { border-color: var(--cc-fail); color: var(--cc-fail) !important; background: color-mix(in srgb, var(--cc-fail) 14%, transparent); }
.chatcli-suggest {
  position: absolute; left: 10px; right: 10px; bottom: 100%; margin-bottom: 4px; max-height: 220px; overflow-y: auto;
  background: var(--cc-panel); border: 1px solid var(--cc-border); border-radius: 6px; z-index: 3;
  box-shadow: 0 -8px 24px rgba(0, 0, 0, .45);
}
.chatcli-suggest-item { display: flex; gap: 8px; padding: 4px 9px; font-size: 12px; cursor: pointer; }
.chatcli-suggest-item.chatcli-active { background: var(--cc-raised); }
.chatcli-suggest-item b { color: var(--cc-brand); font-weight: 600; flex: none; }
.chatcli-suggest-item span { color: var(--cc-dim); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.chatcli-foot {
  flex: none; padding: 0 12px 8px; font-size: 11px; color: var(--cc-dim);
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap; direction: rtl; text-align: left;
}

/* ---- toast and description box ---- */
.chatcli-toast {
  position: fixed; left: 50%; bottom: 22px; transform: translateX(-50%); z-index: 45;
  display: flex; align-items: center; gap: 8px; max-width: 70vw;
  padding: 6px 12px; border-radius: 16px; font-size: 12px;
  background: color-mix(in srgb, var(--cc-panel) 88%, transparent); backdrop-filter: blur(10px);
  border: 1px solid var(--cc-border);
}
.chatcli-toast.chatcli-error { border-color: var(--cc-fail); color: var(--cc-fail); }
.chatcli-toast span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.chatcli-ask-veil { position: fixed; inset: 0; z-index: 50; background: rgba(5, 5, 12, .35); }
.chatcli-ask {
  position: fixed; left: 50%; top: 22%; transform: translateX(-50%); width: min(560px, 80vw); z-index: 51;
  background: color-mix(in srgb, var(--cc-panel) 92%, transparent); backdrop-filter: blur(14px);
  border: 1px solid var(--cc-border); border-radius: 10px; padding: 10px 12px;
  box-shadow: 0 18px 60px rgba(0, 0, 0, .6);
}
.chatcli-ask input {
  width: 100%; margin-top: 6px; border: 0; outline: 0; background: transparent; color: var(--cc-text); font: inherit; font-size: 14px;
}
`;

const styleId = 'chatcli-style';

export function installStyles(doc: Document): void {
  let element = doc.getElementById(styleId);
  if (!element) {
    element = doc.createElement('style');
    element.id = styleId;
    doc.head.appendChild(element);
  }
  element.textContent = css;
}
