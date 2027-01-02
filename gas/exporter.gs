/**
 * 地域資源ナビゲーション - 配信用データ出力（facilities.json / tags.json / facilities.csv）
 * 配置先: gas/exporter.gs
 *
 * 2026-12-15 現行スキーマ（2.0.0）対応版。
 * 事業所マスタの拡張列（46列→56列）から公開JSONと等価のデータを再生成する。
 * 変換規則は往復検証（マスタ→再生成JSON vs 公開JSON、全2,023件・全項目一致）で確認済み。
 * 規則の要点:
 * - 空文字・空配列・空オブジェクトの項目は出力しない（アプリは値の有無で読む）。
 * - sns / related_services / acceptance / soudan_detail はJSON文字列の列をパースする。
 * - 営業時間は 時間帯_平日/土曜/日曜/祝日 の4列から hours オブジェクトを組む。
 * - official は official_corporation_no / wam_no / wam_url の3列から組む（top-level の corporation_no とは別）。
 * - source_flags の manual_survey / mymap / wam は 'TRUE' の列から真偽値にする。
 * - 定員など数値として読める値は数値で出す（getValues の型に従う）。
 * - 工賃3列（平均工賃・賃金（円）／工賃出典／工賃注記、2026-12-20追加）は wage として
 *   カテゴリ別詳細JSONにだけ出す。完全版 facilities.json・索引・CSVには出さない（工賃は詳細のみ、決定済み）。
 * - 対象範囲（BH列、2026-12-21追加）は coverage として完全版・索引・カテゴリ別詳細の全出力に出す。
 *   値があるカードは所在地の区ではなく対象範囲をバッジ表示し、区の絞り込みでは常に表示する。
 */

const EXPORT_PROP_KEY = "EXPORT_FOLDER_ID";

/**
 * メイン実行：facilities.json / tags.json / facilities.csv を一括生成してドライブへ保存
 */
function exportAllFeedsToDrive() {
  const ssMap = resolveSpreadsheets_();
  const masterSheet = ssMap.masterSs.getSheetByName(APP_CONFIG.SHEET_NAMES.MASTER);
  const tagDictSheet = ssMap.tagDictSs.getSheetByName(APP_CONFIG.SHEET_NAMES.TAG_DICT);

  if (!masterSheet) {
    throw new Error("「事業所マスタ」シートが見つかりません。");
  }

  const tagsPayload = buildTagsPayload_(tagDictSheet);
  const facilitiesPayload = buildFacilitiesPayload_(masterSheet);
  // 工賃（wage）はカテゴリ別詳細JSONのみ。完全版・CSVからは外した複製を使う。
  const fullPayload = JSON.parse(JSON.stringify(facilitiesPayload));
  fullPayload.facilities.forEach(function(f) { delete f.wage; });
  const facilitiesCsvText = buildFacilitiesCsv_(fullPayload);

  const folder = resolveExportFolder_();
  const stamp = Utilities.formatDate(new Date(), "Asia/Tokyo", "yyyyMMdd_HHmm");

  saveTextFile_(folder, "tags.json", JSON.stringify(tagsPayload, null, 2), "application/json");
  saveTextFile_(folder, "facilities.json", JSON.stringify(fullPayload, null, 2), "application/json");
  saveTextFile_(folder, "facilities.csv", facilitiesCsvText, "text/csv");

  // === v2: 3系統化（索引／カテゴリ別詳細／目次）。完全版は上の facilities.json が担う ===
  const indexPayload = buildIndexPayload_(facilitiesPayload);
  saveTextFile_(folder, "index.json", JSON.stringify(indexPayload), "application/json");
  const detailFiles = buildDetailPayloads_(facilitiesPayload);
  Object.keys(detailFiles).forEach(function(fn) {
    saveTextFile_(folder, fn, JSON.stringify(detailFiles[fn]), "application/json");
  });
  const catalogPayload = buildCatalog_(facilitiesPayload, indexPayload, detailFiles);
  saveTextFile_(folder, "catalog.json", JSON.stringify(catalogPayload, null, 2), "application/json");

  Logger.log(
    "出力完了 | フォルダ: " + folder.getName() +
    " | facilities: " + facilitiesPayload.facilities.length + "件" +
    " | tags: " + tagsPayload.tags.length + "件" +
    " | stamp: " + stamp
  );
}

