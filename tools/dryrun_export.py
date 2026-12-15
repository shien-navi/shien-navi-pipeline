#!/usr/bin/env python3
"""ドライラン用： exporter.gs (buildFacilitiesPayload_) のPythonミラー。
マスタ読み戻しJSONからステージングJSONを生成し、本番facilities.jsonと差分検分する。
手順書 §4 のチェック項目（件数・増減・住所/電話/種別変更・座標移動・タグ増減・構造）を出す。
"""
import json, re, sys, math, urllib.request

READBACK = '/home/hatch/workspace/shien-navi-pipeline-work/master-readback-2026-12-15.json'
PROD_URL = 'https://raw.githubusercontent.com/shien-navi/shien-navi/main/proto/data/facilities.json'

raw = json.load(open(READBACK, encoding='utf-8'))
values = raw.get('values') or raw.get('result', {}).get('values') or []
headers = [str(h or '').strip() for h in values[0]]
rows = values[1:]
IDX = {h: i for i, h in enumerate(headers)}

def get(r, name):
    c = IDX.get(name, -1)
    if c < 0 or c >= len(r):
        return ''
    v = r[c]
    return '' if v is None else v

def gs(r, name):
    return str(get(r, name) or '').strip()

def gnum(r, name):
    v = get(r, name)
    if v == '' or v is None:
        return None
    try:
        return float(v)
    except (TypeError, ValueError):
        return None

def prune(o):
    return {k: v for k, v in o.items()
            if not (v == '' or v is None or (isinstance(v, list) and not v)
                    or (isinstance(v, dict) and not v))}

def parse_cell(s):
    if not s:
        return None
    try:
        return json.loads(s)
    except Exception:
        return None

items = []
skipped_status = 0
for r in rows:
    rid = gs(r, 'resource_id'); name = gs(r, '事業所名')
    if not rid and not name:
        continue
    status = gs(r, 'status').lower()
    if status in ('inactive', 'closed', '廃止'):
        skipped_status += 1
        continue
    tags = list(dict.fromkeys(s.strip() for s in re.split(r'[,、]', gs(r, '統合タグ')) if s.strip()))
    url_raw = gs(r, '事業所URL')
    parts = [p for p in re.split(r'\s*\|\s*', url_raw) if p] if url_raw else []
    url = parts if len(parts) > 1 else (parts[0] if parts else '')
    hours = prune({'weekday': gs(r, '時間帯_平日'), 'saturday': gs(r, '時間帯_土曜'),
                   'sunday': gs(r, '時間帯_日曜'), 'holiday': gs(r, '時間帯_祝日')})
    geo = {}
    lat, lng = gnum(r, '緯度'), gnum(r, '経度')
    if lat is not None: geo['lat'] = lat
    if lng is not None: geo['lng'] = lng
    if gs(r, 'map_url'): geo['map_url'] = gs(r, 'map_url')
    if gs(r, 'geo_source'): geo['source'] = gs(r, 'geo_source')
    official = prune({'corporation_no': gs(r, 'official_corporation_no'),
                      'wam_no': gs(r, 'wam_no'), 'wam_url': gs(r, 'wam_url')})
    cap_raw = get(r, '定員')
    try:
        capacity = float(cap_raw) if str(cap_raw).strip() != '' else ''
        if capacity == int(capacity): capacity = int(capacity)
    except (TypeError, ValueError):
        capacity = gs(r, '定員')
    flags = {'source': gs(r, 'source'), 'status': gs(r, 'status')}
    for key, col in (('manual_survey', 'source_manual_survey'), ('mymap', 'source_mymap'), ('wam', 'source_wam')):
        if gs(r, col).upper() == 'TRUE':
            flags[key] = True
    item = prune({
        'resource_id': rid,
        'resource_type': gs(r, 'resource_type') or 'facility',
        'facility_no': gs(r, 'facility_no'),
        'corporation_no': gs(r, 'corporation_no'),
        'category': gs(r, 'category'),
        'subcategory': gs(r, 'subcategory'),
        'name': name,
        'ward': gs(r, '区'),
        'address': gs(r, '住所'),
        'phone': gs(r, '電話番号'),
        'fax': gs(r, 'FAX番号'),
        'email': gs(r, 'メール'),
        'email_source': gs(r, 'email_source'),
        'url': url,
        'service_type': gs(r, 'サービス種類'),
        'services': [p for p in re.split(r'\s*\|\s*', gs(r, 'services')) if p] if gs(r, 'services') else [],
        'capacity': capacity,
        'hours': hours,
        'closed_days': gs(r, '定休日'),
        'target_note': gs(r, 'target_note'),
        'nyusho_note': gs(r, 'nyusho_note'),
        'soudan_detail': parse_cell(gs(r, 'soudan_detail')),
        'acceptance': parse_cell(gs(r, 'acceptance')),
        'designated_date': gs(r, 'designated_date'),
        'designation_expiry': gs(r, 'designation_expiry'),
        'corporation_name': gs(r, 'corporation_name'),
        'message': gs(r, 'メッセージ'),
        'message_source': gs(r, 'message_source'),
        'message_source_note': gs(r, 'message_source_note'),
        'tags': tags,
        'quick_info': prune({'transport': gs(r, '送迎'), 'wheelchair': gs(r, '車いす対応'), 'staff': gs(r, '在籍指導員')}),
        'sns': parse_cell(gs(r, 'sns')),
        'related_services': parse_cell(gs(r, 'related_services')),
        'geo': geo,
        'official': official,
        'source_flags': prune(flags),
    })
    items.append(item)

