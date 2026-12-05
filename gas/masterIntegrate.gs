/**
 * 地域資源ナビゲーション - 統合配信マスタ生成（Step 0〜2＋統合JSON出力）
 * 配置先: Apps Script プロジェクト「事業所マスタ接続」に新規ファイルとして追加する。
 *
 * 役割（設計変更 2026-12-02 の A 側を GAS 化したもの）:
 *   Step 0: 公的オープンデータ（情報公表システムの CSV を取り込んだ各シート）から
 *           須磨区・長田区ぶんを抽出し「オープンデータ_抽出」シートを作る。
 *   Step 1: 手入力マスタ（手入力_原本）を、1行=1サービスに分割して
 *           「手入力_サービス分割済」シートを作る。
 *   Step 2: オープンデータを正として突合し「統合配信マスタ」を作る。
 *           未一致の手入力行は元の事業所マスタのまま採用する（ユーザー決定 2026-12-03）。
 *           補助キー一致・未一致・同一番号の別事業所などは「紐づけ確認ログ」に出す。
 *   出力  : 「統合配信マスタ」から related_services 付き facilities-integrated.json を
 *           Drive に書き出す（既存 exporter.gs の facilities.json は上書きしない）。
 *
 * 実行順: archiveMasterAsOriginal_ は初回のみ（自動で判定）。
 *         buildWamEnrichSheet() → importOpenData() → step1SplitSurvey()
 *         → step2BuildIntegratedMaster() → exportIntegratedJson()
 * ※ シートのデータが変わる処理なので、実行は必ず人の確認のうえで行うこと。
 *
 * v4 (2026-12-03): 情報補完を追加。
 *   - importOpenData が CSV の 事業所URL・利用可能な時間帯・定休日・定員 も取り込む。
 *   - buildWamEnrichSheet が WAM_RAW（WAM詳細の取得済みJSON）から
 *     タグ・送迎・車いす・在籍指導員・WAM詳細URL を導出し「WAM補完」シートに置く。
 *   - step2 は WAM補完を facility_no で引いて統合タグへ合流し、空欄の調査列だけを補う
 *     （手入力の調査値を上書きしない）。
 */

const INTEGRATE_CONFIG = {
  // 事業所マスタのあるスプレッドシート（exporter.gs の EXPORTER_CONFIG と同じ）
  MASTER_SS_ID: "1ko076IefHiF1Gw8IDWp2c-SdbI7sUOR6ZqIQt-tuNeA",
  SHEETS: {
    MASTER: "事業所マスタ",
    ORIGINAL: "手入力_原本",
    OPENDATA: "オープンデータ_抽出",
    SPLIT: "手入力_サービス分割済",
    INTEGRATED: "統合配信マスタ",
    LOG: "紐づけ確認ログ",
  },
  // 情報公表システムの CSV を取り込んだシート群（rresourcenavi の Drive 内）
  OPENDATA_FILES: [
    { id: "1BUM8hxEPm0-LiUvABw6dsWvvz-IrwZVgH2yFOrXuza0", note: "csvdownload063 児童発達支援" },
    { id: "1nHEz8F-vY5vM8hutkRwONrTkSKhAWmEkxLsHwYIZ38k", note: "csvdownload064 医療型児童発達支援" },
    { id: "1ZtEnGHEWAcOpbHhJTUK15lXykPxa8J9oHmI2KPuiLJ8", note: "csvdownload065 放課後等デイサービス" },
    { id: "1jL0xd8XdAg_pubyeSfdt9gRQhkeVvWP3bL3CceX_Ms8", note: "csvdownload066 居宅訪問型児童発達支援" },
    { id: "1JBi86YSXC2K61ZlBEVMQtgOIPyiF-8YyD2FGK8h8onY", note: "csvdownload067 保育所等訪問支援" },
  ],
  TARGET_WARDS: ["神戸市須磨区", "神戸市長田区"],
  OUTPUT_FILE_NAME: "facilities-integrated.json",
  // WAM詳細の取得済みJSONが入っているスプレッドシート（wamConnector.gs の出力先）
  RAW_SS_ID: "1ZwmreuoYy7w-c8HS8UOV54yyYyY1Z3x5v3zBPDJPOuA",
  RAW_SHEET: "WAM_RAW",
  ENRICH_SHEET: "WAM補完",
  // 電話番号などを他事業所と共有していて、補助キーで誤って統合される行を
  // 別事業所として手入力のまま採用する（名称に含まれる文字列で指定）。
  // ウィズ・ユー妙法寺ロードはサード（2850700291）と電話が共通のため分離する
  // （ユーザー決定 2026-12-03）。
  FORCE_SEPARATE_NAMES: ["妙法寺ロード"],
  // 掲載から外す事業所番号（統合配信マスタに含めない）。
  // 2850700291 ウィズ・ユー妙法寺サード: 神戸市が指定取消（2026-06-01通知、
  // 2026-07-01効力発生、不正の手段による指定）。CSVは2026年3月末時点の
  // スナップショットのため残っていた（原簿確認 2026-12-04）。
  // 2850600327 あるふぁー板宿: WAM公表システムに詳細ページが存在せず、
  // 法人公式サイト（alpha-kobe.biz）も消滅。ユーザー判断で掲載除外（2026-12-04）。
  EXCLUDE_FACILITY_NOS: ["2850700291", "2850600327"],
};

