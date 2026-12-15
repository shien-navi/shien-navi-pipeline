/**
 * 自動化ログ：各処理の実行記録を事業所マスタの「自動化ログ」シートへ残す。
 * 配置先: gas/automationLog.gs（Apps Script プロジェクトに追加する）
 *
 * 使い方：各処理（取得・統合・出力）の終了時に logAutomationRun_ を呼ぶ。
 *   logAutomationRun_("exporter", "OK", facilitiesCount + "件");
 * 記録先シートが無ければ自動で作る。列: 日時 / 処理名 / 結果 / 詳細
 * このシートは Sheets 連携経由でミラからも読み取りでき、実行の有無を共有で確認できる。
 */

function logAutomationRun_(processName, result, detail) {
  try {
    // マスタのIDはスクリプトプロパティ MASTER_SS_ID を優先し、無ければ統合処理と同じ固定IDを使う
    var masterId = PropertiesService.getScriptProperties().getProperty("MASTER_SS_ID")
      || "1ko076IefHiF1Gw8IDWp2c-SdbI7sUOR6ZqIQt-tuNeA";
    var ss = SpreadsheetApp.openById(masterId);
    var sheet = ss.getSheetByName("自動化ログ");
    if (!sheet) {
      sheet = ss.insertSheet("自動化ログ");
      sheet.appendRow(["日時", "処理名", "結果", "詳細"]);
    }
    var now = Utilities.formatDate(new Date(), "Asia/Tokyo", "yyyy-MM-dd HH:mm:ss");
    sheet.appendRow([now, processName, result, detail || ""]);
  } catch (e) {
    // ログ書き込みの失敗で本処理を止めない
    Logger.log("自動化ログの書き込みに失敗: " + e);
  }
}
