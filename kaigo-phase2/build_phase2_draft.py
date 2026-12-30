# 介護保険サービス第2弾 下準備ドラフト生成（マスタ書き込み・公開はしない）
# 範囲: 地域密着型サービス + 住まい系（居住・入所系）。原典: 神戸市「全サービス事業所一覧」(2026-10-01)
# ID付与は第1弾を踏襲: facility_no='2'+事業所番号, resource_id=facility_no+'_'+Kコード
# Kコード = K + 公式サービス種類コード(WAM一覧), 介護予防は第1弾先例(K13P)により base+'P'
import csv, json, re
from collections import Counter, defaultdict
import openpyxl

XLSX = '/home/hatch/workspace/shien-navi-kaigo/kobe-kaigo-all-2026-10-01.xlsx'
MASTER = '/home/hatch/workspace/shien-navi-pipeline-recovery/backup/master-2026-12-16-applied.csv'
OUTDIR = '/home/hatch/workspace/shien-navi-kaigo-phase2-prep-2026-12-18'

CODES = {
    '認知症対応型共同生活介護': 'K32', '介護予防認知症対応型共同生活介護': 'K32P',
    '小規模多機能型居宅介護': 'K73', '介護予防小規模多機能型居宅介護': 'K73P',
    '複合型サービス（看護小規模多機能型居宅介護）': 'K77',
    '地域密着型通所介護': 'K78',
    '認知症対応型通所介護': 'K72', '介護予防認知症対応型通所介護': 'K72P',
    '地域密着型介護老人福祉施設入所者生活介護': 'K54',
    '定期巡回・随時対応型訪問介護看護': 'K76',
    '夜間対応型訪問介護': 'K71',
    '介護老人福祉施設': 'K51', '介護老人保健施設': 'K52', '介護医療院': 'K55',
    '特定施設入居者生活介護': 'K33', '介護予防特定施設入居者生活介護': 'K33P',
    '短期入所生活介護': 'K21', '介護予防短期入所生活介護': 'K21P',
    # 短期入所療養介護は公式コードが実施施設で分かれる(老健22/病院等23/介護医療院2A)。
    # Excel種別名では区別できないため、同一番号の施設指定から付与する。本体指定が原典自体に載るため転記として確定（2026-12-30ユーザー決定、監査報告第2回・追記8で検証）。
    '短期入所療養介護': None, '介護予防短期入所療養介護': None,
}
CHIiki = ['認知症対応型共同生活介護','介護予防認知症対応型共同生活介護','小規模多機能型居宅介護',
          '介護予防小規模多機能型居宅介護','複合型サービス（看護小規模多機能型居宅介護）','地域密着型通所介護',
          '認知症対応型通所介護','介護予防認知症対応型通所介護','地域密着型介護老人福祉施設入所者生活介護',
          '定期巡回・随時対応型訪問介護看護','夜間対応型訪問介護']
SUMAI = ['介護老人福祉施設','介護老人保健施設','介護医療院','特定施設入居者生活介護','介護予防特定施設入居者生活介護']
# 短期入所は在宅系（ユーザー決定 2026-12-30：在宅の暮らしを続けるための利用が中心のため）
ZAITAKU_TANKI = ['短期入所生活介護','介護予防短期入所生活介護','短期入所療養介護','介護予防短期入所療養介護']

def hyphenate(raw):
    d = re.sub(r'[^0-9]', '', str(raw or ''))
    if len(d) == 10:
        if d.startswith(('0120', '0800')):
            return f'{d[:4]}-{d[4:7]}-{d[7:]}'
        return f'{d[:3]}-{d[3:6]}-{d[6:]}'
    if len(d) == 11:
        return f'{d[:3]}-{d[3:7]}-{d[7:]}'
    return d  # 異常桁数はそのまま(検分報告で報告)

wb = openpyxl.load_workbook(XLSX, read_only=True, data_only=True)
ws = wb.active
rows = [r for r in list(ws.iter_rows(values_only=True))[2:] if r[1]]
scope_rows = [r for r in rows if str(r[3]).strip() in CODES]

# 短期入所療養介護の実施施設の判定: 同一事業所番号が持つ施設系指定で判定（転記として確定済み）
types_by_no = defaultdict(set)
for r in rows:
    types_by_no[str(r[1]).strip()].add(str(r[3]).strip())
def ryouyo_code(no, preventive):
    ts = types_by_no[no]
    if '介護老人保健施設' in ts: base = 'K22'
    elif '介護医療院' in ts: base = 'K2A'
    else: base = 'K23'
    return base + ('P' if preventive else '')

