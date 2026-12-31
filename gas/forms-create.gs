/**
 * 地域支援ナビ 事業所フォーム一括作成スクリプト（2026-12-31）
 *
 * 設計の正：shien-navi repo docs/フォーム文案-系別7本と共通セクション-2026-12-31.md（第8版・決定版）
 * 実文の正：同 docs/フォーム実文案-2026-12-31.md
 *
 * 使い方：
 *   1. rresourcenavi@gmail.com のアカウントで新しい Apps Script プロジェクトを作り、このファイルの内容を貼る。
 *   2. createAllForms() を実行する（Drive・フォーム作成の承認が要る）。
 *   3. 8フォームと回答用スプレッドシートが作られ、Drive に「フォーム定義.json」が保存される。
 *      ログにも公開URLの一覧が出る。
 *
 * フォーム内の並び：同意 → 基本情報 → 現在の掲載内容の確認 → 系別の質問 → 紹介文 → 自由記入欄。
 * 事前入力（番号起点のプリフィル）は、フォーム定義.json の entry 対応表を使って別途組み立てる。
 *
 * 注意：このプロジェクトには受付通知のコード.gs が同居する。Apps Script はプロジェクト内の
 * 全ファイルで名前空間を共有するため、関数・変数名には nv の接頭辞を付けて衝突を避けている。
 */

var NV_WARDS = ['東灘区', '灘区', '中央区', '兵庫区', '北区', '長田区', '須磨区', '垂水区', '西区', '市外'];
var NV_CONFIRM_MSG = 'ありがとうございました。確認のうえ、事業所カードに反映します。確認のため連絡する場合があります。';
var NV_COMMON_DESC = '地域支援ナビの掲載内容の、登録・変更用フォームです。\n変更・定期更新の方は、現在の掲載内容が入力された状態で開きます。違うところだけ直してください。\n内容は、確認のうえ事業所カードに反映します。運営者・個人情報の扱いは、運営者情報のページをご覧ください。';

// ---------- 部品 ----------
function nvRadio(form, title, choices, required, help) {
  var it = form.addMultipleChoiceItem().setTitle(title).setChoiceValues(choices).setRequired(!!required);
  if (help) it.setHelpText(help);
  return it;
}
function nvCheck(form, title, choices, required, help, other) {
  var it = form.addCheckboxItem().setTitle(title).setChoiceValues(choices).setRequired(!!required);
  if (other) it.showOtherOption(true);
  if (help) it.setHelpText(help);
  return it;
}
function nvText(form, title, required, help) {
  var it = form.addTextItem().setTitle(title).setRequired(!!required);
  if (help) it.setHelpText(help);
  return it;
}
function nvPara(form, title, help) {
  var it = form.addParagraphTextItem().setTitle(title).setRequired(false);
  if (help) it.setHelpText(help);
  return it;
}
function nvPage(form, title, help) {
  var it = form.addPageBreakItem().setTitle(title);
  if (help) it.setHelpText(help);
  return it;
}

// ---------- 共通パート ----------
function nvAddCommon(form, cfg) {
  nvRadio(form, '記入内容（連絡先を除く）を、事業所カードに掲載することに同意します', ['同意します'], true,
    '※連絡先は掲載しません。確認の連絡のみに使い、6か月で削除します');

  nvPage(form, '基本情報');
  nvRadio(form, '申請の種類', ['新規登録', '掲載内容の変更', '定期更新'], true);
  var no = nvText(form, '事業所番号（10桁）', true, '公表資料の10桁の番号。分からない場合は、自由記入欄にその旨を書いてください');
  no.setValidation(FormApp.createTextValidation()
    .setHelpText('10桁の数字で入力してください')
    .requireTextMatchesPattern('^[0-9]{10}$').build());
  nvText(form, '事業所名', true);
  nvCheck(form, 'サービス種類', cfg.types, true, '運営している種別は全て', true);
  nvText(form, '担当者名', true, '掲載しません');
  var mail = nvText(form, '担当者のメールアドレス', true, '掲載しません。種別ごとに担当が違う場合は、分けて送ってください');
  mail.setValidation(FormApp.createTextValidation().requireTextIsEmail().build());

  nvPage(form, '現在の掲載内容の確認', '現在の掲載内容です。違うところだけ直してください。');
  if (cfg.hours) {
    nvText(form, '開いている時間（平日）', false, '例：9:00–17:30。休みの日は「休み」');
    nvText(form, '開いている時間（土曜）', false, '例：9:00–17:30。休みの日は「休み」');
    nvText(form, '開いている時間（日曜・祝日）', false, '例：9:00–17:30。休みの日は「休み」');
  }
  if (cfg.sougei) {
    nvRadio(form, '送迎', ['あり', 'なし'], false);
    nvCheck(form, '送迎のエリア', NV_WARDS, false, '送迎「あり」の場合');
  }
  nvRadio(form, cfg.ukeire.q, cfg.ukeire.choices, false, 'そのまま送っても、更新日が新しくなります');
  if (cfg.ukeire.num) nvText(form, cfg.ukeire.num, false);
}