function buildTagsPayload_(tagDictSheet) {
  const generatedAt = Utilities.formatDate(new Date(), "Asia/Tokyo", "yyyy-MM-dd'T'HH:mm:ss+09:00");
  if (!tagDictSheet || tagDictSheet.getLastRow() < 2) {
    return { generated_at: generatedAt, count: 0, tags: [] };
  }

  const lastRow = tagDictSheet.getLastRow();
  const lastCol = tagDictSheet.getLastColumn();
  const headers = tagDictSheet.getRange(1, 1, 1, lastCol).getValues()[0].map(h => String(h || "").trim());
  const rows = tagDictSheet.getRange(2, 1, lastRow - 1, lastCol).getValues();

  const colIdx = function(name) { return headers.indexOf(name); };
  const iCat = colIdx("カテゴリ");
  const iTag = colIdx("タグ");
  const iDesc = colIdx("説明");
  const iOrder = colIdx("表示順");
  const iPub = colIdx("公開");
  const iTarget = colIdx("適用対象");

  const list = [];
  rows.forEach((r, idx) => {
    const tag = iTag >= 0 ? String(r[iTag] || "").trim() : "";
    if (!tag) return;

    const pubRaw = iPub >= 0 ? String(r[iPub] || "").trim().toUpperCase() : "TRUE";
    const isPublic = !(pubRaw === "FALSE" || pubRaw === "0" || pubRaw === "NO" || pubRaw === "非公開");
    if (!isPublic) return;

    const orderNum = iOrder >= 0 && String(r[iOrder] || "").trim() !== ""
      ? Number(r[iOrder])
      : 9999 + idx;

    const targets = iTarget >= 0
      ? String(r[iTarget] || "").split(/[、,／/]/).map(s => s.trim()).filter(Boolean)
      : [];

    list.push({
      id: "tag_" + Utilities.formatString("%03d", idx + 1),
      tag: tag,
      category: iCat >= 0 ? String(r[iCat] || "").trim() : "",
      description: iDesc >= 0 ? String(r[iDesc] || "").trim() : "",
      display_order: isNaN(orderNum) ? 9999 + idx : orderNum,
      targets: targets
    });
  });

  list.sort((a, b) => a.display_order - b.display_order);

  return {
    generated_at: generatedAt,
    count: list.length,
    tags: list
  };
}

function pruneEmpty_(obj) {
  Object.keys(obj).forEach(k => {
    const v = obj[k];
    if (v === "" || v === null || v === undefined) { delete obj[k]; return; }
    if (Array.isArray(v) && v.length === 0) { delete obj[k]; return; }
    if (typeof v === "object" && !Array.isArray(v) && Object.keys(v).length === 0) { delete obj[k]; }
  });
  return obj;
}

function parseJsonCell_(s) {
  if (!s) return null;
  try { return JSON.parse(s); } catch (e) { return null; }
}