// サービス略称 → 正式名称・サービスコード（統合マスタの resource_id に使う）
const SERVICE_MASTER = [
  { abbr: "児", formal: "児童発達支援", code: "61" },
  { abbr: "医", formal: "医療型児童発達支援", code: "62" },
  { abbr: "放", formal: "放課後等デイサービス", code: "63" },
  { abbr: "居", formal: "居宅訪問型児童発達支援", code: "64" },
  { abbr: "保", formal: "保育所等訪問支援", code: "65" },
];

// 事業所マスタの列（A〜W、0始まり）。exporter.gs が読む並びと同一に保つ。
const MASTER_HEADERS = [
  "resource_id", "resource_type", "facility_no", "corporation_no", "source",
  "status", "wam_url", "last_fetch", "last_update", "No", "事業所名", "住所",
  "電話番号", "区", "サービス種類", "送迎", "車いす対応", "在籍指導員",
  "メッセージ", "抽出タグメモ", "統合タグ", "緯度", "経度",
];
const COL = {};
MASTER_HEADERS.forEach((h, i) => { COL[h] = i; });

/* ================= 共通ユーティリティ ================= */

function integSs_() {
  return SpreadsheetApp.openById(INTEGRATE_CONFIG.MASTER_SS_ID);
}

function getOrCreateSheet_(ss, name) {
  let sh = ss.getSheetByName(name);
  if (!sh) sh = ss.insertSheet(name);
  return sh;
}

function writeSheet_(sh, headers, rows) {
  sh.clear();
  const width = headers.length;
  sh.getRange(1, 1, 1, width).setValues([headers]);
  if (rows.length) {
    sh.getRange(2, 1, rows.length, width).setValues(
      rows.map(r => {
        const out = new Array(width).fill("");
        r.forEach((v, i) => { out[i] = v == null ? "" : v; });
        return out;
      })
    );
  }
  sh.setFrozenRows(1);
}

function readSheetObjects_(sh) {
  const values = sh.getDataRange().getValues();
  const headers = values[0].map(h => String(h || "").trim());
  const rows = [];
  for (let i = 1; i < values.length; i++) {
    const obj = { _row: i + 1 };
    headers.forEach((h, j) => { obj[h] = values[i][j]; });
    rows.push(obj);
  }
  return { headers, rows };
}

// 事業所番号は10桁ゼロ埋め文字列にそろえる
function normFacilityNo_(v) {
  const digits = String(v == null ? "" : v).replace(/\D/g, "");
  if (!digits) return "";
  return digits.length < 10 ? ("0000000000" + digits).slice(-10) : digits;
}

// 電話番号は数字のみ（照合キー用。先頭ゼロ落ちも復旧する）
function normPhone_(v) {
  let digits = String(v == null ? "" : v).replace(/\D/g, "");
  if ((digits.length === 9 || digits.length === 10) && digits.charAt(0) !== "0") {
    digits = "0" + digits;
  }
  return digits;
}

// 電話番号の表示用整形: ハイフン入り文字列は元の表記をそのまま使い、
// 数字だけの値（ゼロ落ち含む）だけを市外局番に合わせて整形する。
function restorePhoneDisplay_(v) {
  const raw = String(v == null ? "" : v).trim();
  if (!raw) return "";
  if (raw.indexOf("-") >= 0) return raw;
  const digits = normPhone_(raw);
  if (digits.length === 11) return digits.slice(0, 3) + "-" + digits.slice(3, 7) + "-" + digits.slice(7);
  if (digits.length === 10) {
    if (digits.indexOf("03") === 0 || digits.indexOf("06") === 0) {
      return digits.slice(0, 2) + "-" + digits.slice(2, 6) + "-" + digits.slice(6);
    }
    return digits.slice(0, 3) + "-" + digits.slice(3, 6) + "-" + digits.slice(6);
  }
  return digits;
}

/**
 * 住所の表記を「兵庫県神戸市○区…」に統一する（A-1）。
 * - 区から始まる住所（手入力由来）には兵庫県神戸市を補う。
 * - 市区町村と番地以降の連結で生じる「神戸市○区神戸市○区」の二重表記を解消する。
 *   （「…○区○○町…神戸市総合療育センター内」のような正当な再出は、区名が隣接しないので触らない）
 */
function normalizeAddress_(addr) {
  let a = String(addr || "").trim();
  if (/^(須磨区|長田区)/.test(a)) a = "兵庫県神戸市" + a;
  a = a.replace(/神戸市(須磨区|長田区)神戸市(須磨区|長田区)/g, "神戸市$1");
  return a;
}

// 名称の正規化（照合用）: 空白とサービス正式名を取り除く
function normName_(name) {
  let s = String(name || "");
  SERVICE_MASTER.forEach(sm => { s = s.split(sm.formal).join(""); });
  return s.replace(/[\s　・]/g, "");
}

