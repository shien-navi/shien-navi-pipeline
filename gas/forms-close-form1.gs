/* forms-close-form1.gs — フォーム1（障害児通所支援専用）の受付を停止し、終了メッセージを設定する
 * 「地域支援ナビ フォーム管理」プロジェクトに追加し、nvCloseForm1 を1回実行する。
 * 児童通所系フォームへの統合（2026-12-31決定）に伴う閉鎖。
 */

var NV_FORM1_ID = '1jEiO6JNA2pp5gUyBTcDnixLv9oDEdMcDTcJD-PdQ7hA';

function nvCloseForm1() {
  var form = FormApp.openById(NV_FORM1_ID);
  form.setCustomClosedFormMessage(
    'このフォームは受付を終了しました。登録・変更は、地域支援ナビの登録・更新ページからお願いします。\n' +
    'https://shien-navi.github.io/shien-navi/proto/update.html'
  );
  form.setAcceptingResponses(false);
  Logger.log('受付を停止しました。isAcceptingResponses = ' + form.isAcceptingResponses());
}
