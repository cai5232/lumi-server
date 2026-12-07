#!/usr/bin/env python3
# SPDX-License-Identifier: CC-BY-NC-SA-4.0
# Adapter for K1ssmytear/LoveNest/anti-baguwen; upstream engine/rules stay intact.
import importlib.util
import json
import pathlib
import sys

sys.dont_write_bytecode = True
root = pathlib.Path(__file__).resolve().parent.parent / 'vendor' / 'anti-baguwen' / 'hooks'
spec = importlib.util.spec_from_file_location('lumi_banned_check', root / 'banned_check.py')
engine = importlib.util.module_from_spec(spec)
spec.loader.exec_module(engine)
payload = json.load(sys.stdin)
text = str(payload.get('text', ''))
hits, meta = engine.check(text, engine.RuleSet(), mode=payload.get('mode', 'chat'))
print(json.dumps({'count': len(hits), 'rules': sorted({hit['id'] for hit in hits}),
                  'meta': meta, 'reason': engine.build_reason(hits) if hits else ''}, ensure_ascii=False))