/** 掲載除外の事業所番号か（INTEGRATE_CONFIG.EXCLUDE_FACILITY_NOS）。 */
function isExcluded_(facilityNo) {
  const list = (INTEGRATE_CONFIG.EXCLUDE_FACILITY_NOS || []).map(normFacilityNo_);
  return list.indexOf(normFacilityNo_(facilityNo)) >= 0;
}

function serviceByFormal_(formal) {
  for (let i = 0; i < SERVICE_MASTER.length; i++) {
    if (SERVICE_MASTER[i].formal === formal) return SERVICE_MASTER[i];
  }
  return null;
}

/* ================= 初回のみ: 原本の保全 ================= */

/** 事業所マスタを「手入力_原本」として複写保全する（既にあれば何もしない）。 */
function archiveMasterAsOriginal() {
  const ss = integSs_();
  if (ss.getSheetByName(INTEGRATE_CONFIG.SHEETS.ORIGINAL)) {
    Logger.log("手入力_原本 は既にあります。保全はスキップします。");
    return;
  }
  const master = ss.getSheetByName(INTEGRATE_CONFIG.SHEETS.MASTER);
  if (!master) throw new Error("事業所マスタが見つかりません。");
  const copy = master.copyTo(ss);
  copy.setName(INTEGRATE_CONFIG.SHEETS.ORIGINAL);
  Logger.log("事業所マスタを 手入力_原本 として保全しました。");
}

/* ================= Step 0: オープンデータ抽出 ================= */

/** 公的オープンデータから須磨区・長田区ぶんを抽出し「オープンデータ_抽出」を作る。 */
function importOpenData() {
  const ss = integSs_();
  const outHeaders = ["サービス種別", "service_code", "事業所番号", "法人番号", "法人名",
    "事業所名", "住所", "電話番号", "FAX番号", "区", "緯度", "経度",
    "事業所URL", "時間帯_平日", "時間帯_土曜", "時間帯_日曜", "時間帯_祝日", "定休日", "定員"];
  const out = [];

  INTEGRATE_CONFIG.OPENDATA_FILES.forEach(file => {
    const src = SpreadsheetApp.openById(file.id);
    const sh = src.getSheets()[0];
    const values = sh.getDataRange().getValues();
    const headers = values[0].map(h => String(h || "").trim());
    const idx = name => headers.indexOf(name);
    const iSvc = idx("サービス種別"), iName = idx("事業所の名称"), iNo = idx("事業所番号");
    const iCorpName = idx("法人の名称"), iCorpNo = idx("法人番号");
    const iCity = idx("事業所住所（市区町村）"), iBanchi = idx("事業所住所（番地以降）");
    const iPhone = idx("事業所電話番号"), iFax = idx("事業所FAX番号"), iLat = idx("事業所緯度"), iLng = idx("事業所経度");
    const iUrl = idx("事業所URL"), iH1 = idx("利用可能な時間帯（平日）"),
      iH2 = idx("利用可能な時間帯（土曜）"), iH3 = idx("利用可能な時間帯（日曜）"),
      iH4 = idx("利用可能な時間帯（祝日）"), iClosed = idx("定休日"), iCap = idx("定員");
    if (iSvc < 0 || iNo < 0 || iCity < 0) {
      Logger.log("列が見つからないためスキップ: " + file.note);
      return;
    }
    if (iBanchi < 0 || iLat < 0 || iLng < 0 || iCorpName < 0 || iUrl < 0 || iH1 < 0 || iClosed < 0 || iCap < 0 || iFax < 0) {
      Logger.log("警告: 一部の列が見つかりません（番地以降=" + iBanchi + ", 緯度=" + iLat +
        ", 経度=" + iLng + ", 法人の名称=" + iCorpName + ", 事業所URL=" + iUrl +
        ", 時間帯平日=" + iH1 + ", 定休日=" + iClosed + ", 定員=" + iCap + ", FAX=" + iFax + "）: " + file.note);
    }
    for (let i = 1; i < values.length; i++) {
      const r = values[i];
      const city = String(r[iCity] || "");
      const wardFull = INTEGRATE_CONFIG.TARGET_WARDS.find(w => city.indexOf(w) >= 0);
      if (!wardFull) continue;
      const formal = String(r[iSvc] || "").trim();
      const sm = serviceByFormal_(formal);
      out.push([
        formal, sm ? sm.code : "", normFacilityNo_(r[iNo]),
        iCorpNo >= 0 ? String(r[iCorpNo] || "") : "",
        iCorpName >= 0 ? String(r[iCorpName] || "") : "",
        String(r[iName] || "").trim(),
        city + (iBanchi >= 0 ? String(r[iBanchi] || "") : ""),
        iPhone >= 0 ? restorePhoneDisplay_(r[iPhone]) : "",
        iFax >= 0 ? restorePhoneDisplay_(r[iFax]) : "",
        wardFull.replace("神戸市", ""),
        iLat >= 0 ? r[iLat] : "", iLng >= 0 ? r[iLng] : "",
        iUrl >= 0 ? String(r[iUrl] || "").trim() : "",
        iH1 >= 0 ? String(r[iH1] || "").trim() : "",
        iH2 >= 0 ? String(r[iH2] || "").trim() : "",
        iH3 >= 0 ? String(r[iH3] || "").trim() : "",
        iH4 >= 0 ? String(r[iH4] || "").trim() : "",
        iClosed >= 0 ? String(r[iClosed] || "").trim() : "",
        iCap >= 0 ? String(r[iCap] || "").trim() : "",
      ]);
    }
    Logger.log("取込: " + file.note);
  });

  writeSheet_(getOrCreateSheet_(ss, INTEGRATE_CONFIG.SHEETS.OPENDATA), outHeaders, out);
  Logger.log("オープンデータ_抽出: " + out.length + "件");
}

