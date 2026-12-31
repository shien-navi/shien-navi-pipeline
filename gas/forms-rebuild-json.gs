/**
 * フォーム定義.json の再生成（2026-12-31）
 *
 * createAllForms() の実行で8フォームは作成できたが、フォーム定義.json が
 * 0バイトで保存されたため、既存フォームから定義を作り直す。
 * 対象フォームは Drive で確認した ID で固定する（同名の失敗分と混同しないため）。
 *
 * 使い方：同じプロジェクト（地域支援ナビ フォーム管理）にファイルを追加し、
 * rebuildFormDefinitions() を実行する。最後に書き込んだバイト数がログに出る。
 */

var REBUILD_TARGETS = [
  ['shuro', '13jUex3UUSAWbF1DVCKrqcq3FWANjgfNJ07MZ1oZNqqg'],
  ['nicchu', '1nXQq_96N-hv38AdtB39ZSmzQ2jQ5jaV9uvJwitzwbYk'],
  ['houmon', '1bENmlYyy-PhT1QEE9AYn2S3zsuej7f1bBuKYm7_-Z-c'],
  ['kyoju', '1uFT-CIhtsgMDhxIgzE2whTldjtlIjIYvkxTXEKKBSRg'],
  ['jido', '13qU-rMz7U5YtfvkkwL9wuzA-f6V9JV36PnrZ6nqw03A'],
  ['soudan', '1Q9521sVHHWlKZ0kCvwFmMFq1bOejBP8ZlZoIVBWLhJM'],
  ['kaigo', '1NBcThNqnnBgjL2O0LJwCxARrVbYIElEatZKgiLvgSxo'],
  ['ibasho', '1Bt9JwuhWzW6nP1LJ-qQoFd-zL1hS7PMZr9WUojd1DQ8']
];

function rebuildEntryMap(form) {
  var items = form.getItems();
  var resp = form.createResponse();
  var answerable = [];
  items.forEach(function (it) {
    var t = it.getType();
    try {
      if (t === FormApp.ItemType.TEXT) {
        resp.withItemResponse(it.asTextItem().createResponse('x'));
        answerable.push(it.getTitle());
      } else if (t === FormApp.ItemType.PARAGRAPH_TEXT) {
        resp.withItemResponse(it.asParagraphTextItem().createResponse('x'));
        answerable.push(it.getTitle());
      } else if (t === FormApp.ItemType.MULTIPLE_CHOICE) {
        var mc = it.asMultipleChoiceItem();
        resp.withItemResponse(mc.createResponse(mc.getChoices()[0].getValue()));
        answerable.push(it.getTitle());
      } else if (t === FormApp.ItemType.CHECKBOX) {
        var cb = it.asCheckboxItem();
        resp.withItemResponse(cb.createResponse([cb.getChoices()[0].getValue()]));
        answerable.push(it.getTitle());
      }
    } catch (e) { /* その他入力欄など、対応表に載らない項目は飛ばす */ }
  });
  var url = resp.toPrefilledUrl();
  var ids = [];
  var re = /entry\.(\d+)=/g, m;
  while ((m = re.exec(url)) !== null) ids.push(m[1]);
  var pairs = [];
  for (var i = 0; i < answerable.length && i < ids.length; i++) {
    pairs.push({ title: answerable[i], entry: ids[i] });
  }
  return pairs;
}

function rebuildFormDefinitions() {
  var result = { created: new Date().toISOString(), rebuilt: true, forms: [] };
  REBUILD_TARGETS.forEach(function (pair) {
    var form = FormApp.openById(pair[1]);
    var info = {
      key: pair[0], title: form.getTitle(), formId: form.getId(),
      publishedUrl: form.getPublishedUrl(), editUrl: form.getEditUrl(),
      responsesSpreadsheetUrl: '', items: rebuildEntryMap(form)
    };
    var destId = form.getDestinationId();
    if (destId) {
      try { info.responsesSpreadsheetUrl = SpreadsheetApp.openById(destId).getUrl(); } catch (e) {}
    }
    result.forms.push(info);
    Logger.log(pair[0] + ' : ' + info.publishedUrl + ' / items ' + info.items.length);
  });
  var json = JSON.stringify(result, null, 2);
  var old = DriveApp.getFilesByName('フォーム定義.json');
  while (old.hasNext()) old.next().setTrashed(true);
  var blob = Utilities.newBlob(json, 'application/json', 'フォーム定義.json');
  var file = DriveApp.createFile(blob);
  Logger.log('フォーム定義.json を保存しました: ' + file.getSize() + ' bytes');
}
