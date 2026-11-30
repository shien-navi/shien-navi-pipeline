# 支援ナビ（shien-navi）全体設計・データフロー・開発ロードマップ

* **最終更新日**: 2026-11-30
* **運用・開発アカウント**: `rresourcenavi@gmail.com`
* **対象リポジトリ**:
  * フロントエンド・配信: `https://github.com/shien-navi/shien-navi`
  * データパイプライン（GAS / 集計・出力）: `https://github.com/shien-navi/shien-navi-pipeline`
* **対象スプレッドシート（テスト用事業所マスタ）**: `1ko076IefHiF1Gw8IDWp2c-SdbI7sUOR6ZqIQt-tuNeA`

---

## 1. プロジェクトの目的と基本方針

1. **利用者視点の最優先（モバイルファースト＋PCレスポンシブ）**
   * スマホ利用者が片手で直感的に探せるUI（1画面1カード表示、ボトムシート絞り込み、ワンタップ電話・Googleマップ・ストリートビュー・LINE共有・お気に入り・マイマップKML取込）を核とし、PC閲覧時にも見やすいレスポンシブ表示を両立する。
2. **段階的なエリア・領域拡張**
   * **第1期（現在）**: 神戸市須磨区・長田区の児童通所支援サービス（65件）で実データ結合・運用フローを確立。須磨区自立支援協議会等との連携・確認を進める。
   * **第2期以降**: 神戸市内他区・市外へのエリア拡大、および障害福祉全般・介護保険・高齢福祉・児童福祉・地域医療・生活支援への分野拡張。
3. **配布・公開チャネル**
   * 一般ユーザー向け窓口として Google サイトへの組み込み（方式A）および GitHub Pages 配信を行い、将来的な PWA 化および Google Play 配布（TWA）を見据える。

---

## 2. 現在の到達点（2026-11-30時点）

### 2.1 フロントエンド（`shien-navi`）
* 旧試作ファイル群（8件：`admin.html` / `final.html` / `index.html` / `v4-2.html` / `v5.html` / `facilities.csv` / `facilities.json` / `tags.json`）を `archive/` へ退避済み。
* 新プロトタイプ5ファイルを `proto/` 配下へ配置済み：
  * `proto/index.html`
  * `proto/styles.css`
  * `proto/app.js`
  * `proto/data/config.json`
  * `proto/data/facilities.json`
* GitHub Pages（`main` ブランチのルート配信）から新プロトタイプ（`/proto/`）への導線接続・スマホ実機での表示確認を完了。

### 2.2 データパイプライン（`shien-navi-pipeline` / Google Apps Script）
* 実シート「事業所マスタ（A列 `resource_id` 〜 W列 `経度`、65件）」の列構成に合わせて `exporter.gs` を更新済み。
* Google ドライブ直下への `facilities.json`（65件・スキップ0件）出力と、`proto/data/facilities.json` への結合・表示確認を完了。
* 実装済みの主なデータ整形・保護機能：
  * 電話番号の先頭ゼロ落ち防止およびハイフン整形（例：`787913570` → `078-791-3570`）。
  * `wam_url` から検索画面URL（`COP000100E12.do`）を除外し、詳細画面URL（`COP020100E00.do`）のみ採用。
  * `統合タグ` と `抽出タグメモ` の統合および重複排除。
  * 緯度経度未設定時の住所検索フォールバックURL生成（座標設定時は座標リンク・ストリートビューURLを自動生成）。

---

## 3. 全体データ取得・連結アーキテクチャ

### 3.1 全体データフロー図