/* ================= WAM補完: WAM_RAW からタグ・調査列を導出 ================= */

// WAM詳細の職員タブの職種名 → タグ／在籍指導員の表記（タグ辞書の専門職カテゴリに合わせる）
const WAM_STAFF_MAP = [
  ["理学療法士", "PT"],
  ["作業療法士", "OT"],
  ["聴能・言語機能訓練担当職員（言語聴覚士を含む）", "ST"],
  ["看護職員（保健師、看護師、准看護師）", "看護師"],
  ["保育士", "保育士"],
  ["児童指導員", "児童指導員"],
  ["心理指導担当職員", "心理士"],
  ["精神保健福祉士", "精神保健福祉士"],
  ["社会福祉士", "社会福祉士"],
  ["医師", "医師"],
];

function wamStaffPresent_(staff, roleName) {
  if (!staff || !(roleName in staff)) return false;
  const v = staff[roleName];
  const arr = Array.isArray(v) ? v : [v];
  return arr.some(x => {
    const n = parseFloat(String(x == null ? "" : x).replace(/[^\d.-]/g, ""));
    return !isNaN(n) && n > 0;
  });
}

function wamYes_(pool, key) {
  if (!pool || !(key in pool)) return false;
  const v = pool[key];
  const arr = Array.isArray(v) ? v : [v];
  return arr.some(x => {
    const s = String(x || "").trim();
    return s === "あり" || s === "有";
  });
}

/** WAM_RAW の combinedData から補完情報を導出する。 */
function deriveWamEnrich_(data) {
  const staff = (data && data.staff) || {};
  const service = (data && data.service) || {};
  const operation = (data && data.operation) || {};
  const facility = (data && data.facility) || {};

  const staffTags = [];
  WAM_STAFF_MAP.forEach(([role, label]) => {
    if (wamStaffPresent_(staff, role)) staffTags.push(label);
  });

  const tags = new Set(staffTags.filter(t => t !== "医師")); // 医師は在籍表示のみ（辞書タグにない）
  const hasTransport = wamYes_(service, "利用者の送迎の実施") || wamYes_(service, "送迎車両の有無（合計）");
  if (hasTransport) tags.add("送迎あり");
  const hasWheelchair = wamYes_(service, "車いす") || wamYes_(service, "うちリフト車両の有無");
  if (hasWheelchair) tags.add("車いす対応");
  let medical = wamStaffPresent_(staff, "（たんの吸引等）認定特定行為業務従事者") ||
    wamStaffPresent_(staff, "医療的ケア児等コーディネーター養成研修受講者");
  if (!medical) {
    const pool = Object.assign({}, operation, service);
    medical = Object.keys(pool).some(k =>
      (k.indexOf("医療的ケア") >= 0 || k.indexOf("喀痰吸引") >= 0) && wamYes_(pool, k));
  }
  if (medical) tags.add("医療的ケア");

  return {
    tags: Array.from(tags),
    transport: hasTransport ? "あり" : "",
    wheelchair: hasWheelchair ? "あり" : "",
    staff: staffTags.join("・"),
    wam_url: String(facility["詳細URL"] || ""),
    email: String(facility["電子メールアドレス"] || ""),
  };
}

/**
 * WAM_RAW（facility_no / json / fetch_date）を読み、事業所番号ごとの補完情報を
 * 「WAM補完」シートに書き出す。同一番号が複数行あれば最後の行を正とする。
 * step2 がこのシートを引いて統合配信マスタへ補完する。
 */
function buildWamEnrichSheet() {
  const rawSs = SpreadsheetApp.openById(INTEGRATE_CONFIG.RAW_SS_ID);
  const rawSheet = rawSs.getSheetByName(INTEGRATE_CONFIG.RAW_SHEET);
  if (!rawSheet) throw new Error("WAM_RAW シートが見つかりません。");
  const values = rawSheet.getDataRange().getValues();
  const headers = values[0].map(h => String(h || "").trim());
  const iNo = headers.indexOf("facility_no"), iJson = headers.indexOf("json"),
    iDate = headers.indexOf("fetch_date");
  if (iNo < 0 || iJson < 0) throw new Error("WAM_RAW の列が想定と違います。");

  const byNo = {};
  let parsed = 0, failed = 0;
  for (let i = 1; i < values.length; i++) {
    const no = normFacilityNo_(values[i][iNo]);
    if (!no) continue;
    try {
      const data = JSON.parse(String(values[i][iJson] || ""));
      byNo[no] = { enrich: deriveWamEnrich_(data), date: iDate >= 0 ? String(values[i][iDate] || "") : "" };
      parsed++;
    } catch (e) {
      failed++;
    }
  }

  const rows = Object.keys(byNo).sort().map(no => {
    const e = byNo[no].enrich;
    return [no, e.tags.join(","), e.transport, e.wheelchair, e.staff, e.wam_url, e.email, byNo[no].date];
  });
  writeSheet_(getOrCreateSheet_(integSs_(), INTEGRATE_CONFIG.ENRICH_SHEET),
    ["facility_no", "タグ", "送迎", "車いす対応", "在籍指導員", "wam_url", "メール", "取得日"], rows);
  Logger.log("WAM補完: " + rows.length + "事業所（解析 " + parsed + "行 / 失敗 " + failed + "行）");
}