function nvAddCommonTail(form) {
  nvPage(form, '紹介文');
  nvPara(form, '紹介文', '確認のうえ反映します。例）「○○（地域）で、○○の方の○○をしています。見学は随時受け付けています。」3〜5文で');
  nvPage(form, '自由記入欄');
  nvPara(form, '自由記入欄（質問・連絡など）', '原則、返信します');
}

function nvNewForm(title, desc) {
  var form = FormApp.create(title);
  form.setDescription(desc);
  form.setConfirmationMessage(NV_CONFIRM_MSG);
  form.setCollectEmail(false);
  return form;
}

// ---------- 系別 ----------
function nvBuildShuro() {
  var form = nvNewForm('地域支援ナビ 掲載情報の登録・変更フォーム（就労系）', NV_COMMON_DESC);
  nvAddCommon(form, {
    types: ['就労移行支援', '就労継続支援A型', '就労継続支援B型', '就労定着支援'],
    hours: true, sougei: true,
    ukeire: { q: '募集状況', choices: ['募集中', '若干名のみ', '満員', '休止中'], num: '募集人数の目安' }
  });
  nvPage(form, '就労継続支援A型・B型の質問', '該当する方のみお答えください');
  nvCheck(form, '作業分野', ['食品製造・加工', '清掃', '軽作業・組立', '農業', 'リサイクル', '印刷', '縫製', '販売・接客'], false, '当てはまるもの全て', true);
  nvRadio(form, '工賃・賃金の計算の仕方', ['月額制', '日額制', '時給制', '出来高'], false);
  nvRadio(form, '在宅での利用', ['できる', 'できない', '条件による'], false);
  nvRadio(form, '昼食', ['提供あり', '提供なし'], false);
  nvText(form, '昼食の費用（円）', false);
  nvCheck(form, '実費（昼食以外）', ['教材・材料費', '送迎費'], false, null, true);
  nvPage(form, '就労移行支援の質問', '該当する方のみお答えください');
  nvText(form, '年間の就職者数（人）', false, '公表に無い場合のみ');
  nvRadio(form, '型の違い', ['就労に絞る型', '居場所の要素もある型'], false);
  nvCheck(form, 'プログラムの内容', ['就職活動の練習', 'ビジネスマナー', 'パソコン訓練', '職場実習', '資格取得の支援', '生活リズムの支援'], false);
  nvRadio(form, '1日の流れ', ['終日', '午前中心', '午後中心', '個別に調整'], false);
  nvPara(form, '補足', '選択肢にないことがあれば');
  nvAddCommonTail(form);
  return form;
}

function nvBuildNicchu() {
  var form = nvNewForm('地域支援ナビ 掲載情報の登録・変更フォーム（日中系）', NV_COMMON_DESC);
  nvAddCommon(form, {
    types: ['生活介護', '自立訓練', '地域活動支援センター'],
    hours: true, sougei: true,
    ukeire: { q: '受け入れ状況', choices: ['受け入れている', '相談に応じる', '満員'], num: '受け入れ可能な人数の目安' }
  });
  nvPage(form, '生活介護の質問', '該当する方のみお答えください');
  ['喀痰吸引', '経管栄養', 'その他の医療的ケア'].forEach(function (act) {
    nvRadio(form, '医療的ケアの範囲（' + act + '）', ['対応できる', '相談に応じる', '対応できない'], false);
  });
  nvCheck(form, '食事の形態', ['普通食', '刻み食', 'ミキサー食', 'ペースト食', 'とろみ対応', '経管栄養'], false);
  nvRadio(form, '入浴', ['機械浴あり', '一般浴のみ', 'なし'], false);
  nvCheck(form, '日中活動の中身', ['創作活動', '運動・リハビリ', '音楽', '外出・散歩', '生産活動'], false);
  nvText(form, '終了時刻', false);
  nvRadio(form, '静かなスペース', ['ある', 'ない'], false);
  nvPage(form, '自立訓練・地域活動支援センターの質問', '該当する方のみお答えください');
  nvCheck(form, '活動の中身', ['創作活動', '運動', '学習', '相談・交流'], false, null, true);
  nvPara(form, '補足', '選択肢にないことがあれば');
  nvAddCommonTail(form);
  return form;
}