# マスタ読み込み(重なり照合)
mrows = list(csv.DictReader(open(MASTER, encoding='utf-8-sig')))
headers = list(mrows[0].keys())
master_pairs = {(r['facility_no'], r['サービス種類']) for r in mrows}
master_by_fac = defaultdict(list)
for r in mrows:
    if r['facility_no']:
        master_by_fac[r['facility_no']].append(r)

offices = {}
for r in scope_rows:
    no = str(r[1]).strip().zfill(10)
    ward = str(r[0]).strip()
    typ = str(r[3]).strip()
    loc = str(r[4]).strip()
    # 住所: 所在地が区名で始まる場合は二重化しない(knowhow §10)
    if loc.startswith(ward + '区'):
        addr = '兵庫県神戸市' + loc
    else:
        addr = f'兵庫県神戸市{ward}区{loc}'
    off = offices.setdefault(no, {
        'ward': ward + '区', 'name': str(r[2]).strip(), 'address': addr,
        'phone_raw': r[6], 'corporation_name': str(r[7] or '').strip(), 'services': []})
    off['services'].append(typ)

stats = {'scope_rows': len(scope_rows), 'offices': len(offices)}
overlap, new_offices_with_existing = [], 0
phone_anomalies, anshin_hits = [], []
cards = []
for no, off in offices.items():
    fac = '2' + no
    existing = master_by_fac.get(fac, [])
    if existing:
        new_offices_with_existing += 1
    if 'あんしんすこやかセンター' in off['name']:
        anshin_hits.append((fac, off['name']))
    phone = hyphenate(off['phone_raw'])
    if len(re.sub(r'[^0-9]', '', phone)) not in (10, 11):
        phone_anomalies.append((fac, off['name'], str(off['phone_raw'])))
    # 新規カード同士 + 既存マスタカードへのリンク
    sib_new, sib_exist = [], []
    for typ in off['services']:
        code = CODES[typ] or ryouyo_code(no, typ.startswith('介護予防'))
        sib_new.append({'name': off['name'], 'resource_id': f'{fac}_{code}', 'service_type': typ})
    for er in existing:
        sib_exist.append({'name': er['事業所名'], 'resource_id': er['resource_id'], 'service_type': er['サービス種類']})
    for typ in off['services']:
        if (fac, typ) in master_pairs:
            overlap.append((fac, typ)); continue
        code = CODES[typ] or ryouyo_code(no, typ.startswith('介護予防'))
        links = [s for s in sib_new if s['service_type'] != typ] + sib_exist
        row = {h: '' for h in headers}
        row.update({
            'resource_id': f'{fac}_{code}', 'resource_type': 'facility', 'facility_no': fac,
            'source': 'kobe_city_kaigo_list_2026-10-01', 'status': 'draft', 'last_update': '2026-12-18',
            '事業所名': off['name'], '住所': off['address'], '電話番号': phone, '区': off['ward'],
            'サービス種類': typ, '統合タグ': typ, 'service_code': code,
            'category': '介護保険サービス', 'corporation_name': off['corporation_name'],
            'related_services': json.dumps(links, ensure_ascii=False) if links else '',
        })
        cards.append(row)

cards.sort(key=lambda r: (r['facility_no'], r['service_code']))
out = f'{OUTDIR}/kaigo-phase2-draft-2026-12-18.csv'
with open(out, 'w', encoding='utf-8', newline='') as f:
    w = csv.DictWriter(f, fieldnames=headers)
    w.writeheader(); w.writerows(cards)

print('scope rows (Excel):', stats['scope_rows'])
print('scope offices:', stats['offices'])
print('draft cards:', len(cards))
print('overlap with master (fac,type):', len(overlap), overlap[:5])
print('offices already having master cards:', new_offices_with_existing)
print('phone anomalies:', phone_anomalies)
print('anshin-name offices in scope:', anshin_hits)
print()
print('種別別カード数:')
for k, v in sorted(Counter(r['サービス種類'] for r in cards).items(), key=lambda x: -x[1]):
    grp = '地域密着' if k in CHIiki else '住まい系'
    print(f'  {v:4d}  [{grp}] {k} ({[r["service_code"] for r in cards if r["サービス種類"]==k][0]})')
print()
print('短期入所療養介護の内訳:')
print(' ', Counter(r['service_code'] for r in cards if '短期入所療養介護' in r['サービス種類']))
json.dump({'phone_anomalies': phone_anomalies}, open(f'{OUTDIR}/build-stats.json', 'w'), ensure_ascii=False)
