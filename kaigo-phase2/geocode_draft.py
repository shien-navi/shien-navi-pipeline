import csv, json, sys, time, urllib.request, urllib.parse

def geocode(addr):
    url='https://msearch.gsi.go.jp/address-search/AddressSearch?q='+urllib.parse.quote(addr)
    req=urllib.request.Request(url, headers={'User-Agent':'shien-navi-geocode/1.0'})
    with urllib.request.urlopen(req, timeout=20) as r:
        data=json.load(r)
    if not data: return None
    g=data[0]['geometry']['coordinates']  # [lng, lat]
    return {'lng':g[0],'lat':g[1],'title':data[0]['properties'].get('title','')}

def main(inp, outp, limit=None, done_file=None):
    rows=list(csv.DictReader(open(inp, encoding='utf-8-sig')))
    fields=list(rows[0].keys())
    done={}
    if done_file:
        try: done=json.load(open(done_file))
        except Exception: done={}
    n_ok=n_ng=0
    targets=[r for r in rows if not r['緯度']]
    if limit: targets=targets[:limit]
    for r in targets:
        addr=r['住所']
        try:
            res=geocode(addr)
        except Exception as e:
            res=None
        if res:
            r['緯度']=f"{res['lat']:.6f}"; r['経度']=f"{res['lng']:.6f}"
            r['geo_source']='gsi_address_search_2026-12-30'
            done[r['resource_id']]={'lat':res['lat'],'lng':res['lng'],'title':res['title']}
            n_ok+=1
        else:
            done[r['resource_id']]={'lat':None}
            n_ng+=1
        time.sleep(0.15)
        if (n_ok+n_ng) % 100 == 0:
            with open(outp,'w',encoding='utf-8-sig',newline='') as f:
                w=csv.DictWriter(f, fieldnames=fields); w.writeheader(); w.writerows(rows)
            if done_file: json.dump(done, open(done_file,'w'), ensure_ascii=False)
            print(f'途中保存 {n_ok+n_ng}件', flush=True)
    with open(outp,'w',encoding='utf-8-sig',newline='') as f:
        w=csv.DictWriter(f, fieldnames=fields); w.writeheader(); w.writerows(rows)
    if done_file: json.dump(done, open(done_file,'w'), ensure_ascii=False)
    print(f'成功 {n_ok} / 失敗 {n_ng}')

if __name__=='__main__':
    main(sys.argv[1], sys.argv[2], int(sys.argv[3]) if len(sys.argv)>3 else None, sys.argv[4] if len(sys.argv)>4 else None)
