#!/usr/bin/env python3
"""Rewrite the import map in every page so every module URL carries ?v=<version>.
GitHub Pages caches files for 10 minutes; a new version string makes browsers
fetch the new files together instead of mixing old and new modules.
Usage: python3 tools/bump-version.py [version]   (default: current git short hash)"""
import json, os, re, subprocess, sys
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
v = sys.argv[1] if len(sys.argv) > 1 else subprocess.check_output(['git', '-C', root, 'rev-parse', '--short', 'HEAD'], text=True).strip()
mods = sorted(f for f in os.listdir(os.path.join(root, 'src')) if f.endswith('.js'))
imports = {'three': f'./vendor/three.module.min.js?v={v}'}
for m in mods:
    imports[f'./src/{m}'] = f'./src/{m}?v={v}'
for m in sorted(os.listdir(os.path.join(root, 'vendor'))):
    if m.endswith('.js') and m != 'three.module.min.js':
        imports[f'./vendor/{m}'] = f'./vendor/{m}?v={v}'
block = '<script type="importmap">\n    ' + json.dumps({'imports': imports}, indent=2).replace('\n', '\n    ') + '\n  </script>'
for page in ('index.html', 'showroom.html', 'ultra.html'):
    p = os.path.join(root, page)
    if not os.path.exists(p):
        continue
    s = open(p, encoding='utf-8').read()
    s = re.sub(r'<script type="importmap">.*?</script>', lambda _: block, s, flags=re.S)
    s = re.sub(r'src="src/(\w+)\.js(\?v=[^"]*)?"', lambda m: f'src="src/{m.group(1)}.js?v={v}"', s)
    s = re.sub(r'href="css/style\.css(\?v=[^"]*)?"', f'href="css/style.css?v={v}"', s)
    open(p, 'w', encoding='utf-8').write(s)
print('version', v)
