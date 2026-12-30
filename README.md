# BRAVIA Remote / API Explorer

Sony BRAVIA KJ-65X8500E (2017) を家庭内LANから調査・操作するPWAです。Python・中継サーバー・TV側アプリの導入は不要です（テレビがブラウザ直接通信に対応する場合）。

## 利用方法

1. テレビの電源を入れ、ネットワーク設定のIPコントロールで事前共有鍵（PSK）を設定します。テレビのIPv4アドレスを確認します。
2. 同じWi-FiのAndroid Chromeで公開サイトを開き、IPとPSKを入力します。
3. 「接続・一覧取得」はリモコンに必要な情報のみ、「詳細API調査」はサービス・API・バージョンも取得します。どちらも読み取り専用です。
4. ローカルネットワークアクセスの許可が出た場合は許可します。
5. 結果のJSONを保存できます。JSONには機器情報、LAN IP、視聴情報が含まれる場合があるため、共有前に確認してください。
6. 選局またはリモコン画面で「操作を許可」をONにしてから電源ON/OFF、地上波、YouTube、放送局、音量などを操作してください。実機取得済みのURI・IRCCコードのみを使用します。操作は再試行しません。
7. IPアドレスと取得済み一覧はIndexedDBに保存されます。「この端末にPSKを保存する」にチェックを付けるとPSKも保存されます。保存済み一覧とPSKがある場合は、次回起動時に選局画面を表示します（操作を許可するまで送信しません）。設定画面の「保存データ消去」で端末内データを削除できます。
8. Chromeのメニューからホーム画面に追加／インストールできます。アプリのファイルはオフラインキャッシュされますが、テレビ操作にはLAN通信が必要です。

## 画面構成

- 選局：電源・地上波・YouTube・音量を上部に集約。地上波の「主要局」は3桁番号の上2桁ごとに末尾1の局を優先（存在しなければ最初の局）。「すべて」または検索でサブチャンネルも選局できます。BS/CSは全局を表示し、18件ずつ追加表示します。
- リモコン：共通操作のほか、十字キー・決定・戻る・ホーム・番組表・チャンネル上下・入力切替を表示。追加アプリとIRCCは折りたたみます。
- 設定：接続・保存・API調査・JSON保存。操作許可は従来どおり起動ごとに必要です。

## Prime Videoと検索

「操作を許可」をONにして共通操作の「Prime Video」を押します。取得済みの起動先が一意のときだけ使えます。無効なら設定で一覧を再取得してください。「リモコン」タブの動画操作もテレビから取得できたキーのみ利用できます。

テレビ側で検索欄を選び、キーボードを表示してから「リモコン」→「テレビの検索欄に入力」で日本語を送信します。appControl/setTextForm 1.0を1回呼びます。検索の確定は別操作です。KJ-65X8500EとPrime Videoでの対応は未確認です。アプリ独自の入力画面や暗号化版のみ対応の機種では利用できない場合があります。検索語は家庭内LANを平文で通り、PWAの通信ログ・保存JSONには記録しません。機密情報は入力しないでください。

## 番組表・録画リスト・録画予約

- 共通操作の「録画リスト」は、実機から取得済みの `OneTouchView` 等の候補IRCCキーを使います。未取得または同名コードが複数ある場合は無効になります。対応キーがない場合、一覧取得を再実行してください。「TV番組表」は取得済みの `GGuide` を使用します。
- 画面下の「番組表」→「TVから取得」で `getPlayingContentInfo` と取得済み放送局種別の `getContentList` を読み取ります。明示的な番組名・開始日時・長さを返す行だけが対象です。放送局名を番組名として代用しません。自動選局やテレビ画面操作は行いません。
- **全局の将来番組表（EPG）がBRAVIAのネットワークAPIにない機種があります。** その場合はテレビ上の番組表、または権限のある別のEPGデータを読み込む必要があります。アプリ内で外部サイトの自動収集は行いません。
- 番組表JSONの形式は、取得済み放送局URIに厳密に一致する行の配列です。例（ダミーデータ・URIと日時は実際の取得値に置換）：

```json
[
  {
    "uri": "tv:isdbt?service=example",
    "programTitle": "番組名",
    "startDateTime": "2099-01-01T20:00:00+09:00",
    "durationSec": 1800
  }
]
```

- 番組一覧で放送中の番組を選局できます。未来の番組は予約を選択できますが、テレビからの `recording/getMethodTypes` で旧版 `addSchedule` と `getConflictScheduleList` (1.0) が確認でき、予約一覧を完全取得できること、既存の単発録画予約からtype・repeatType・qualityを確認できることが条件です。初回はテレビで単発録画予約を1件作成して「取得・確認」を押してください。値・方式が確認できない場合は録画予約を無効にします。
- 操作許可ONと確認ダイアログの承認が必要です。重複・競合を事前確認し、予約送信は一度のみ。登録後に予約一覧を再取得し、同一URI・開始・長さの予約が確認できた場合のみ成功と表示します。再試行・予約削除・上書き・連続予約は行いません。
- この方式は**日時指定予約**であり、放送延長・時間変更への追従は保証しません。HDD等の録画機器の設定と空き容量が必要です。実機KJ-65X8500Eでの番組取得・予約・録画リスト操作はいずれも未検証です。ローカルでの模擬APIテストを実施しています。
- 取得した番組・予約一覧はメモリ上でのみ保持し、端末の接続設定には保存しません。JSON出力の通信結果には録画関連の情報が含まれ得るため共有前に確認してください。

