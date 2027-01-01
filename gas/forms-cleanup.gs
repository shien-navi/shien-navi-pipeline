/* forms-cleanup.gs — フォームと回答シートの整理（2027-01-01）
 * 「地域支援ナビ フォーム管理」プロジェクトに追加し、必要な関数を実行する。
 *
 * nvRenameResponseSheets … 回答シート8本に系別の名前を付ける（現状は8本とも「（回答）」で同名）
 * nvCloseLegacyForms ……… 旧フォーム3（就労系自己登録）とフォーム2（相談支援・受け入れ状況）を
 *                            受付停止にし、入口への案内文を設定する
 * nvTrashOldHoumon ……… 作り直し前の旧・訪問系フォームをゴミ箱へ移す（30日間は復元できる）
 */

function nvRenameResponseSheets() {
  var map = {
    '15FPDLzKOcdKwRjAnqeuO65VxkTn34Jfn_dsiHdaTb74': '地域支援ナビ 就労系フォーム（回答）',
    '1vWRwlHI2FSlPxEtDLL5K8DHmI3FPu_8ov9uF-YCCatE': '地域支援ナビ 日中系フォーム（回答）',
    '18oBYfcFQNYsbuVcPa6gqCVIA1AhyUXK9xk9vxOD2GTI': '地域支援ナビ 訪問系フォーム（回答）',
    '1ysoBWwDYti08tb6f1pc_IQTSDloknD65TXkIUGNPeoE': '地域支援ナビ 居住系フォーム（回答）',
    '153roudMu_LffnmhpB5VRlkIzoYzvDLkY-k2zCwm9BGI': '地域支援ナビ 児童通所系フォーム（回答）',
    '1TsWLmpEdA5xKsrqn71fSN3-QNsvfVuoASG2o3Q_ozck': '地域支援ナビ 相談系フォーム（回答）',
    '1tnZoF7jGB9OIndee8NKTQxka-Rws1TuC9b_M0DbMaPI': '地域支援ナビ 介護系フォーム（回答）',
    '1YEVsnn5AfwW2mNRtVkXbJOsEz64hur8Vc9GUrup0USk': '地域支援ナビ 居場所・交流フォーム（回答）'
  };
  Object.keys(map).forEach(function (id) {
    DriveApp.getFileById(id).setName(map[id]);
    Logger.log('名前を付けました: ' + map[id]);
  });
  Logger.log('完了');
}

var NV_MSG_CLOSED =
  'このフォームは受付を終了しました。登録・変更は、地域支援ナビの登録・更新ページからお願いします。\n' +
  'https://shien-navi.github.io/shien-navi/proto/update.html';

function nvCloseLegacyForms() {
  var targets = [
    ['旧フォーム3（就労系自己登録）', '1HfUMiPRCfn0s6de9MPqtPvTDfcKR96XKdkzrtRn6tNM'],
    ['フォーム2（相談支援・受け入れ状況）', '1DL44lolc238QFau36ePEun33lOCE1hbg0WKW6Y3FyKM']
  ];
  targets.forEach(function (t) {
    var form = FormApp.openById(t[1]);
    form.setAcceptingResponses(false);
    Logger.log('受付を停止しました: ' + t[0] + ' / isAcceptingResponses = ' + form.isAcceptingResponses());
    try {
      form.setCustomClosedFormMessage(NV_MSG_CLOSED);
      Logger.log('案内文を設定しました: ' + t[0]);
    } catch (e) {
      Logger.log('案内文の設定に失敗（受付停止は済んでいます）: ' + t[0] + ' / ' + e.message);
    }
  });
  Logger.log('完了');
}

function nvTrashOldHoumon() {
  // 作り直し前の旧・訪問系フォーム（2026-12-31 16:48作成）。現行の訪問系は 18:02 作成のもの。
  var file = DriveApp.getFileById('1bENmlYyy-PhT1QEE9AYn2S3zsuej7f1bBuKYm7_-Z-c');
  file.setTrashed(true);
  Logger.log('ゴミ箱へ移しました: ' + file.getName());
}
