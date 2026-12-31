/* forms-notify.gs — 系別フォーム8本の受付通知
 * 「地域支援ナビ フォーム管理」プロジェクトに追加する。
 *   1. nvSetupNotify を1回実行する（8本の回答シートに受付トリガーを付ける）
 *   2. 以後、送信があるたびに nvOnNotifySubmit が動く：
 *      回答シートの行に「受付状況＝未対応」を付け、通知メールを送る
 * 既存のコード.gs（フォーム1用）には触らない。
 * ※通知先 NV_NOTIFY_TO は、コード.gs の通知先と合わせてから実行すること。
 */

var NV_NOTIFY_TO = 'rresourcenavi@gmail.com'; // ← コード.gs の通知先に合わせる

// 回答スプレッドシートID → 系（フォーム定義.json から生成、2026-12-31）
var NV_NOTIFY_SS = {
  '15FPDLzKOcdKwRjAnqeuO65VxkTn34Jfn_dsiHdaTb74': { key: 'shuro', label: '就労系' },
  '1vWRwlHI2FSlPxEtDLL5K8DHmI3FPu_8ov9uF-YCCatE': { key: 'nicchu', label: '日中系' },
  '18oBYfcFQNYsbuVcPa6gqCVIA1AhyUXK9xk9vxOD2GTI': { key: 'houmon', label: '訪問系' },
  '1ysoBWwDYti08tb6f1pc_IQTSDloknD65TXkIUGNPeoE': { key: 'kyoju', label: '居住系' },
  '153roudMu_LffnmhpB5VRlkIzoYzvDLkY-k2zCwm9BGI': { key: 'jido', label: '児童通所系' },
  '1TsWLmpEdA5xKsrqn71fSN3-QNsvfVuoASG2o3Q_ozck': { key: 'soudan', label: '相談系' },
  '1tnZoF7jGB9OIndee8NKTQxka-Rws1TuC9b_M0DbMaPI': { key: 'kaigo', label: '介護系' },
  '1YEVsnn5AfwW2mNRtVkXbJOsEz64hur8Vc9GUrup0USk': { key: 'ibasho', label: '居場所・交流' }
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
    Logger.log(NV_NOTIFY_SS[ssId].label + ' : トリガーを付けました（' + ss.getName() + '）');
  });
  Logger.log('トリガー合計: ' + made);
}

function nvOnNotifySubmit(e) {
  var info = NV_NOTIFY_SS[e.source.getId()] || { key: '?', label: '系別フォーム' };
  var nv = e.namedValues || {};

  function val(title) {
    var v = nv[title];
    if (!v) return '';
    return v.filter(function (x) { return x !== '' && x != null; }).join('、');
  }

  // 受付状況のスタンプ（回答シートの当該行）
  try {
    var sheet = e.range.getSheet();
    var lastCol = sheet.getLastColumn();
    var headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
    var col = headers.indexOf('受付状況') + 1;
    if (col === 0) {
      col = lastCol + 1;
      sheet.getRange(1, col).setValue('受付状況');
    }
    sheet.getRange(e.range.getRow(), col).setValue('未対応');
  } catch (err) {
    Logger.log('受付状況の記録に失敗: ' + err);
  }

  var no = val('事業所番号（10桁）');
  var name = val('事業所名') || val('会や活動の名称');
  var kind = val('申請の種類');
  var subject = '【支援ナビ】フォーム受付（' + info.label + '）' +
    (kind ? ' ' + kind : '') + (no ? ' ' + no : '') + (name ? ' ' + name : '');

  var lines = [];
  lines.push('系：' + info.label);
  Object.keys(nv).forEach(function (title) {
    var v = val(title);
    if (v) lines.push(title + '：' + v);
  });
  lines.push('');
  lines.push('回答シート：' + e.source.getUrl());
  lines.push('受付状況は回答シートの行に「未対応」と記録しました。反映したら「反映済み」に変えてください。');

  MailApp.sendEmail(NV_NOTIFY_TO, subject, lines.join('\n'));
}
