#!/usr/bin/env python3
"""v11.75.0 Black & gold theme, step 1: turn the light palette's fixed colors into CSS variables WITH the same color as the
fallback (var(--tc-card,#FFFFFF)), so the light look is unchanged and html[data-theme="dark"] (tools.css) can recolor
everything. Run once; safe to re-run (already-converted values are skipped). Print blocks (@media print) are left alone.

  python3 scripts/build_theme_vars.py          -> dry run: counts per file
  python3 scripts/build_theme_vars.py --write  -> converts in place
"""
import os, re, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WRITE = '--write' in sys.argv
SKIP_DIRS = {'.git', '.github', 'scripts', 'cloudflare', 'tools', 'next', 'node_modules', 'tests', 'demo', 'docs'}
SKIP_FILES = {'sw.js', 'calculator.js', 'jobs-app.js', 'signoff.html', 'index-1.html', 'tool-render.html', 'leaderboard-core.js', 'pricing.js', 'labor-catalog.json'}
N = lambda h: ('#' + ''.join(c * 2 for c in h[1:])).upper() if len(h) == 4 else h.upper()
BG = {'#F3F5F8': 'bg', '#FFFFFF': 'card', '#F8FAFC': 'soft', '#F1F4F8': 'soft', '#E8F1FC': 'sel', '#E3E7EE': 'line',
      '#FDECEC': 'badbg', '#FEF3F2': 'badbg', '#FDE4E1': 'badbg', '#FFF8EB': 'warnbg', '#FFF1D6': 'warnbg', '#FFF4E0': 'warnbg', '#FFF7E6': 'warnbg',
      '#E7F7EE': 'goodbg', '#F0FBF5': 'goodbg', '#E3F5EC': 'goodbg', '#1F6FD1': 'accent', '#2F7FD1': 'side', '#16529C': 'accent2', '#FAF5FF': 'offbg', '#F3E8FF': 'offbg2'}
TX = {'#1F2937': 'tx', '#374151': 'tx2', '#4B5563': 'muted', '#6B7280': 'muted2', '#1F6FD1': 'accent-tx', '#16529C': 'accent-tx',
      '#B42318': 'bad', '#0E7A4D': 'good', '#8A5A00': 'warn', '#92400E': 'warn', '#A1440B': 'orange', '#B54708': 'orange',
      '#7E22CE': 'purple', '#6B21A8': 'purple', '#0F766E': 'teal', '#111827': 'tx'}
BD = {'#E3E7EE': 'line', '#D5DBE4': 'line2', '#C5CDD8': 'line2', '#1F6FD1': 'accent', '#F1A9A0': 'badline', '#F5B5AE': 'badline',
      '#8FD3B0': 'goodline', '#A6E3C4': 'goodline', '#E0B860': 'warnline', '#F7D08A': 'warnline', '#A9C6EE': 'accentline', '#FFFFFF': 'card'}
HEX = re.compile(r'(?<![\[\w,(-])#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b')
PROP = re.compile(r'(?<![\w-])((?:background(?:-color)?|color|border(?:-(?:top|right|bottom|left))?(?:-color)?|outline(?:-color)?)\s*:\s*)([^;"\'`}{<>\n]*)', re.I)
ACCENT_BG = re.compile(r'background(?:-color)?\s*:\s*(?:var\(--tc-accent,)?#1F6FD1', re.I)
WHITE_TX = re.compile(r'((?<![\w-])color\s*:\s*)(#fff(?:fff)?)\b', re.I)
PRINT = re.compile(r'@media\s+print\s*\{')

def conv_decl(m, count):
    prop, val = m.group(1), m.group(2)
    p = prop.lower().strip()
    tab = BG if p.startswith('background') else BD if p.startswith(('border', 'outline')) else TX
    def rep(h):
        hx = h.group(0); key = N(hx)
        if key not in tab: return hx
        count[0] += 1; return 'var(--tc-%s,%s)' % (tab[key], hx)
    return prop + HEX.sub(rep, val)

def blocks(text, count):
    """white text on the accent fill -> --tc-on-accent (black on gold in the dark theme)"""
    def fix(b):
        s = b.group(0)
        if not ACCENT_BG.search(s): return s
        def w(m): count[0] += 1; return m.group(1) + 'var(--tc-on-accent,%s)' % m.group(2)
        return WHITE_TX.sub(w, s)
    text = re.sub(r'style="[^"]*"', fix, text)
    text = re.sub(r"style='[^']*'", fix, text)
    text = re.sub(r'\{[^{}]*\}', fix, text)
    text = re.sub(r"cssText\s*=\s*'[^']*'", fix, text)
    return text

def conv(text, count):
    text = blocks(text, count)
    return PROP.sub(lambda m: conv_decl(m, count), text)

def convert(text):
    count, out, i = [0], [], 0
    for m in PRINT.finditer(text):
        if m.start() < i: continue
        j, depth = m.end(), 1
        while j < len(text) and depth:
            depth += {'{': 1, '}': -1}.get(text[j], 0); j += 1
        out.append(conv(text[i:m.start()], count)); out.append(text[m.start():j]); i = j
    out.append(conv(text[i:], count))
    return ''.join(out), count[0]

total = 0
for d, dirs, files in os.walk(ROOT):
    dirs[:] = [x for x in dirs if x not in SKIP_DIRS]
    for f in files:
        if not f.endswith(('.html', '.css', '.js')) or f in SKIP_FILES: continue
        p = os.path.join(d, f); t = open(p, encoding='utf-8').read()
        new, n = convert(t)
        if n:
            total += n; print('%5d  %s' % (n, os.path.relpath(p, ROOT)))
            if WRITE: open(p, 'w', encoding='utf-8').write(new)
print('total', total, '(written)' if WRITE else '(dry run)')