/** 「WAM補完」シートを facility_no -> 補完情報 の Map として読む（なければ空）。 */
function loadWamEnrichMap_() {
  const sh = integSs_().getSheetByName(INTEGRATE_CONFIG.ENRICH_SHEET);
  if (!sh) return {};
  const data = readSheetObjects_(sh);
  const map = {};
  data.rows.forEach(r => {
    const no = normFacilityNo_(r["facility_no"]);
    if (no) map[no] = r;
  });
  return map;
}

/* ================= Step 1: 手入力のサービス分割 ================= */

/**
 * 手入力_原本（なければ事業所マスタ）の各行を 1行=1サービス に分割し、
 * 「手入力_サービス分割済」を作る。列は事業所マスタと同じ A〜W ＋ X service_code。
 * O列（サービス種類）には正式名称（単一）が入る。resource_id は Step 2 で付けるため空にする。
 */
function step1SplitSurvey() {
  const ss = integSs_();
  const srcName = ss.getSheetByName(INTEGRATE_CONFIG.SHEETS.ORIGINAL)
    ? INTEGRATE_CONFIG.SHEETS.ORIGINAL : INTEGRATE_CONFIG.SHEETS.MASTER;
  const src = ss.getSheetByName(srcName);
  if (!src) throw new Error("手入力の元シートが見つかりません。");
  const values = src.getDataRange().getValues();
  const out = [];
  const warnings = [];

  for (let i = 1; i < values.length; i++) {
    const r = values[i].slice();
    while (r.length < MASTER_HEADERS.length) r.push("");
    const svcCell = String(r[COL["サービス種類"]] || "");
    if (!String(r[COL["事業所名"]] || "").trim()) continue;

    // 「（重心）」などの注記はタグ側へ寄せ、略称だけを取り出す
    const annotations = [];
    const cleaned = svcCell.replace(/[（(]([^）)]*)[）)]/g, (m, inner) => {
      annotations.push(inner);
      return "";
    });
    const abbrs = cleaned.split("・").map(s => s.trim()).filter(Boolean);

    // 電話番号の表記を整える（ハイフン入りは元のまま、ゼロ落ちは復旧）
    r[COL["電話番号"]] = restorePhoneDisplay_(r[COL["電話番号"]]);
    r[COL["facility_no"]] = normFacilityNo_(r[COL["facility_no"]]);

    abbrs.forEach(abbr => {
      const sm = SERVICE_MASTER.find(x => x.abbr === abbr);
      if (!sm) {
        warnings.push("未知のサービス略称「" + abbr + "」: " + r[COL["事業所名"]]);
        return;
      }
      const row = r.slice();
      row[COL["サービス種類"]] = sm.formal;
      row[COL["resource_id"]] = "";
      // 注記（重心など）は統合タグに残す
      if (annotations.length) {
        const tags = String(row[COL["統合タグ"]] || "").split(",").map(s => s.trim()).filter(Boolean);
        annotations.forEach(a => {
          const tag = a === "重心" ? "重症心身障害" : a;
          if (tags.indexOf(tag) < 0) tags.push(tag);
        });
        row[COL["統合タグ"]] = tags.join(",");
      }
      row[MASTER_HEADERS.length] = sm.code; // X列 service_code
      out.push(row);
    });
  }

  const headers = MASTER_HEADERS.concat(["service_code"]);
  writeSheet_(getOrCreateSheet_(ss, INTEGRATE_CONFIG.SHEETS.SPLIT), headers, out);
  Logger.log("手入力_サービス分割済: " + out.length + "件（元 " + (values.length - 1) + "件）");
  warnings.forEach(w => Logger.log("警告: " + w));
}

/* ================= Step 2: 統合配信マスタの生成 ================= */

/**
 * オープンデータ_抽出を正として、手入力_サービス分割済を突合し「統合配信マスタ」を作る。
 * 列は事業所マスタと同じ A〜W ＋ X service_code ＋ Y 由来 ＋ Z 突合方法。
 * 由来: merged（公表＋調査）/ opendata_only（公表のみ）/ survey_only（未一致→手入力採用）
 *       / survey_extra（同一番号の別事業所→手入力採用）
 */
