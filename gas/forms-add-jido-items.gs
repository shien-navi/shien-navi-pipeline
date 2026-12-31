/* forms-add-jido-items.gs — 児童通所系フォームへ、フォーム1（障害児通所支援専用）統合に伴う3項目を追加し、「補足」の直前へ並べる
 * 「地域支援ナビ フォーム管理」プロジェクトに追加し、nvAddJidoItems を1回実行する。
 * 追加済みの項目はスキップするので、並び替えだけのために再実行してもよい。
 * moveItem には型付き項目でなく getItems() の汎用 Item を渡すこと（シグネチャ不一致で例外になる）。
 * 実行後は forms-rebuild-json.gs の再生成で フォーム定義.json を更新すること。
 */

var NV_JIDO_FORM_ID = '13qU-rMz7U5YtfvkkwL9wuzA-f6V9JV36PnrZ6nqw03A';

function nvAddJidoItems() {
  var form = FormApp.openById(NV_JIDO_FORM_ID);
  var adds = [
    { title: '医療的ケア', choices: ['対応できる', '相談に応じる', '対応できない'] },
    { title: '重症心身障害児への対応', choices: ['対応できる', '相談に応じる', '対応できない'] },
    { title: '車いす対応', choices: ['ある', 'ない'] }
  ];

  // 1) 無い項目だけ追加する
  var titles = form.getItems().map(function (it) { return it.getTitle(); });
  adds.forEach(function (a) {
    if (titles.indexOf(a.title) >= 0) {
      Logger.log('既にあります（スキップ）: ' + a.title);
      return;
    }
    var item = form.addMultipleChoiceItem();
    item.setTitle(a.title).setChoiceValues(a.choices).setRequired(false);
    Logger.log('追加しました: ' + a.title);
  });

  // 2) 「補足」の直前へ、順番どおりに並べる（毎回 getItems() で取り直す）
  adds.forEach(function (a) {
    var items = form.getItems();
    var target = null, targetIdx = -1, hosokuIdx = -1;
    for (var i = 0; i < items.length; i++) {
      if (items[i].getTitle() === a.title) { target = items[i]; targetIdx = i; }
      if (items[i].getTitle() === '補足') { hosokuIdx = i; }
    }
    if (!target || hosokuIdx < 0) { Logger.log('並べ替え対象が見つかりません: ' + a.title); return; }
    if (targetIdx === hosokuIdx - 1) { Logger.log('既に所定の位置です: ' + a.title); return; }
    var dest = targetIdx < hosokuIdx ? hosokuIdx - 1 : hosokuIdx;
    form.moveItem(target, dest);
    Logger.log('移動しました: ' + a.title + ' → 「補足」の直前');
  });

  var names = form.getItems().map(function (it) { return it.getTitle(); });
  var h = names.indexOf('補足');
  Logger.log('補足の前後: ' + names.slice(Math.max(0, h - 3), h + 1).join(' ／ '));
  Logger.log('完了。フォーム項目数: ' + names.length);
}

/* 任意：回答スプレッドシート8本の名前を付け直す（作成時にタイトルが空だったため、Drive上は全て「（回答）」になっている）
 * nvRenameResponseSheets を1回実行すると、系が分かる名前に変わる。 */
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