```mermaid
flowchart TD
    subgraph Sources["1. 情報ソース（取得元）"]
        OPEN["全国・都道府県オープンデータCSV<br/>（WAM障害福祉 / 介護保険 / 高齢福祉等・半期更新）"]
        WAM["WAM NET 詳細・検索画面<br/>（事業所詳細・人員・サービス・運営情報）"]
        SURVEY["独自調査・手入力・協議会情報<br/>（送迎・車いす・在籍指導員・メッセージ・タグ）"]
        MYMAP["緯度経度・Google マイマップ / KML<br/>（位置座標・ピン情報）"]
    end

    subgraph Pipeline["2. パイプライン層（shien-navi-pipeline / Drive / Sheets）"]
        OPEN -->|"原本保管＋必要範囲抽出"| DB_POOL["母集団DB（Drive原本 ＋ 領域/都道府県別シート）"]
        WAM --> WAM_CONN["wamConnector.gs<br/>（詳細遷移・抽出・正規化）"]
        WAM_CONN --> WAM_RAW["WAM_RAW（生データ）"]
        WAM_CONN --> WAM_SYNC["WAM同期管理（ステータス・更新日・重複/未紐づけ）"]

        DB_POOL --> MATCH{"照合・連結エンジン<br/>主キー: facility_no<br/>補助照合: 名称・住所・電話<br/>不変ID: resource_id"}
        WAM_CONN --> MATCH
        SURVEY --> MASTER["事業所マスタ<br/>（独自調査・手入力列を保護）"]
        MYMAP --> MASTER
        MATCH -->|"マスタ保護ルール ＋<br/>優先更新ルール適用"| MASTER

        MASTER --> EXPORTER["exporter.gs<br/>（ゼロ落ち防止・詳細URL選別・<br/>スキーマ整形・タグ重複除去）"]
        EXPORTER --> JSON_OUT["facilities.json（Drive出力）"]
    end

    subgraph Delivery["3. 配信・フロントエンド（shien-navi）"]
        JSON_OUT -->|"ステージング確認 →<br/>週次管理者承認 → 本番反映"| REPO["shien-navi リポジトリ<br/>（proto/data/facilities.json 等）"]
        REPO --> PAGES["GitHub Pages / Googleサイト埋め込み<br/>（スマホ1カード・ボトムシート / PC比較表示）"]
        MYMAP -.->|"利用者側 KML取込・地図/SV連携"| PAGES
    end
```

### 3.2 全国・複数領域オープンデータの保管と活用方針
* **基本方針**: オープンデータは全国または都道府県単位（WAM NET障害福祉オープンデータ：毎年3月末・9月末時点の半期CSV、および介護保険・高齢福祉等の公的データ）で公開されるため、**「広く母集団DBとして保管し、配信用マスタには対象エリア・対象領域を段階的に切り出して独自調査を重ねる」**構成を採用する。
* **3層保管モデル**:
  1. **母集団DB層（Google ドライブ原本 ＋ 分割取込シート）**: ダウンロードした原本CSVは加工せず時点名付きでドライブに保管し、スプレッドシート上限を避けるため都道府県・制度区分ごとに分割して参照・突合用とする。
  2. **照合・同期管理層（`WAM同期管理` / `WAM_RAW`）**: `facility_no`（事業所番号・指定番号）を主キーに、母集団DBと既存マスタの対応状態・未紐づけ・同一番号複数拠点の仕分けを管理する。
  3. **配信統合マスタ層（`事業所マスタ` → `facilities.json`）**: 公開対象行に絞り、独自調査項目（送迎・車いす対応・在籍指導員・メッセージ・タグ）と位置情報（緯度経度・マイマップ由来）を連結したうえで `exporter.gs` から出力する。

### 3.3 配信用 `facilities.json` 確定スキーマ
* **`meta`**: `schema_version`, `exported_at`, `area`, `status`, `total_count`, `skipped_count`, `primary_key`（`"facility_no"`）
* **`facilities[]` 各要素**:
  * `resource_id`: 不変のシステム識別子（例：`facility_000001`）
  * `resource_type`: リソース種別（例：`facility`）
  * `facility_no` / `corporation_no`: 事業所番号・法人番号（文字列保持）
  * `name` / `category` / `service_type` / `ward` / `address` / `phone`
  * `quick_info`: `{ transport, wheelchair, staff }`
  * `message`: 特徴・現場メッセージ
  * `tags`: 統合・重複除去済みタグ配列
  * `geo`: `{ lat, lng, source, map_url, street_view_url }`
  * `official`: `{ wam_no, corporation_no, wam_url, last_fetch, last_update }`
  * `source_flags`: `{ source, status, wam, manual_survey, mymap, master_no, master_row }`

---

## 4. リポジトリ別の役割と進め方