function nvBuildHoumon() {
  var form = nvNewForm('地域支援ナビ 掲載情報の登録・変更フォーム（訪問系）', NV_COMMON_DESC);
  nvAddCommon(form, {
    types: ['居宅介護', '重度訪問介護', '同行援護', '行動援護'],
    hours: false, sougei: false,
    ukeire: { q: '新規の受け入れ', choices: ['受け入れている', '相談に応じる', '受け入れていない'], num: null }
  });
  nvPage(form, '訪問系の質問', '本体の項目はWAM公表で取ります。ここは公表で取れない分の補完です');
  nvRadio(form, '夜間対応', ['夜間に電話がつながる', '緊急時に訪問できる', 'どちらもない'], false);
  nvCheck(form, '対応できる時間帯', ['早朝', '夜間', '日曜', '祝日'], false);
  nvCheck(form, 'できる支援の内容', ['身体介護', '家事援助', '通院介助'], false);
  nvCheck(form, '提供地域', NV_WARDS, false);
  nvPara(form, '補足', '選択肢にないことがあれば');
  nvAddCommonTail(form);
  return form;
}

function nvBuildKyoju() {
  var form = nvNewForm('地域支援ナビ 掲載情報の登録・変更フォーム（居住系）', NV_COMMON_DESC);
  nvAddCommon(form, {
    types: ['共同生活援助', '短期入所', '施設入所支援'],
    hours: false, sougei: false,
    ukeire: { q: '空き状況', choices: ['空きあり', '相談に応じる', '満員'], num: '空きの数（室数・人数）' }
  });
  nvPage(form, '共同生活援助の質問', '該当する方のみお答えください');
  nvRadio(form, '居室の形', ['個室', 'ワンルーム型', 'その他'], false);
  nvRadio(form, '夜間体制', ['常駐', '巡回'], false);
  nvText(form, '夜間の人数と頻度', false);
  nvText(form, '費用・家賃（月額・円）', false);
  nvText(form, '費用・食費（月額・円）', false);
  nvText(form, '費用・光熱費（月額・円）', false);
  nvText(form, '費用・日用品費（月額・円）', false);
  nvText(form, '費用・合計（月額・円）', false, '合計は必ず');
  nvCheck(form, '日常生活の支援の範囲', ['食事', '服薬', '金銭管理', '通院'], false);
  nvRadio(form, '服薬管理', ['ある', 'ない'], false);
  nvRadio(form, '体験入居', ['できる', 'できない'], false);
  nvText(form, '体験入居の泊数', false);
  nvText(form, '体験入居の費用（円）', false);
  nvCheck(form, '入居者の障害種別', ['身体', '知的', '精神', '難病', '高齢'], false);
  nvRadio(form, '男女別', ['男性のみ', '女性のみ', '男女別の住居', '混合'], false);
  nvPage(form, '短期入所の質問', '該当する方のみお答えください');
  nvRadio(form, '送迎', ['あり', 'なし'], false);
  nvText(form, '送迎の範囲', false);
  nvRadio(form, '個室か大部屋か', ['個室', '大部屋', '両方'], false);
  nvPara(form, '補足', '選択肢にないことがあれば');
  nvAddCommonTail(form);
  return form;
}