参照：
- https://community.openhab.org/t/sony-devices-binding/14052?page=27 （旧機種のAPI調査記録）
- https://blog.hiroaki.jp/blog/2026/11/02/recbridge-0-4-usb-hdd-bravia/ （ネットワークAPIによるEPG取得制約の報告）
- https://community.home-assistant.io/t/universal-remote-card-buttons-touchpads-sliders-and-keyboards-for-multiple-platforms/585089?page=4 （OneTouchViewの録画リスト利用報告）

## 電源ON / OFF
- IPとPSKが入力済みであれば、一覧取得前や保存済み一覧がなくても選局またはリモコン画面から電源操作を試せます。「操作を許可」をONにし、ON/OFFを選択してください。
- setPowerStatus（status=true/false）を1回だけ送信します。自動再試行、電源トグル、自動起動はありません。
- 「状態確認」は読み取り専用のgetPowerStatusです。APIが受理しただけでは実際に画面が変わったか分からないため、操作後は状態を未確認に戻します。
- 電源OFF後も機器のHTTP APIが待機中に応答する場合のみPWAからONにできます。テレビのネットワーク設定で「リモートスタート」を有効化してください（機種によって名称は異なります）。電源プラグが抜けた場合やネットワーク待機が無効な場合、起動はできません。ブラウザからのUDP Wake-on-LANは実装していません。
- KJ-65X8500E実機での電源ON/OFFは未検証です。

## 接続できないとき

ChromeのLocal Network Access（LNA）に対応したブラウザが必要です。HTTPSで配信されたPWAからのプライベートIPへのHTTP通信は、対応Chromeで許可できる場合があります。しかしTV側がOPTIONS事前要求、CORS許可ヘッダー（Origin、X-Auth-PSK、Content-Type、IRCCの場合はSOAPACTION等）に対応しない場合、直接通信は不可能です。ブラウザの通信エラーはCORS、権限、接続エラーを完全には区別できません。

PCのPowerShellで、実際のIPと公開オリジンに置換して確認できます。

```powershell
curl.exe -i -X OPTIONS http://192.168.1.100/sony/system -H "Origin: https://tetsukazu-lab.github.io" -H "Access-Control-Request-Method: POST" -H "Access-Control-Request-Headers: x-auth-psk,content-type"
```

成功ステータスと Access-Control-Allow-Origin / Access-Control-Allow-Headers 等が必要です。実際のPOST応答にも適切なCORSヘッダーが必要です。TVのLANポートをインターネット公開したり、ブラウザのセキュリティを無効化したりしないでください。直接通信が不可能なら、認証・CORS制限を持つ家庭内中継サービスまたはネイティブアプリを別途検討します（現バージョンに中継機能はありません）。

PSKは保存チェックを選択した場合のみ端末内のIndexedDBに保存し、選択しない場合は保存しません。IndexedDBは暗号化保管庫ではないため、共有端末ではPSK保存を避けてください。IPと取得済み放送局・IRCC・アプリ一覧（操作に必要な項目のみ）は同じ端末内に保存します。通信ログや視聴履歴は保存対象外です。リポジトリや公開サーバーにPSKを送信しません。TVとの通信はHTTPなので家庭内の信頼できるLANに限定してください。認証情報を明示的にJSONに記録しない設計ですが、機器応答に機密情報が含まれる可能性があります。

## 開発

Node.js 22以上、追加依存なし。Windows/Linux対応。静的サイトなので、シンプルなHTML/CSS/ES Modulesを採用しました。

```sh
npm test
npm run build
```

`dist/` が公開対象です。Service Workerのキャッシュ版はビルド時に内容ハッシュから生成します。ローカルプレビューは localhost の静的HTTPサーバーで dist を配信してください。file:// は使用できません。

## GitHub Pages / セルフホストランナー

- リポジトリ Settings → Actions → Runners で既存のセルフホストランナーがこのリポジトリにも許可されていることを確認します。
- デフォルトラベル: `["self-hosted","Windows","X64"]`（既存の組織運用に合わせた設定）。別のセルフホストランナーを使用する場合は Actions の repository variable `RUNNER_LABELS` にJSON配列を設定します。必ず self-hosted を含めてください。Windowsではネイティブtarが必要です（WSL版bashは使用しません）。
- Settings → Pages → Build and deployment → Source を GitHub Actions に設定します。公開URLは Pages の設定で確認します。
- main push / workflow_dispatch でテスト → 静的ビルド → Pages artifact → デプロイ。build・deployの両方がセルフホストです。PRや他ブランチからは実行しません。
- 非公開リポジトリのPagesは契約プランに依存します。リポジトリの公開範囲を変更する必要がある場合は管理者が判断してください。Pagesサイトは公開される場合があるため、個人の設定や秘密情報をコミットしないでください。

## 対応範囲・検証状況

旧型BRAVIA向けレガシーJSON-RPC（getVersions/getMethodTypes、source形式のgetContentList）とガイドAPIの併用を実装。現物のKJ-65X8500E、Android Chromeのインストール・CORSは未検証。テストは模擬fetchを利用し、実機操作を行いません。直接選局やアプリ起動のAPI成功はテレビ画面の遷移完了を保証しません。放送局の実際の番号・局名はテレビの取得値を使用します。

資料:
- https://pro-bravia.sony.net/ja/remote-display-control/rest-api/reference/
- https://pro-bravia.sony.net/remote-display-control/ircc-ip/
- https://developer.chrome.com/blog/local-network-access
- https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS
