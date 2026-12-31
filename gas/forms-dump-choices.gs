/* forms-dump-choices.gs — サービス種類の選択肢の実物を出す（診断用）
 * 「地域支援ナビ フォーム管理」プロジェクトに追加して nvDumpChoices を実行する。
 * 訪問系フォームの「居宅介護」だけ事前入力が効かない原因の切り分け。
 * フォーム自体は変更しない（読むだけ）。
 */

var NV_DUMP_TARGETS = [
  { key: 'houmon', id: '1bENmlYyy-PhT1QEE9AYn2S3zsuej7f1bBuKYm7_-Z-c' },
  { key: 'shuro', id: '13jUex3UUSAWbF1DVCKrqcq3FWANjgfNJ07MZ1oZNqqg' }
];

function nvDumpChoices() {
  NV_DUMP_TARGETS.forEach(function (t) {
    var form = FormApp.openById(t.id);
    var items = form.getItems(FormApp.ItemType.CHECKBOX);
    items.forEach(function (item) {
      if (item.getTitle() !== 'サービス種類') return;
      var cb = item.asCheckboxItem();
      var choices = cb.getChoices();
      Logger.log('=== ' + t.key + ' サービス種類: ' + choices.length + ' choices, hasOther=' + cb.hasOtherOption());
      choices.forEach(function (choice, i) {
        var v = choice.getValue();
        var codes = [];
        for (var j = 0; j < v.length; j++) codes.push(v.charCodeAt(j).toString(16));
        Logger.log('  [' + i + '] value=' + JSON.stringify(v) + ' len=' + v.length + ' codes=' + codes.join(' '));
        // Google自身が作る事前入力URL（この選択肢だけを入れた応答）
        var resp = form.createResponse();
        var ir = cb.createResponse([v]);
        resp.withItemResponse(ir);
        var url = resp.toPrefilledUrl();
        var q = url.substring(url.indexOf('?') + 1);
        Logger.log('      google prefill: ' + q);
      });
    });
  });
}