function nvBuildJido() {
  var form = nvNewForm('地域支援ナビ 掲載情報の登録・変更フォーム（児童通所系）', NV_COMMON_DESC);
  nvAddCommon(form, {
    types: ['児童発達支援', '放課後等デイサービス'],
    hours: true, sougei: true,
    ukeire: { q: '受け入れ状況', choices: ['受け入れている', '相談に応じる', '満員'], num: '受け入れ可能な人数の目安' }
  });
  var shoku = ['保育士', '児童指導員', '理学療法士', '作業療法士', '言語聴覚士', '心理担当', '看護職員'];
  nvPage(form, '児童発達支援の質問', '該当する方のみお答えください');
  nvCheck(form, '支援の内容', ['個別療育', '集団療育', '運動', '音楽', '言語', '作業', '心理'], false);
  nvCheck(form, '専門職の配置', shoku, false, null, true);
  nvText(form, '専門職の人数', false);
  nvCheck(form, '実費', ['給食・おやつ代', '教材費', '送迎費'], false, null, true);
  nvRadio(form, 'ペアレントトレーニング', ['ある', 'ない'], false);
  nvPage(form, '放課後等デイサービスの質問', '該当する方のみお答えください');
  nvCheck(form, 'プログラムの中身', ['宿題・学習', '運動', '創作', '音楽', '外出活動', '生活スキル'], false);
  nvRadio(form, '宿題の時間', ['必ずある', '希望に応じてある', 'ない'], false);
  nvCheck(form, '専門職の配置', shoku, false, null, true);
  nvText(form, '専門職の人数', false);
  nvCheck(form, '実費', ['おやつ代', '教材費', '送迎費'], false, null, true);
  nvPara(form, '補足', '選択肢にないことがあれば');
  nvAddCommonTail(form);
  return form;
}

function nvBuildSoudan() {
  var form = nvNewForm('地域支援ナビ 掲載情報の登録・変更フォーム（相談系）', NV_COMMON_DESC);
  nvAddCommon(form, {
    types: ['計画相談支援', '障害児相談支援', '保育所等訪問支援', '地域相談支援', '居宅介護支援', '地域包括支援センター'],
    hours: true, sougei: false,
    ukeire: { q: '計画作成の受け入れ状況', choices: ['受け入れている', '相談に応じる', '受け入れていない'], num: null }
  });
  nvPage(form, '相談系の質問');
  nvRadio(form, '土日対応', ['ある', 'ない'], false);
  nvRadio(form, '担当の体制', ['一人', '複数名'], false);
  nvCheck(form, '対応できる相談の範囲', ['身体', '知的', '精神', '発達', '難病', '高齢', '子ども', '制度をまたぐ困りごと'], false);
  nvPara(form, '補足', '選択肢にないことがあれば');
  nvAddCommonTail(form);
  return form;
}

function nvBuildKaigo() {
  var form = nvNewForm('地域支援ナビ 掲載情報の登録・変更フォーム（介護系）', NV_COMMON_DESC);
  nvAddCommon(form, {
    // 神戸市「全サービス事業所一覧」（2026-10-01）の種別から、介護予防系は本体へ吸収し、
    // 居宅介護支援・介護予防支援（地域包括）は相談系へ寄せた残り。
    types: ['訪問介護', '訪問入浴介護', '訪問看護', '訪問リハビリテーション', '通所介護', '通所リハビリテーション',
      '地域密着型通所介護', '認知症対応型通所介護', '短期入所生活介護', '短期入所療養介護', '特定施設入居者生活介護',
      '福祉用具貸与', '特定福祉用具販売', '介護老人福祉施設', '介護老人保健施設', '介護医療院',
      '小規模多機能型居宅介護', '定期巡回・随時対応型訪問介護看護', '夜間対応型訪問介護',
      '地域密着型介護老人福祉施設入所者生活介護', '認知症対応型共同生活介護', '複合型サービス（看護小規模多機能型居宅介護）',
      '訪問型サービス（独自）', '通所型サービス（独自）'],
    hours: true, sougei: false,
    ukeire: { q: '空き状況', choices: ['空きあり', '相談に応じる', '満員'], num: '空き数' }
  });
  nvPage(form, '介護系の質問', '介護公表が正です。停止中は申告で受け、出典を「申告」と明記します');
  nvRadio(form, '障害者対応・共生型', ['ある', 'ない'], false);
  nvCheck(form, '障害者対応・共生型の内容', ['障害のある方の受け入れ', '共生型の指定', '相談に応じる'], false);
  nvRadio(form, '送迎の範囲', ['玄関先まで', '室内まで', '送迎なし'], false);
  nvRadio(form, '認知症への対応', ['対応できる', '相談に応じる', '対応できない'], false);
  nvRadio(form, '看取りへの対応', ['対応できる', '相談に応じる', '対応できない'], false);
  nvRadio(form, '車いす対応', ['ある', 'ない'], false);
  nvText(form, '費用（月額の目安・円）', false);
  nvCheck(form, '追加費用がかかる項目', ['食事', '居住・滞在', 'おむつ・日用品'], false, null, true);
  ['喀痰吸引', '経管栄養', 'その他の医療処置'].forEach(function (act) {
    nvRadio(form, '医療処置の実施状況（' + act + '）', ['対応できる', '相談に応じる', '対応できない'], false);
  });
  nvText(form, '定員（人）', false);
  nvPara(form, '補足', '選択肢にないことがあれば');
  nvAddCommonTail(form);
  return form;
}

