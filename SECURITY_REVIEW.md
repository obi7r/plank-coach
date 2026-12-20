# Plank Coach 動画読み込み機能のセキュリティ確認（2026-12-21）

## 対象
同梱した `index.html`, `app.js`, `backarm_tracker.mjs`, `validation.mjs`, `exercise_rules.mjs`, `geometry.mjs` の**静的なソースコード確認**。外部MediaPipeライブラリ内部・実際の通信ログ・GitHubの過去のコミット履歴・全ブラウザ実機の検査は含まない。

## 結果
- **動画選択**：`<input type=file>` により利用者が選んだローカルファイルを `URL.createObjectURL(file)` で `video` に指定。`fetch` / `XMLHttpRequest` / `WebSocket` / `sendBeacon` を使うアプリ独自の動画送信処理は見当たらない。GitHub Pagesのサーバーに動画をアップロードしているわけではない。
- **データ保存**：解析結果と正解ラベルはメモリ上に保持。CSVのダウンロードは利用者がボタンを押す場合だけ行う。動画自体の録画や自動アップロード機能なし。
- **接続先**：ページ本体はGitHub Pages、MediaPipe SDK/WASM は `cdn.jsdelivr.net`、モデルは `storage.googleapis.com`。これらの外部サーバーに通常のリソース取得通信が発生する。GitHub Pages訪問時のIPアドレスはGitHub側でセキュリティ目的の記録対象になる。
- **CSP**：`index.html` に `Content-Security-Policy` のmeta要素を追加。スクリプト・通信先の許可先を指定し、`object-src 'none'`、`form-action 'none'` に設定。WASM実行のため `wasm-unsafe-eval` は許可。meta方式ではHTTPレスポンスヘッダーと同等のすべての制御はできない。ブラウザ実機でMediaPipeと両立するか要確認。
- **入力制限**：選択ファイルはMIME/拡張子の簡易チェックと500MiBの上限。ブラウザで再生可能なコーデックかはブラウザが判断する。選択時に悪意のある拡張子の偽装があり得るため、これで安全性が保証されるわけではない。
- **ローカルBlob URL**：ファイルの選択をやり直すと以前のBlob URLを無効化し、ページ終了時にも `URL.revokeObjectURL` を呼ぶ。

## 残余リスク
1. **外部配信JavaScript**：CDNのスクリプトはページ内で実行され、利用者が読み込んだ映像にもアクセス可能。ソースコードの静的検査では供給経路の改ざんを否定できない。最大限の秘匿が必要な研究参加者の動画には、事前に検証したSDK/WASM/モデルを自前ホストし、外部通信をさらに制限する方針を推奨。
2. **CSPは万能ではない**：許可先への通信は原理上残る。`wasm-unsafe-eval` はWASMのための許可であり、通常のJavaScript `eval()` を許可するものではない。OSやブラウザ自体の脆弱性はカバーしない。
3. **公開範囲**：GitHub Pagesはアクセス可能な公開ページとなる。実験参加者の動画・個人情報・秘密鍵をGitリポジトリにコミットしない。リポジトリの過去履歴も確認する。
4. **実データ**：動画に顔、室内、健康状態が推測できる場面が映っている場合は、撮影・解析・公開の同意と保管ルールを別途定める。
5. **検査範囲**：今回はブラウザのNetworkタブで実際の転送内容を取得していない。今後DevToolsのNetworkでリクエスト先と送信サイズを検証すること。

## 推奨する確認方法
1. GitHub Pagesに公開したサイトでDevTools > Networkを開き、Preserve logをオンにする。
2. 動画を読み込み・固定間隔解析・CSV書き出しまで実施する。
3. `cdn.jsdelivr.net`, `storage.googleapis.com`, `github.io` 等へのリクエストを確認し、動画サイズ相当のリクエストや予期しないPOST/PUTがないか見る。
4. 動画そのものはGitHubリポジトリへ追加しない。実験で用いる動画はアクセス制限下で管理する。

## 公的資料
- GitHub Pages: https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages
- GitHub Pages limitations: https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits
- MDN Blob URL: https://developer.mozilla.org/en-US/docs/Web/API/URL/createObjectURL_static
- MDN CSP: https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CSP