function step2BuildIntegratedMaster() {
  const ss = integSs_();
  const odSheet = ss.getSheetByName(INTEGRATE_CONFIG.SHEETS.OPENDATA);
  const splitSheet = ss.getSheetByName(INTEGRATE_CONFIG.SHEETS.SPLIT);
  if (!odSheet || !splitSheet) throw new Error("先に Step 0 / Step 1 を実行してください。");

  const od = readSheetObjects_(odSheet).rows.filter(r => String(r["事業所番号"] || "") && !isExcluded_(r["事業所番号"]));
  const survey = readSheetObjects_(splitSheet).rows.filter(r => String(r["事業所名"] || "").trim() && !isExcluded_(r["facility_no"]));
  const enrichMap = loadWamEnrichMap_();

  function odExtra_(o) {
    return [o["事業所URL"] || "", o["時間帯_平日"] || "", o["時間帯_土曜"] || "",
      o["時間帯_日曜"] || "", o["時間帯_祝日"] || "", o["定休日"] || "", o["定員"] || "",
      o["FAX番号"] || ""];
  }
  const EMPTY_EXTRA = ["", "", "", "", "", "", "", ""];

  // オープンデータの索引
  const odByKey = {};    // facility_no|service_type -> od row
  const odByPhone = {};  // phoneDigits|service_type -> od row
  const odByName = {};   // normName|ward|service_type -> od row
  od.forEach(o => {
    const key = o["事業所番号"] + "|" + o["サービス種別"];
    if (!odByKey[key]) odByKey[key] = o;
    const pk = normPhone_(o["電話番号"]) + "|" + o["サービス種別"];
    if (!odByPhone[pk]) odByPhone[pk] = o;
    const nk = normName_(o["事業所名"]) + "|" + o["区"] + "|" + o["サービス種別"];
    if (!odByName[nk]) odByName[nk] = o;
  });

  const usedOd = {};   // od row number -> true
  const log = [];      // [種別, 事業所名, サービス, 事業所番号, 備考]
  const integrated = []; // {row: A..W配列, code, origin, method}

  function odToBaseRow_(o) {
    const row = new Array(MASTER_HEADERS.length).fill("");
    row[COL["resource_type"]] = "facility";
    row[COL["facility_no"]] = o["事業所番号"];
    row[COL["corporation_no"]] = o["法人番号"] || "";
    row[COL["source"]] = "opendata";
    row[COL["status"]] = "active";
    row[COL["事業所名"]] = o["事業所名"];
    row[COL["住所"]] = normalizeAddress_(o["住所"]);
    row[COL["電話番号"]] = o["電話番号"];
    row[COL["区"]] = o["区"];
    row[COL["サービス種類"]] = o["サービス種別"];
    row[COL["緯度"]] = o["緯度"];
    row[COL["経度"]] = o["経度"];
    return row;
  }

  function surveyToRow_(s) {
    const row = new Array(MASTER_HEADERS.length).fill("");
    MASTER_HEADERS.forEach(h => { row[COL[h]] = s[h] == null ? "" : s[h]; });
    row[COL["facility_no"]] = normFacilityNo_(s["facility_no"]) || "0000000000"; // 番号不明は仮置き（ユーザー決定）
    row[COL["電話番号"]] = restorePhoneDisplay_(s["電話番号"]);
    row[COL["住所"]] = normalizeAddress_(row[COL["住所"]]);
    return row;
  }

  // 調査データの上書き（サービス固有の列は公表側、調査列は手入力側）
  function mergeSurvey_(baseRow, s) {
    ["送迎", "車いす対応", "在籍指導員", "メッセージ", "抽出タグメモ", "統合タグ",
     "wam_url", "last_fetch", "last_update", "No"].forEach(h => {
      if (s[h] !== "" && s[h] != null) baseRow[COL[h]] = s[h];
    });
    if (s["corporation_no"]) baseRow[COL["corporation_no"]] = s["corporation_no"];
    baseRow[COL["source"]] = "opendata+survey";
    return baseRow;
  }

  // 手入力（分割済）を名前順に処理する（0168型の割当を安定させるため）
  const sortedSurvey = survey.slice().sort((a, b) =>
    String(a["事業所名"]).localeCompare(String(b["事業所名"]), "ja"));

  sortedSurvey.forEach(s => {
    const formal = String(s["サービス種類"] || "");
    const sm = serviceByFormal_(formal);
    const code = sm ? sm.code : "";
    const fno = normFacilityNo_(s["facility_no"]);
    const key = fno + "|" + formal;

    // 別事業所として分離指定された行は、突合せず手入力のまま採用する
    const forceSeparate = (INTEGRATE_CONFIG.FORCE_SEPARATE_NAMES || [])
      .some(k => String(s["事業所名"]).indexOf(k) >= 0);
    if (forceSeparate) {
      integrated.push({ row: surveyToRow_(s), code, origin: "survey_extra", method: "同一番号・別事業所", extra: EMPTY_EXTRA });
      log.push(["同一番号・別事業所", s["事業所名"], formal, fno,
        "他事業所と電話番号が共通のため、補助キーを使わず手入力を採用"]);
      return;
    }

    // 1) 主キー（事業所番号＋サービス）
    let target = odByKey[key];
    let method = "主キー";
    // 2) 補助キー（電話＋サービス）
    if (!target || usedOd[target._row]) {
      const cand = odByPhone[normPhone_(s["電話番号"]) + "|" + formal];
      if (cand && !usedOd[cand._row]) { target = cand; method = "補助キー(電話)"; }
    }
    // 3) 補助キー（名称＋区＋サービス）
    if (!target || usedOd[target._row]) {
      const cand = odByName[normName_(s["事業所名"]) + "|" + String(s["区"] || "") + "|" + formal];
      if (cand && !usedOd[cand._row]) { target = cand; method = "補助キー(名称)"; }
    }

    if (target && !usedOd[target._row]) {
      usedOd[target._row] = true;
      integrated.push({ row: mergeSurvey_(odToBaseRow_(target), s), code, origin: "merged", method, extra: odExtra_(target) });
      if (method !== "主キー") {
        log.push([method, s["事業所名"], formal, fno,
          "公表側の番号 " + target["事業所番号"] + " を採用"]);
      }
    } else if (target && usedOd[target._row]) {
      // 同一番号の別事業所（公表に独立行がない）→ 手入力の行を別カードとして採用
      integrated.push({ row: surveyToRow_(s), code, origin: "survey_extra", method: "同一番号・別事業所", extra: EMPTY_EXTRA });
      log.push(["同一番号・別事業所", s["事業所名"], formal, fno,
        "公表データの同一番号行は他事業所が使用済みのため手入力を採用"]);
    } else {
      // 未一致 → 元の事業所マスタの事業所を採用（ユーザー決定）
      integrated.push({ row: surveyToRow_(s), code, origin: "survey_only", method: "未一致・手入力採用", extra: EMPTY_EXTRA });
      log.push(["未一致・手入力採用", s["事業所名"], formal, fno, "公表データに該当なし"]);
    }
  });

  // 公表のみ（手入力なし）
  od.forEach(o => {
    if (usedOd[o._row]) return;
    const sm = serviceByFormal_(o["サービス種別"]);
    integrated.push({ row: odToBaseRow_(o), code: sm ? sm.code : "", origin: "opendata_only", method: "", extra: odExtra_(o) });
    log.push(["オープンデータのみ", o["事業所名"], o["サービス種別"], o["事業所番号"], "独自調査なし"]);
  });

  // WAM補完の適用: 統合タグへ合流し、空欄の調査列（送迎・車いす・在籍指導員）と
  // wam_url だけを補う。手入力の調査値は上書きしない。
  let enrichedCount = 0;
  integrated.forEach(it => {
    const enr = enrichMap[normFacilityNo_(it.row[COL["facility_no"]])];
    if (!enr) return;
    enrichedCount++;
    const tags = String(it.row[COL["統合タグ"]] || "").split(",").map(s => s.trim()).filter(Boolean);
    String(enr["タグ"] || "").split(",").map(s => s.trim()).filter(Boolean).forEach(t => {
      if (tags.indexOf(t) < 0) tags.push(t);
    });
    it.row[COL["統合タグ"]] = tags.join(",");
    if (!String(it.row[COL["送迎"]] || "").trim() && enr["送迎"]) it.row[COL["送迎"]] = enr["送迎"];
    if (!String(it.row[COL["車いす対応"]] || "").trim() && enr["車いす対応"]) it.row[COL["車いす対応"]] = enr["車いす対応"];
    if (!String(it.row[COL["在籍指導員"]] || "").trim() && enr["在籍指導員"]) it.row[COL["在籍指導員"]] = enr["在籍指導員"];
    if (!String(it.row[COL["wam_url"]] || "").trim() && enr["wam_url"]) it.row[COL["wam_url"]] = enr["wam_url"];
    if (enr["メール"]) it.email = enr["メール"];
  });
  Logger.log("WAM補完の適用: " + enrichedCount + "件");

  // resource_id の付番（衝突するものだけ _2, _3 … を名前順に付ける）
  integrated.sort((a, b) =>
    (a.row[COL["facility_no"]] + a.code).localeCompare(b.row[COL["facility_no"]] + b.code) ||
    String(a.row[COL["事業所名"]]).localeCompare(String(b.row[COL["事業所名"]]), "ja"));
  const seen = {};
  integrated.forEach(it => {
    const base = it.row[COL["facility_no"]] + "_" + it.code;
    seen[base] = (seen[base] || 0) + 1;
    it.row[COL["resource_id"]] = seen[base] > 1 ? base + "_" + seen[base] : base;
    it.row[COL["resource_type"]] = "facility";
  });

  const headers = MASTER_HEADERS.concat(["service_code", "由来", "突合方法",
    "事業所URL", "時間帯_平日", "時間帯_土曜", "時間帯_日曜", "時間帯_祝日", "定休日", "定員", "FAX番号", "メール"]);
  const rows = integrated.map(it => {
    const r = it.row.slice();
    r[MASTER_HEADERS.length] = it.code;
    r[MASTER_HEADERS.length + 1] = it.origin;
    r[MASTER_HEADERS.length + 2] = it.method;
    (it.extra || []).forEach((v, i) => { r[MASTER_HEADERS.length + 3 + i] = v; });
    r[MASTER_HEADERS.length + 3 + 8] = it.email || "";
    return r;
  });
  writeSheet_(getOrCreateSheet_(ss, INTEGRATE_CONFIG.SHEETS.INTEGRATED), headers, rows);
  writeSheet_(getOrCreateSheet_(ss, INTEGRATE_CONFIG.SHEETS.LOG),
    ["種別", "事業所名", "サービス", "事業所番号", "備考"], log);

  const counts = {};
  integrated.forEach(it => { counts[it.origin] = (counts[it.origin] || 0) + 1; });
  Logger.log("統合配信マスタ: " + integrated.length + "件 " + JSON.stringify(counts));
  Logger.log("紐づけ確認ログ: " + log.length + "件");
}

