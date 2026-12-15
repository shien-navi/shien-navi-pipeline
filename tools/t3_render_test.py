#!/usr/bin/env python3
"""T3 描画等価テスト： 本番JSONとステージングJSON（exporter形式）で、
app.js の主要な導出（件数・特徴タグ・絞り込み材料）が一致するか比較する。
導出ロジックは app.js の getConditionTags / setCount 群のミラー。
"""
import json, re, subprocess, sys, urllib.request

# ステージング生成（dryrun_export.py の生成部を再利用するため、結果JSONを組み立てる）
sys.path.insert(0, '/home/hatch/workspace/shien-navi-pipeline-work')
import importlib.util
spec = importlib.util.spec_from_file_location('dry', '/home/hatch/workspace/shien-navi-pipeline-work/dryrun_export.py')
# dryrun_export は実行時に比較まで行うので、生成部分だけを複製せず、生成済みitemsを使うためexecで読み込む
src = open('/home/hatch/workspace/shien-navi-pipeline-work/dryrun_export.py', encoding='utf-8').read()
gen_part = src.split('staging = {')[0]
ns = {}
exec(gen_part, ns)
staging_list = ns['items']
staging = {f['resource_id']: f for f in staging_list}

prod = json.loads(urllib.request.urlopen('https://raw.githubusercontent.com/shien-navi/shien-navi/main/proto/data/facilities.json', timeout=60).read().decode())
prodmap = {f['resource_id']: f for f in prod['facilities']}

def real_time(v):
    s = str(v or '').strip()
    return bool(s) and s != '00:00-00:00'

def condition_tags(f):
    qi = f.get('quick_info') or {}
    tags = set(f.get('tags') or [])
    out = []
    if '送迎あり' in tags or 'あり' in str(qi.get('transport') or ''):
        out.append('送迎あり')
    if '車いす対応' in tags or 'あり' in str(qi.get('wheelchair') or ''):
        out.append('車いす対応')
    if '土日祝開所' in tags:
        out.append('土日祝開所')
    hours = f.get('hours') or {}
    sat_hours = str(hours.get('saturday') or '').strip()
    sat_open = any('土' in str(d) for d in (qi.get('open_days') or []))
    if sat_hours or sat_open or '土日祝開所' in tags:
        out.append('土曜開所')
    sun_hours = real_time(hours.get('sunday'))
    sun_open = any('日' in str(d) for d in (qi.get('open_days') or []))
    all_three = real_time(hours.get('saturday')) and real_time(hours.get('sunday')) and real_time(hours.get('holiday'))
    if all_three and '土日祝開所' not in out:
        out.append('土日祝開所')
    if sun_hours or sun_open or '土日祝開所' in tags or all_three:
        out.append('日曜開所')
    return out

def summarize(m):
    s = {}
    s['総件数'] = len(m)
    cats = {}
    for f in m.values():
        cats[f.get('category', '')] = cats.get(f.get('category', ''), 0) + 1
    s['カテゴリ別'] = cats
    s['メールあり'] = sum(1 for f in m.values() if f.get('email'))
    s['SNSあり'] = sum(1 for f in m.values() if isinstance(f.get('sns'), list) and f['sns'])
    s['紹介文あり'] = sum(1 for f in m.values() if str(f.get('message') or '').strip())
    s['WAMリンクあり(公的機関除く)'] = sum(1 for f in m.values() if f.get('category') != '公的機関・窓口' and (f.get('official') or {}).get('wam_url'))
    s['座標あり'] = sum(1 for f in m.values() if isinstance((f.get('geo') or {}).get('lat'), (int, float)) and isinstance((f.get('geo') or {}).get('lng'), (int, float)))
    for feat in ['送迎あり', '車いす対応', '土曜開所', '日曜開所', '土日祝開所']:
        s[f'導出:{feat}'] = sum(1 for f in m.values() if feat in condition_tags(f))
    for tag in ['医療的ケア', '重症心身障害', '強度行動障害対応', '夜間支援あり']:
        s[f'タグ:{tag}'] = sum(1 for f in m.values() if tag in (f.get('tags') or []))
    s['関連リンク総数'] = sum(len(f.get('related_services') or []) for f in m.values())
    s['関連リンク解決不能'] = sum(1 for f in m.values() for r in (f.get('related_services') or []) if r.get('resource_id') not in m)
    return s

sp = summarize(prodmap)
ss = summarize(staging)
print(f"{'項目':<28} {'本番':>8} {'ステージング':>10}  判定")
allok = True
for k in sp:
    ok = sp[k] == ss[k]
    allok = allok and ok
    print(f"{k:<28} {str(sp[k]):>8} {str(ss[k]):>10}  {'OK' if ok else '★不一致'}")

# quick_info のキー集合の比較（exporterが落とすキーが無いか）
pk = set()
for f in prodmap.values():
    pk |= set((f.get('quick_info') or {}).keys())
sk = set()
for f in staging.values():
    sk |= set((f.get('quick_info') or {}).keys())
print('quick_infoキー 本番:', sorted(pk), '/ ステージング:', sorted(sk), '/ 本番のみ:', sorted(pk - sk))

# レコード単位の導出タグの相違
diffs = [rid for rid in prodmap if set(condition_tags(prodmap[rid])) != set(condition_tags(staging[rid]))]
print('導出タグが変わるレコード:', len(diffs), diffs[:10])
print('総合判定:', '合格（全項目一致）' if allok and not diffs else '要確認あり')