function nvBuildIbasho() {
  var form = nvNewForm('地域支援ナビ 居場所・交流の登録・変更フォーム',
    '地域支援ナビに掲載する、居場所・交流の場の登録・変更用フォームです。内容は、確認のうえカードに反映します。');
  nvRadio(form, '申請の種類', ['新規登録', '掲載内容の変更'], true);
  nvText(form, '会や活動の名称', true);
  nvText(form, '主催者・団体の名称', true, '名称と違う場合のみ');
  nvText(form, '担当者の氏名・連絡先', true, '掲載しません');
  nvRadio(form, '記入内容（連絡先を除く）を掲載することに同意します', ['同意します'], true);
  nvPage(form, '活動について');
  nvCheck(form, '対象', ['高齢の方', '障害のある方', '子ども・子育て中', '家族・介護者', 'どなたでも'], false);
  nvCheck(form, '開催曜日', ['月', '火', '水', '木', '金', '土', '日'], false);
  nvRadio(form, '開催の頻度', ['毎週', '月○回', '不定期'], false);
  nvText(form, '時間帯', false, '例：10:00–12:00');
  nvRadio(form, '参加費・会費', ['無料', '実費程度', '金額'], false);
  nvText(form, '参加費・会費の金額（円）', false);
  nvCheck(form, '活動内容', ['お茶・会食', '体操・運動', '趣味・創作', '学習', '相談・情報交換', '見守り・訪問'], false);
  nvRadio(form, '進行役・世話役', ['いる', 'いない'], false);
  nvRadio(form, '申込み', ['要る', '要らない'], false);
  nvRadio(form, '途中入退場', ['できる', 'できない'], false);
  nvPara(form, '紹介文', '例）「初めての方もお気軽に。お茶を飲みながら過ごす場です。」');
  nvPara(form, '補足', '選択肢にないことがあれば');
  nvPara(form, '自由記入欄（質問・連絡など）', '原則、返信します');
  return form;
}

// ---------- 事前入力用の対応表 ----------
function nvEntryMap(form) {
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

// ---------- 本体 ----------
function createAllForms() {
  var builders = [
    ['shuro', nvBuildShuro], ['nicchu', nvBuildNicchu], ['houmon', nvBuildHoumon], ['kyoju', nvBuildKyoju],
    ['jido', nvBuildJido], ['soudan', nvBuildSoudan], ['kaigo', nvBuildKaigo], ['ibasho', nvBuildIbasho]
  ];
  var result = { created: new Date().toISOString(), forms: [] };
  builders.forEach(function (pair) {
    var form = pair[1]();
    var ss = SpreadsheetApp.create('（回答）' + form.getTitle());
    form.setDestination(FormApp.DestinationType.SPREADSHEET, ss.getId());
    var info = {
      key: pair[0], title: form.getTitle(), formId: form.getId(),
      publishedUrl: form.getPublishedUrl(), editUrl: form.getEditUrl(),
      responsesSpreadsheetUrl: ss.getUrl(), items: nvEntryMap(form)
    };
    result.forms.push(info);
    Logger.log(pair[0] + ' : ' + info.publishedUrl);
  });
  var old = DriveApp.getFilesByName('フォーム定義.json');
  while (old.hasNext()) old.next().setTrashed(true);
  DriveApp.createFile('フォーム定義.json', JSON.stringify(result, null, 2), MimeType.PLAIN_TEXT);
  Logger.log('フォーム定義.json を Drive に保存しました');
  return result;
}