function buildFacilitiesPayload_(masterSheet) {
  const generatedAt = Utilities.formatDate(new Date(), "Asia/Tokyo", "yyyy-MM-dd'T'HH:mm:ss+09:00");
  const lastRow = masterSheet.getLastRow();
  const lastCol = masterSheet.getLastColumn();
  if (lastRow < 2 || lastCol < 1) {
    return { generated_at: generatedAt, count: 0, facilities: [] };
  }

  const headers = masterSheet.getRange(1, 1, 1, lastCol).getValues()[0].map(h => String(h || "").trim());
  const rows = masterSheet.getRange(2, 1, lastRow - 1, lastCol).getValues();

  const idx = function(name) { return headers.indexOf(name); };
  const getVal = function(r, name) {
    const c = idx(name);
    if (c < 0) return "";
    const v = r[c];
    return v === null || v === undefined ? "" : v;
  };
  const getStr = function(r, name) { return String(getVal(r, name) || "").trim(); };
  const getNum = function(r, name) {
    const v = getVal(r, name);
    if (v === "" || v === null) return null;
    const n = Number(v);
    return isNaN(n) ? null : n;
  };

  const items = [];
  rows.forEach(r => {
    const resourceId = getStr(r, "resource_id");
    const name = getStr(r, "事業所名");
    if (!resourceId && !name) return;

    const status = getStr(r, "status").toLowerCase();
    if (status === "inactive" || status === "closed" || status === "廃止") return;

    const tags = Array.from(new Set(
      getStr(r, "統合タグ").split(/[,、]/).map(s => s.trim()).filter(Boolean)
    ));

    const urlRaw = getStr(r, "事業所URL");
    const urlParts = urlRaw ? urlRaw.split(/\s*\|\s*/).filter(Boolean) : [];
    const url = urlParts.length > 1 ? urlParts : (urlParts[0] || "");

    const hours = pruneEmpty_({
      weekday: getStr(r, "時間帯_平日"),
      saturday: getStr(r, "時間帯_土曜"),
      sunday: getStr(r, "時間帯_日曜"),
      holiday: getStr(r, "時間帯_祝日")
    });

    const geo = {};
    const lat = getNum(r, "緯度");
    const lng = getNum(r, "経度");
    if (lat !== null) geo.lat = lat;
    if (lng !== null) geo.lng = lng;
    if (getStr(r, "map_url")) geo.map_url = getStr(r, "map_url");
    if (getStr(r, "geo_source")) geo.source = getStr(r, "geo_source");

    const official = pruneEmpty_({
      corporation_no: getStr(r, "official_corporation_no"),
      wam_no: getStr(r, "wam_no"),
      wam_url: getStr(r, "wam_url")
    });

    const capacityRaw = getVal(r, "定員");
    const capacityNum = capacityRaw === "" ? null : Number(capacityRaw);
    const capacity = (capacityNum !== null && !isNaN(capacityNum)) ? capacityNum : getStr(r, "定員");

    const item = pruneEmpty_({
      resource_id: resourceId,
      resource_type: getStr(r, "resource_type") || "facility",
      facility_no: getStr(r, "facility_no"),
      corporation_no: getStr(r, "corporation_no"),
      category: getStr(r, "category"),
      subcategory: getStr(r, "subcategory"),
      name: name,
      ward: getStr(r, "区"),
      coverage: getStr(r, "対象範囲"),
      address: getStr(r, "住所"),
      phone: getStr(r, "電話番号"),
      fax: getStr(r, "FAX番号"),
      email: getStr(r, "メール"),
      email_source: getStr(r, "email_source"),
      url: url,
      service_type: getStr(r, "サービス種類"),
      services: getStr(r, "services") ? getStr(r, "services").split(/\s*\|\s*/).filter(Boolean) : [],
      capacity: capacity,
      hours: hours,
      hours_text: getStr(r, "営業時間（原文）"),
      closed_days: getStr(r, "定休日"),
      target_note: getStr(r, "target_note"),
      nyusho_note: getStr(r, "nyusho_note"),
      soudan_detail: parseJsonCell_(getStr(r, "soudan_detail")),
      acceptance: parseJsonCell_(getStr(r, "acceptance")),
      designated_date: getStr(r, "designated_date"),
      designation_expiry: getStr(r, "designation_expiry"),
      corporation_name: getStr(r, "corporation_name"),
      message: getStr(r, "メッセージ"),
      message_source: getStr(r, "message_source"),
      message_source_note: getStr(r, "message_source_note"),
      tags: tags,
      quick_info: pruneEmpty_({
        transport: getStr(r, "送迎"),
        wheelchair: getStr(r, "車いす対応"),
        staff: getStr(r, "在籍指導員")
      }),
      sns: parseJsonCell_(getStr(r, "sns")),
      wage: pruneEmpty_({
        amount: getNum(r, "平均工賃・賃金（円）"),
        source: getStr(r, "工賃出典"),
        note: getStr(r, "工賃注記")
      }),
      related_services: parseJsonCell_(getStr(r, "related_services")),
      geo: geo,
      official: official,
      source_flags: pruneEmpty_({
        source: getStr(r, "source"),
        status: getStr(r, "status"),
        manual_survey: getStr(r, "source_manual_survey").toUpperCase() === "TRUE" ? true : null,
        mymap: getStr(r, "source_mymap").toUpperCase() === "TRUE" ? true : null,
        wam: getStr(r, "source_wam").toUpperCase() === "TRUE" ? true : null
      })
    });
    // source_flags の false は「キーなし」で表す（公開データの表記に合わせる）
    ["manual_survey", "mymap", "wam"].forEach(k => {
      if (item.source_flags && item.source_flags[k] === null) delete item.source_flags[k];
    });

    items.push(item);
  });

  return {
    generated_at: generatedAt,
    count: items.length,
    facilities: items
  };
}

