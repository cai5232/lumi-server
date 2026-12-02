"""JSON adapter around the unmodified Eventide runtime (see vendor/eventide/LICENSE)."""
import sys, json
from pathlib import Path
from datetime import datetime, timezone, timedelta
from dataclasses import asdict
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'vendor/eventide/src'))
from eventide import EventideRuntime, EngineSettings, DreamSeed, DEFAULT_CONFIG, settlement_json_schema

ZONE = timezone(timedelta(hours=8))
def date(value):
    return datetime.fromisoformat(value.replace('Z', '+00:00')).astimezone(ZONE) if value else datetime.now(ZONE)

def main(data):
    runtime = EventideRuntime(settings=EngineSettings())
    now = date(data.get('now'))
    state = runtime.load_state(data['state']) if data.get('state') else runtime.create_state(now)
    args = data.get('args') or {}
    action = data.get('action', 'status')
    runtime.tick(state, now, last_counterpart_message_at=date(data['lastUserAt']) if data.get('lastUserAt') else None)
    extra = {}
    if action == 'settle':
        extra['applied'] = runtime.settle(state, args['settlement'])
    elif action == 'event':
        key = args.get('event_key')
        if key not in DEFAULT_CONFIG.events: raise ValueError('unknown_eventide_event')
        extra['eventStarted'] = runtime.start_event(state, key, now)
    elif action == 'cycle':
        key = args.get('cycle_key')
        if key not in DEFAULT_CONFIG.cycles: raise ValueError('unknown_eventide_cycle')
        runtime.enter_cycle(state, key, now)
    elif action == 'dream_seed':
        state.meta['lumi_dream_seed'] = {'theme': str(args.get('theme',''))[:1000], 'intensity': 'medium', 'expires_at': (now+timedelta(hours=24)).isoformat(), 'enabled': True}
    elif action == 'dream_check':
        seed = state.meta.get('lumi_dream_seed')
        if seed:
            trigger = runtime.maybe_dream(DreamSeed(theme=seed['theme'], intensity=seed['intensity'], enabled=seed['enabled'], expires_at=date(seed['expires_at'])), state, now, last_counterpart_message_at=date(data['lastUserAt']) if data.get('lastUserAt') else None)
            extra['dreamTrigger'] = asdict(trigger) if trigger else None
    elif action == 'dream_afterglow':
        tags = args.get('after_effect_tags') or []
        if any(t not in ['released','unfinished','aroused','possessive','tender'] for t in tags): raise ValueError('invalid_dream_tag')
        extra['applied'] = runtime.apply_dream_tags(state, tags)
        state.last_dream_card_created_at = now
        state.meta.pop('lumi_dream_seed',None)
    elif action != 'status': raise ValueError('unknown_eventide_action')
    return {'state': runtime.dump_state(state), 'card': runtime.render_card(state, now), 'payload': runtime.payload(state),
            'cycle': {'key': state.cycle_key,'label':DEFAULT_CONFIG.cycles[state.cycle_key].label},
            'events': [{'key':e.key,'label':e.label} for e in DEFAULT_CONFIG.events.values()],
            'cycles': [{'key':c.key,'label':c.label} for c in DEFAULT_CONFIG.cycles.values()],
            'settlementSchema':settlement_json_schema(), **extra}

if __name__ == '__main__':
    print(json.dumps(main(json.load(sys.stdin)),ensure_ascii=False,default=lambda x:x.isoformat() if isinstance(x,datetime) else str(x)))