staging = {f['resource_id']: f for f in items}
prod = json.loads(urllib.request.urlopen(PROD_URL, timeout=60).read().decode())
prodmap = {f['resource_id']: f for f in prod['facilities']}

def norm(v):
    if isinstance(v, dict):
        return {k: norm(x) for k, x in v.items() if x not in ('', None, [], {})}
    if isinstance(v, list):
        return [norm(x) for x in v]
    if isinstance(v, float) and v == int(v):
        return int(v)
    if isinstance(v, str):
        try:
            f = float(v)
            return int(f) if f == int(f) else f
        except ValueError:
            return v
    return v

def diffs(a, b, path=''):
    out = []
    if type(norm(a)) != type(norm(b)) and not (isinstance(a, (int, float, str)) and isinstance(b, (int, float, str))):
        return [f'{path}: 型相違']
    if isinstance(a, dict):
        for k in sorted(set(a) | set(b)):
            if k not in a: out.append(f'{path}.{k}: ステージングのみ')
            elif k not in b: out.append(f'{path}.{k}: 本番のみ')
            else: out += diffs(a[k], b[k], f'{path}.{k}')
    elif isinstance(a, list):
        if norm(a) != norm(b): out.append(f'{path}: リスト相違')
    else:
        if norm(a) != norm(b): out.append(f'{path}: {a!r} -> {b!r}')
    return out

added = sorted(set(staging) - set(prodmap))
removed = sorted(set(prodmap) - set(staging))
changed = {}
addr_phone_type = []
coord_moves = []
tag_changes = 0
for rid in sorted(set(staging) & set(prodmap)):
    d = diffs(prodmap[rid], staging[rid])
    if d:
        changed[rid] = d
        for line in d:
            if any(k in line for k in ('.address', '.phone', '.service_type', '.category')):
                addr_phone_type.append((rid, line))
            if '.geo.lat' in line or '.geo.lng' in line:
                coord_moves.append((rid, line))
            if line.startswith('.tags'):
                tag_changes += 1

print(f'マスタ行数: {len(rows)}（status除外 {skipped_status}）')
print(f'ステージング生成: {len(staging)}件 / 本番: {len(prodmap)}件')
print(f'追加: {len(added)} {added[:10]}')
print(f'削除: {len(removed)} {removed[:10]}')
print(f'変更あり: {len(changed)}件')
print(f'うち住所・電話・種別・カテゴリ変更: {len(addr_phone_type)}')
for rid, line in addr_phone_type[:15]: print('  ', rid, line)
print(f'座標の変更: {len(coord_moves)}')
for rid, line in coord_moves[:10]: print('  ', rid, line)
print(f'タグ変更レコード: {tag_changes}')
for rid, d in list(changed.items())[:10]:
    print('DIFF', rid, staging[rid].get('name') or prodmap[rid].get('name'))
    for line in d[:6]: print('   ', line)
# 構造チェック
bad = [f['resource_id'] for f in items if not f.get('resource_id') or not f.get('name')]
print('構造エラー（resource_id/name欠落）:', len(bad))
json.dump({'generated': len(staging), 'added': added, 'removed': removed,
           'changed': {k: v for k, v in changed.items()}},
          open('/home/hatch/workspace/shien-navi-pipeline-work/dryrun-result-2026-12-15.json', 'w', encoding='utf-8'),
          ensure_ascii=False, indent=1)