function buildFacilitiesCsv_(facilitiesPayload) {
  const csvHeaders = [
    "resource_id",
    "facility_no",
    "name",
    "ward",
    "address",
    "phone",
    "service_type",
    "pickup",
    "wheelchair",
    "instructors",
    "tags",
    "lat",
    "lng",
    "message"
  ];

  const escapeCsv = function(v) {
    const s = v === null || v === undefined ? "" : String(v);
    if (/[",\n\r]/.test(s)) {
      return '"' + s.replace(/"/g, '""') + '"';
    }
    return s;
  };

  const lines = [csvHeaders.map(escapeCsv).join(",")];
  (facilitiesPayload.facilities || []).forEach(f => {
    const qi = f.quick_info || {};
    const row = [
      f.resource_id,
      f.facility_no,
      f.name,
      f.ward,
      f.address,
      f.phone,
      f.service_type,
      qi.transport || "",
      qi.wheelchair || "",
      qi.staff || "",
      (f.tags || []).join(" | "),
      f.geo ? f.geo.lat : "",
      f.geo ? f.geo.lng : "",
      f.message
    ];
    lines.push(row.map(escapeCsv).join(","));
  });

  return lines.join("\n");
}

function resolveExportFolder_() {
  const folderId = String(PropertiesService.getScriptProperties().getProperty(EXPORT_PROP_KEY) || "").trim();
  if (folderId) {
    return DriveApp.getFolderById(folderId);
  }
  return DriveApp.getRootFolder();
}

function saveTextFile_(folder, fileName, content, mimeType) {
  const existing = folder.getFilesByName(fileName);
  if (existing.hasNext()) {
    const file = existing.next();
    file.setContent(content);
    return file;
  }
  const blob = Utilities.newBlob(content, mimeType, fileName);
  return folder.createFile(blob);
}

/** ===== v2 追加: 索引（G案）／カテゴリ別詳細／目次 =====
 * 設計: docs/データ配布と読み込みの設計-全国規模版-2026-12-20.md
 * 索引は「見る特化」: 紹介抜粋・併設は入れない。タグはサービス種別名と重なるものを除く。
 */
function townOf_(address) {
  if (!address) return "";
  const s = String(address).replace(/^兵庫県/, "");
  let m = s.match(/^(.+?区.+?(?:[0-9０-９]+|[一二三四五六七八九十]+)丁目?)/);
  if (m) return m[1];
  m = s.match(/^(.+?区[^0-9０-９]+)/);
  if (m) return m[1];
  return s.slice(0, 20);
}

// 索引の検索キーワード: 対象欄・紹介文から対象を表す語だけを抜き出す。
// 索引は「見る特化」のまま、対象を明記した事業所が検索語で当たるようにする
// （例: 「精神」「療育」は種別名・事業所名に現れないことが多い）。
// あわせて法人名もそのまま入れる（法人名での検索に当てるため。2027-01-02追加）。
const INDEX_KEYWORDS_ = ["精神", "療育", "知的", "発達", "身体", "難病", "医療的ケア", "重症心身", "強度行動", "高齢", "認知症", "ひきこもり", "不登校"];
function indexKeywords_(f) {
  const src = [f.target_note || "", f.message || ""].join(" ");
  const words = INDEX_KEYWORDS_.filter(function(k) { return src.indexOf(k) >= 0; });
  const corp = (f.corporation_name || "").replace(/\s+/g, " ").trim();
  if (corp && words.indexOf(corp) < 0) words.push(corp);
  return words.join(" ");
}

function buildIndexPayload_(facilitiesPayload) {
  const items = (facilitiesPayload.facilities || []).map(function(f) {
    const g = f.geo || {};
    const tags = (f.tags || []).filter(function(t) { return t !== f.service_type; });
    const o = {
      id: f.resource_id,
      name: f.name || "",
      cat: f.category || "",
      ward: f.ward || "",
      type: f.service_type || "",
      tags: tags,
      lat: (g.lat !== undefined ? g.lat : null),
      lng: (g.lng !== undefined ? g.lng : null),
      phone: f.phone || "",
      town: townOf_(f.address),
      fno: f.facility_no || ""
    };
    if (f.capacity !== undefined && f.capacity !== null && f.capacity !== "") o.cap = f.capacity;
    if (f.coverage) o.coverage = f.coverage;
    if (f.acceptance) o.acc = 1;
    const kw = indexKeywords_(f);
    if (kw) o.kw = kw;
    return o;
  });
  return { generated_at: facilitiesPayload.generated_at, count: items.length, items: items };
}

const DETAIL_FILE_BY_CATEGORY_ = {
  "障害福祉サービス": "detail-shogai.json",
  "障害児対象": "detail-jido.json",
  "介護保険サービス": "detail-kaigo.json",
  "相談・支援計画作成": "detail-soudan.json",
  "公的機関・窓口": "detail-kokyokikan.json",
  "教育": "detail-kyoiku.json",
  "災害・緊急": "detail-saigai.json",
  "居場所・交流": "detail-ibasho.json"
};

function buildDetailPayloads_(facilitiesPayload) {
  const byCat = {};
  (facilitiesPayload.facilities || []).forEach(function(f) {
    const fn = DETAIL_FILE_BY_CATEGORY_[f.category] || "detail-other.json";
    if (!byCat[fn]) byCat[fn] = { generated_at: facilitiesPayload.generated_at, category: f.category, count: 0, facilities: [] };
    byCat[fn].facilities.push(f);
    byCat[fn].count++;
  });
  return byCat;
}

function buildCatalog_(facilitiesPayload, indexPayload, detailFiles) {
  const facs = facilitiesPayload.facilities || [];
  const cats = {};
  facs.forEach(function(f) { cats[f.category] = (cats[f.category] || 0) + 1; });
  const details = {};
  Object.keys(detailFiles).forEach(function(fn) {
    details[fn] = { category: detailFiles[fn].category, count: detailFiles[fn].count };
  });
  return {
    version: facilitiesPayload.generated_at,
    region: "兵庫県神戸市",
    bundle: "28-kobe",
    total: facs.length,
    categories: cats,
    counts: {
      wam: facs.filter(function(f) { return f.official && f.official.wam_url; }).length,
      email: facs.filter(function(f) { return f.email; }).length,
      sns: facs.filter(function(f) { return f.sns; }).length,
      message: facs.filter(function(f) { return f.message; }).length
    },
    files: {
      index: { file: "index.json", count: indexPayload.count },
      full: { file: "facilities.json", count: facs.length },
      details: details
    }
  };
}