/* ================= 出力: related_services 付き JSON ================= */

/**
 * 統合配信マスタから facilities-integrated.json を Drive に書き出す。
 * 既存 exporter.gs の facilities.json とは別ファイルにし、上書き事故を防ぐ。
 * 各レコードには同一 facility_no の他サービスを related_services として付ける。
 */
function exportIntegratedJson() {
  const ss = integSs_();
  const sh = ss.getSheetByName(INTEGRATE_CONFIG.SHEETS.INTEGRATED);
  if (!sh) throw new Error("統合配信マスタがありません。先に Step 2 を実行してください。");
  const data = readSheetObjects_(sh);
  const active = data.rows.filter(r => String(r["status"] || "active") === "active");

  const facilities = active.map(r => {
    const lat = parseFloat(r["緯度"]), lng = parseFloat(r["経度"]);
    const hasGeo = !isNaN(lat) && !isNaN(lng);
    const mapQuery = encodeURIComponent(String(r["事業所名"]) + " " + String(r["住所"]));
    const tags = String(r["統合タグ"] || "").split(",").map(s => s.trim()).filter(Boolean);
    return {
      resource_id: String(r["resource_id"] || ""),
      resource_type: "facility",
      facility_no: normFacilityNo_(r["facility_no"]),
      corporation_no: r["corporation_no"] ? String(r["corporation_no"]) : null,
      name: String(r["事業所名"] || ""),
      category: "児童福祉",
      service_type: String(r["サービス種類"] || ""),
      ward: String(r["区"] || ""),
      address: String(r["住所"] || ""),
      phone: String(r["電話番号"] || ""),
      fax: String(r["FAX番号"] || ""),
      email: String(r["メール"] || ""),
      quick_info: {
        transport: String(r["送迎"] || ""),
        wheelchair: String(r["車いす対応"] || ""),
        staff: String(r["在籍指導員"] || ""),
      },
      message: String(r["メッセージ"] || ""),
      tags: tags,
      url: String(r["事業所URL"] || ""),
      hours: {
        weekday: String(r["時間帯_平日"] || ""),
        saturday: String(r["時間帯_土曜"] || ""),
        sunday: String(r["時間帯_日曜"] || ""),
        holiday: String(r["時間帯_祝日"] || ""),
      },
      closed_days: String(r["定休日"] || ""),
      capacity: (function() {
        const n = parseInt(String(r["定員"] || ""), 10);
        return isNaN(n) ? null : n;
      })(),
      geo: hasGeo
        ? { lat: lat, lng: lng, source: "opendata", map_url: "https://www.google.com/maps/search/?api=1&query=" + mapQuery }
        : { lat: null, lng: null, source: "address_fallback", map_url: "https://www.google.com/maps/search/?api=1&query=" + mapQuery },
      official: {
        wam_no: normFacilityNo_(r["facility_no"]),
        corporation_no: r["corporation_no"] ? String(r["corporation_no"]) : null,
        wam_url: String(r["wam_url"] || ""),
      },
      source_flags: {
        source: String(r["由来"] || r["source"] || ""),
        status: "active",
        wam: !!r["wam_url"],
        manual_survey: String(r["由来"] || "") !== "opendata_only",
        mymap: false,
      },
    };
  });

  // related_services: 同一 facility_no の他サービスを相互に付ける
  const byFacility = {};
  facilities.forEach(f => {
    if (!byFacility[f.facility_no]) byFacility[f.facility_no] = [];
    byFacility[f.facility_no].push(f);
  });
  facilities.forEach(f => {
    const sibs = byFacility[f.facility_no].filter(x => x.resource_id !== f.resource_id);
    if (sibs.length) {
      f.related_services = sibs.map(x => ({
        resource_id: x.resource_id, service_type: x.service_type, name: x.name,
      }));
    }
  });

  const payload = {
    meta: {
      schema_version: "2.0.0",
      generated_at: Utilities.formatDate(new Date(), "Asia/Tokyo", "yyyy-MM-dd'T'HH:mm:ss+09:00"),
      area: "神戸市（須磨区・長田区）",
      count: facilities.length,
      source: "統合配信マスタ",
    },
    facilities: facilities,
  };
  const text = JSON.stringify(payload, null, 2);
  const name = INTEGRATE_CONFIG.OUTPUT_FILE_NAME;
  const existing = DriveApp.getFilesByName(name);
  if (existing.hasNext()) {
    existing.next().setContent(text);
  } else {
    DriveApp.createFile(name, text, "application/json");
  }
  Logger.log(name + " を出力しました: " + facilities.length + "件");
}