### 4.1 `shien-navi-pipeline`（データ取得・照合・JSON生成側）
* **役割**: 外部データ（WAM NET・オープンデータCSV・位置情報）の取得、`事業所マスタ` との安全な連結、品質チェック、配信用 `facilities.json` の生成と検証を担う。
* **進め方**:
  1. **スクリプトとドキュメントの整理**: `wamConnector.gs`、`exporter.gs`、およびオープンデータ取込用スクリプトを `shien-navi-pipeline` でバージョン管理し、設定値（スプレッドシートID・フォルダID）とロジックを分離する。
  2. **データ品質・未紐づけ／重複ルールの仕上げ（最優先）**:
     * 残存未紐づけ行の精査と `facility_no` 補完（例：`すくはぐ長田` 等）。
     * 同一 `facility_no` で複数拠点・複数サービスが存在する行（例：`レプタⅡ` と `レプタチャット`、`ウィズ・ユー妙法寺セカンド` と `ウィズ・ユー妙法寺ロード`）の照合・保護ルールの固定。
     * `wam_url` の詳細URL取得精度の向上（検索URL混入防止の徹底）および `WAM同期管理` シートの整理。
     * 緯度経度（V・W列）へのマイマップ座標一括反映。
  3. **全国・複数領域オープンデータ取込基盤の整備**:
     * 半期CSV（3月末・9月末時点）や介護・高齢福祉データのドライブ保管ルールと、対象区・対象サービス抽出ロジックの実装。
  4. **自動検証・差分チェックの組み込み**:
     * `exporter.gs` 実行時に件数急減・電話番号異常・必須項目欠落を検知するバリデーションログを出力する。

### 4.2 `shien-navi`（フロントエンド・配信・PWA/TWA側）
* **役割**: `facilities.json` を読み込み、スマホ・PCユーザーへ快適かつ分かりやすく情報を届けるUI、および公開・配布基盤（GitHub Pages / Googleサイト埋め込み / PWA・TWA）を担う。
* **進め方**:
  1. **プロトタイプから本番構成への昇格**:
     * 現在 `proto/` 配下で検証中のUI（`index.html`, `styles.css`, `app.js`, `data/config.json`, `data/facilities.json`）について、65件実データでの操作性・フィルター挙動・地図／ストリートビューリンク・KML取込の最終調整を行う。
     * 確認完了後、ルート直下へ本番配置（または `proto/` からの正式移行）を行う。
  2. **週次「管理者承認」反映フローの確立**:
     * パイプライン出力JSONをまずステージング（プレビュー環境）へ反映して確認し、管理者承認後に本番の `data/facilities.json` を更新する運用手順を整備する。
  3. **多領域・件数増加へのフロント対応**:
     * 今後、障害福祉全般・介護・高齢福祉・地域医療・生活支援へ広がった際に備え、`category`（領域）切替やエリア拡大に対応できるよう `config.json` とフィルターUIを拡張する。
  4. **PWA化・TWA（Google Play）および公開準備**:
     * `manifest.json`、Service Worker（オフラインキャッシュ）、`.well-known/assetlinks.json` を整備し、Googleサイト埋め込みおよび Google Play 配布（TWA）へつなげる。

---

## 5. 全体の実行ロードマップ（優先順位順）

1. **フェーズ1（最優先）：現行65件のデータ品質と連結ルールの仕上げ**
   * `shien-navi-pipeline` 側で未紐づけ精査・同一番号複数行の保護・`wam_url` 詳細URL化・緯度経度反映を完了させ、マスタ更新の安全性を確定する。
2. **フェーズ2：週次「管理者承認」フローと公開・PWA/TWA基盤の構築**
   * 定期実行 → ステージング確認 → 管理者承認 → `shien-navi` 本番反映の運用サイクルを確立し、PWA/TWA対応と関係者協議（公開範囲・表現・免責事項の確認）を進める。
3. **フェーズ3：全国・複数領域オープンデータDBの構築とエリア・分野拡張**
   * 全国・都道府県単位の障害福祉・介護保険・高齢福祉オープンデータDBを構築し、神戸市内他区・市外および他福祉・医療・生活支援領域へ段階的に展開する。