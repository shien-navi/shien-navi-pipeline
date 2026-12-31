/* forms-notify.gs — 系別フォーム8本の受付通知
 * 「地域支援ナビ フォーム管理」プロジェクトに追加する。
 *   1. nvSetupNotify を1回実行する（8本の回答シートに受付トリガーを付ける）
 *   2. 以後、送信があるたびに nvOnNotifySubmit が動く
 * 仕組みはコード.gs（フォーム1用）と同形：回答シートに「ステータス＝未確認」を付け、
 * 管理者へ通知メール、送信者へ受付メールを送る。コード.gs には触らない。
 * 定数名はコード.gs と衝突しないよう NV_ 接頭辞にしている（値はコード.gs と同一）。
 */

var NV_NOTIFY_TO = 'rresourcenavi@gmail.com'; // コード.gs の ADMIN_EMAIL と同一
var NV_STATUS_HEADER = 'ステータス';
var NV_STATUS_INITIAL = '未確認';

// 回答スプレッドシートID → 系（フォーム定義.json から生成、2026-12-31）
var NV_NOTIFY_SS = {
  '15FPDLzKOcdKwRjAnqeuO65VxkTn34Jfn_dsiHdaTb74': '就労系',
  '1vWRwlHI2FSlPxEtDLL5K8DHmI3FPu_8ov9uF-YCCatE': '日中系',
  '18oBYfcFQNYsbuVcPa6gqCVIA1AhyUXK9xk9vxOD2GTI': '訪問系',
  '1ysoBWwDYti08tb6f1pc_IQTSDloknD65TXkIUGNPeoE': '居住系',
  '153roudMu_LffnmhpB5VRlkIzoYzvDLkY-k2zCwm9BGI': '児童通所系',
  '1TsWLmpEdA5xKsrqn71fSN3-QNsvfVuoASG2o3Q_ozck': '相談系',
  '1tnZoF7jGB9OIndee8NKTQxka-Rws1TuC9b_M0DbMaPI': '介護系',
  '1YEVsnn5AfwW2mNRtVkXbJOsEz64hur8Vc9GUrup0USk': '居場所・交流'
};

function nvSetupNotify() {
  // 自分のトリガーは作り直す（重複防止）
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'nvOnNotifySubmit') ScriptApp.deleteTrigger(t);
  });
  var made = 0;
  Object.keys(NV_NOTIFY_SS).forEach(function (ssId) {
    var ss = SpreadsheetApp.openById(ssId);
    ScriptApp.newTrigger('nvOnNotifySubmit').forSpreadsheet(ss).onFormSubmit().create();
    made++;
    Logger.log(NV_NOTIFY_SS[ssId] + ' : トリガーを付けました（' + ss.getName() + '）');
  });
  Logger.log('トリガー合計: ' + made);
}

function nvOnNotifySubmit(e) {
  var sheet = e.range.getSheet();
  var row = e.range.getRow();
  var statusCol = nvEnsureStatusColumn_(sheet);
  sheet.getRange(row, statusCol).setValue(NV_STATUS_INITIAL);
  var values = {};
  var headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  var rowValues = sheet.getRange(row, 1, 1, sheet.getLastColumn()).getValues()[0];
  for (var i = 0; i < headers.length; i++) {
    if (headers[i]) values[headers[i]] = rowValues[i];
  }
  var submitterEmail = nvFindEmail_(values);
  var facilityName = values['事業所名'] || values['会や活動の名称'] || '（事業所名なし）';
  var facilityNo = values['事業所番号（10桁）'] || values['事業所番号'] || '（事業所番号なし）';
  var summaryLines = [];
  for (var key in values) {
    if (key === NV_STATUS_HEADER) continue;
    summaryLines.push(key + '：' + values[key]);
  }
  var summary = summaryLines.join('\n');
  MailApp.sendEmail({
    to: NV_NOTIFY_TO,
    subject: '【地域支援ナビ】フォーム受付：' + facilityName + '（' + facilityNo + '）',
    body: '入力フォームから新しい受付がありました。ステータスは「未確認」です。\n照合（事業所番号×メールアドレス）→ 内容確認 → 差分 → 承認 の順に処理してください。\n\n' + summary +
      '\n\n回答シート：' + e.source.getUrl()
  });
  if (submitterEmail) {
    MailApp.sendEmail({
      to: submitterEmail,
      subject: '【地域支援ナビ】事業所情報を受け付けました',
      body: facilityName + ' 様\n\n地域支援ナビへの事業所情報のご提供ありがとうございます。\n以下の内容で受け付けました。運営者が確認のうえ、掲載に反映します。\n反映までは公開されません。\n\n心当たりのない場合は、このメールへの返信でご連絡ください。\n\n---- 受付内容 ----\n' + summary + '\n------------------\n\n地域支援ナビ運営者 武藤 剛\n連絡先：' + NV_NOTIFY_TO
    });
  }
}

function nvEnsureStatusColumn_(sheet) {
  var lastCol = sheet.getLastColumn();
  var headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  for (var i = 0; i < headers.length; i++) {
    if (headers[i] === NV_STATUS_HEADER) return i + 1;
  }
  sheet.getRange(1, lastCol + 1).setValue(NV_STATUS_HEADER);
  return lastCol + 1;
}

function nvFindEmail_(values) {
  for (var key in values) {
    var v = values[key];
    if (typeof v === 'string' && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v) && key.indexOf('メール') >= 0) {
      return v;
    }
  }
  return '';
}
