/* forms-fix-houmon.gs — 訪問系フォームの「サービス種類」項目の作り直し
 * 「地域支援ナビ フォーム管理」プロジェクトに追加して nvFixHoumonTypeItem を実行する。
 *
 * 症状：訪問系フォームだけ、「居宅介護」という値の事前入力が効かない
 * （他の値は単独・複合とも正常。就労系など他フォームは正常。
 *   選択肢の文字列・Google生成の事前入力URL・内部データは全て正常だったため、
 *   項目の内部状態の異常と判断し、項目を作り直して新しい entry ID にする）
 *
 * 処理：同じタイトル・説明・選択肢・必須・その他のまま項目を新規作成し、
 * 元の位置へ移動してから元の項目を削除する。あわせて Drive の
 * フォーム定義.json の訪問系「サービス種類」の entry を新しい値に書き換える。
 * 回答用スプレッドシートには新しい列が増え、古い列は残る（回答はまだ無い前提）。
 */

var NV_FIX_FORM_ID = '1bENmlYyy-PhT1QEE9AYn2S3zsuej7f1bBuKYm7_-Z-c'; // 訪問系

function nvFixHoumonTypeItem() {
  var form = FormApp.openById(NV_FIX_FORM_ID);
  var items = form.getItems(FormApp.ItemType.CHECKBOX);
  var old = null;
  items.forEach(function (it) { if (it.getTitle() === 'サービス種類') old = it; });
  if (!old) throw new Error('サービス種類（チェックボックス）が見つかりません');
  var oldCb = old.asCheckboxItem();
  var all = form.getItems();
  var idx = -1;
  all.forEach(function (it, i) { if (it.getId() === old.getId()) idx = i; });
  var values = oldCb.getChoices().map(function (c) { return c.getValue(); });
  Logger.log('old: index=' + idx + ' choices=' + JSON.stringify(values) +
    ' required=' + oldCb.isRequired() + ' hasOther=' + oldCb.hasOtherOption());

  var nu = form.addCheckboxItem();
  nu.setTitle(oldCb.getTitle());
  if (oldCb.getHelpText()) nu.setHelpText(oldCb.getHelpText());
  nu.setChoiceValues(values);
  nu.showOtherOption(oldCb.hasOtherOption());
  nu.setRequired(oldCb.isRequired());
  form.moveItem(nu, idx);
  form.deleteItem(old);
  Logger.log('new item id=' + nu.getId() + ' moved to index=' + idx + ', old deleted');

  // 新しい entry ID を取得（1つ目の選択肢で事前入力URLを作る）
  var resp = form.createResponse();
  resp.withItemResponse(nu.createResponse([values[0]]));
  var url = resp.toPrefilledUrl();
  var m = url.match(/entry\.(\d+)=/);
  if (!m) throw new Error('新しい entry ID が取得できません: ' + url);
  var newEntry = m[1];
  Logger.log('new entry for サービス種類: ' + newEntry);

  // Drive の フォーム定義.json を書き換える
  var files = DriveApp.getFilesByName('フォーム定義.json');
  var done = false;
  while (files.hasNext()) {
    var f = files.next();
    if (f.isTrashed()) continue;
    var def = JSON.parse(f.getBlob().getDataAsString('UTF-8'));
    def.forms.forEach(function (fm) {
      if (fm.key !== 'houmon') return;
      fm.items.forEach(function (it) {
        if (it.title === 'サービス種類') {
          Logger.log('json entry: ' + it.entry + ' -> ' + newEntry);
          it.entry = newEntry;
        }
      });
    });
    var text = JSON.stringify(def, null, 1);
    f.setContent(text);
    var back = f.getBlob().getDataAsString('UTF-8');
    Logger.log('フォーム定義.json updated: ' + f.getId() + ' bytes=' + back.length +
      ' containsNewEntry=' + (back.indexOf(newEntry) !== -1));
    done = true;
  }
  if (!done) Logger.log('フォーム定義.json が Drive に見つかりませんでした（repo 側だけ直してください）');
}
