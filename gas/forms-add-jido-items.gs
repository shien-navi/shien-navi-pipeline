/* forms-add-jido-items.gs — 児童通所系フォームへ、フォーム1（障害児通所支援専用）統合に伴う3項目を追加する
 * 「地域支援ナビ フォーム管理」プロジェクトに追加し、nvAddJidoItems を1回実行する。
 * 追加する項目（フォーム1にあって児童通所系フォームに無かったもの）：
 *   医療的ケア／重症心身障害児への対応／車いす対応
 * 追加位置は「補足」の直前。実行後は forms-rebuild-json.gs の再生成で フォーム定義.json を更新すること。
 */

var NV_JIDO_FORM_ID = '13qU-rMz7U5YtfvkkwL9wuzA-f6V9JV36PnrZ6nqw03A';

function nvAddJidoItems() {
  var form = FormApp.openById(NV_JIDO_FORM_ID);
  var titles = form.getItems().map(function (it) { return it.getTitle(); });

  var adds = [
    { title: '医療的ケア', choices: ['対応できる', '相談に応じる', '対応できない'] },
    { title: '重症心身障害児への対応', choices: ['対応できる', '相談に応じる', '対応できない'] },
    { title: '車いす対応', choices: ['ある', 'ない'] }
  ];

  var added = [];
  adds.forEach(function (a) {
    if (titles.indexOf(a.title) >= 0) {
      Logger.log('既にあります（スキップ）: ' + a.title);
      return;
    }
    var item = form.addMultipleChoiceItem();
    item.setTitle(a.title).setChoiceValues(a.choices).setRequired(false);
    added.push(item);
    Logger.log('追加しました: ' + a.title);
  });

  // 「補足」の直前へ移動する（補足は系別パートの末尾に置く決まり）
  if (added.length) {
    var items = form.getItems();
    var hosokuIdx = -1;
    for (var i = 0; i < items.length; i++) {
      if (items[i].getTitle() === '補足') { hosokuIdx = i; break; }
    }
    if (hosokuIdx >= 0) {
      var pos = hosokuIdx;
      added.forEach(function (item) {
        form.moveItem(item, pos);
        pos++;
      });
      Logger.log('「補足」の直前へ移動しました');
    } else {
      Logger.log('「補足」が見つからないため、末尾のままにしました');
    }
  }
  Logger.log('完了。フォーム項目数: ' + form.getItems().length);
}
