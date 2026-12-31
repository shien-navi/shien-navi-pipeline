/* forms-recreate-houmon.gs — 訪問系フォームを丸ごと作り直す
 * 「地域支援ナビ フォーム管理」プロジェクトに追加して nvRecreateHoumon を実行する。
 * 既存の forms-create.gs の部品（nvBuildHoumon / nvEntryMap）をそのまま使う。
 *
 * 理由：訪問系フォームの「居宅介護」だけ事前入力が効かない。項目の作り直し・
 * entry の取り直し・URL形式の是正でも直らなかったため、フォーム自体を作り直す。
 * 新しいフォームと回答シートを作り、Drive の フォーム定義.json の houmon を差し替える。
 * 古いフォームは消さない（確認後に手で削除する）。
 */

function nvRecreateHoumon() {
  var form = nvBuildHoumon();
  var ss = SpreadsheetApp.create('（回答）' + form.getTitle());
  form.setDestination(FormApp.DestinationType.SPREADSHEET, ss.getId());
  var info = {
    key: 'houmon', title: form.getTitle(), formId: form.getId(),
    publishedUrl: form.getPublishedUrl(), editUrl: form.getEditUrl(),
    responsesSpreadsheetUrl: ss.getUrl(), items: nvEntryMap(form)
  };
  info.items.forEach(function (it) {
    if (it.title === 'サービス種類') Logger.log('new サービス種類 entry: ' + it.entry);
  });
  Logger.log('new form publishedUrl: ' + info.publishedUrl);
  Logger.log('new formId: ' + info.formId);

  var files = DriveApp.getFilesByName('フォーム定義.json');
  var done = false;
  while (files.hasNext()) {
    var f = files.next();
    if (f.isTrashed()) continue;
    var def = JSON.parse(f.getBlob().getDataAsString('UTF-8'));
    def.forms = def.forms.map(function (fm) { return fm.key === 'houmon' ? info : fm; });
    f.setContent(JSON.stringify(def, null, 1));
    var back = f.getBlob().getDataAsString('UTF-8');
    Logger.log('フォーム定義.json updated: bytes=' + back.length +
      ' containsNewForm=' + (back.indexOf(info.formId) !== -1));
    done = true;
  }
  if (!done) throw new Error('フォーム定義.json が Drive に見つかりません');
}
