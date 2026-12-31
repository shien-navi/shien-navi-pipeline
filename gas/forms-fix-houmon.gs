/* forms-fix-houmon.gs — 訪問系フォームの「サービス種類」項目の作り直し（第2版）
 * 「地域支援ナビ フォーム管理」プロジェクトの forms-fix-houmon の中身を
 * これで置き換えて、nvFixHoumonTypeItem を実行する。
 *
 * 第1版は moveItem に CheckboxItem を渡して型エラーで止まった。
 * その時点で新しい項目が末尾に追加済みのため、この版はまず重複を消してから作り直す。
 * moveItem / deleteItem には getItemById で取った汎用の Item を渡す（公式リファレンス確認済み）。
 */

var NV_FIX_FORM_ID = '1bENmlYyy-PhT1QEE9AYn2S3zsuej7f1bBuKYm7_-Z-c'; // 訪問系

function nvFixFindTypeItems(form) {
  var found = [];
  form.getItems().forEach(function (it, i) {
    if (it.getType() === FormApp.ItemType.CHECKBOX && it.getTitle() === 'サービス種類') {
      found.push({ item: it, index: i });
    }
  });
  return found;
}

function nvFixHoumonTypeItem() {
  var form = FormApp.openById(NV_FIX_FORM_ID);
  var found = nvFixFindTypeItems(form);
  Logger.log('サービス種類 items: ' + found.length +
    ' indices=' + found.map(function (f) { return f.index; }).join(','));
  if (!found.length) throw new Error('サービス種類が見つかりません');

  // 第1版の失敗で末尾に残った重複を消す（元の位置にあるものを残す）
  if (found.length > 1) {
    var stray = found[found.length - 1];
    form.deleteItem(stray.item);
    Logger.log('重複した項目（index ' + stray.index + '）を削除しました');
    found = nvFixFindTypeItems(form);
  }

  var oldGeneric = found[0].item;
  var idx = found[0].index;
  var oldCb = oldGeneric.asCheckboxItem();
  var values = oldCb.getChoices().map(function (c) { return c.getValue(); });
  Logger.log('old: index=' + idx + ' choices=' + JSON.stringify(values));

  var nu = form.addCheckboxItem();
  nu.setTitle(oldCb.getTitle());
  if (oldCb.getHelpText()) nu.setHelpText(oldCb.getHelpText());
  nu.setChoiceValues(values);
  nu.showOtherOption(oldCb.hasOtherOption());
  nu.setRequired(oldCb.isRequired());

  var nuGeneric = form.getItemById(nu.getId());
  form.moveItem(nuGeneric, idx);
  form.deleteItem(oldGeneric);
  Logger.log('new item moved to index=' + idx + ', old deleted');

  var after = nvFixFindTypeItems(form);
  Logger.log('after: items=' + after.length + ' index=' +
    (after.length ? after[0].index : -1));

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
    Logger.log('フォーム定義.json updated: bytes=' + back.length +
      ' containsNewEntry=' + (back.indexOf(newEntry) !== -1));
    done = true;
  }
  if (!done) Logger.log('フォーム定義.json が Drive に見つかりませんでした');
}
