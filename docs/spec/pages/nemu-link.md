# nemu-link

## 範囲・根拠

- 種別: `zmk-module-nemu-link-rpc` (`nemu_link` カスタムサブシステム) の全 13 RPC を操作・表示するページ。入口は [App](../../../src/App.tsx) の `getTabs` の `nemu-link`（`/nemu-link`）。
- 確認: 2026-12-30、コードと単体テストの確認のみ。実機ハードウェアでの無線切替・スキャン実測は未実施。
- 関連仕様: 接続状態は [device session](../modules/device-session.md)、タブ保持・レスポンシブ配置は [app shell](../modules/app-shell.md)、サブシステム一覧の分類は [subsystems](subsystems.md)。

| 根拠 | ソース / symbol                                                                                       | 確認内容                                        |
| ---- | ----------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| S1   | [NemuLinkPage](../../../src/pages/NemuLinkPage.tsx): `NemuLinkPage`                                   | ページ構成、80ch スキャン自動ポーリング         |
| S2   | [useNemuLink](../../../src/hooks/useNemuLink.ts): `useNemuLink`, `NEMU_LINK_SUBSYSTEM_IDENTIFIER`     | 全 13 RPC の送受信、unlock gate、ページング     |
| S3   | [nemuLink helpers](../../../src/lib/nemuLink.ts): `computeKeyChallengeParams`, `decodeRfSurveyReport` | チャレンジ応答算出、hex/channel 検証、0x7c 復号 |
| S4   | [demo handler](../../../src/lib/transport/demo-nemu-link.ts): `NemuLinkHandler`                       | Demo モードでの全 13 RPC シミュレーション       |

## 機能要求

| ID       | できるべきこと                                                                             | 出典・確度   |
| -------- | ------------------------------------------------------------------------------------------ | ------------ |
| NEMU-R01 | 2.4GHz ESB / BLE 無線モードとデバイスロール・ホップチャンネルを確認し安全に切替できる      | ユーザー要求 |
| NEMU-R02 | 16B PSK・4B 無線アドレス・偶数チャンネル (0-80, 1-3 個) の登録・更新・消去ができる         | ユーザー要求 |
| NEMU-R03 | ドングル集約バッテリーと全体/個別偶数チャンネルのパケット・RSSI 統計を表示・リセットできる | ユーザー要求 |
| NEMU-R04 | 2.4GHz 全 80ch (0-79) の周波数スキャンを開始・停止し、RSSI 結果を可視化できる              | ユーザー要求 |
| NEMU-R05 | RF サーベイ HID Feature Report (0x7c, 64B) の取得とコマンド/生 hex 送信ができる            | ユーザー要求 |

## 前提・状態

- unavailable: デバイスが `nemu_link` サブシステムを公開しない場合は未対応案内を表示し、RPC を送信しない。
- ready: `useNemuLink` が接続時に `GetStatus`・`GetKeyStatus`・`GetPacketStats`（および対応時 `RfSurveyGet`）を読み込む。
- scanning: `StartFrequencyScan` 後にタブがアクティブな間だけ約 1 秒間隔で 16ch 単位（計 5 ページ）の `GetFrequencyScanResult` をポーリングし、完了またはタブ離脱時に停止する。
- error: RPC エラーおよび Studio ロックエラーはページ上部の alert に表示する。

## 現行の機能仕様

ページタイトル直下の説明文と主操作の狭幅配置は [共通画面 SHELL-022](../modules/app-shell.md) に、見出し左アイコンは [共通画面 SHELL-021](../modules/app-shell.md) に従う。

| ID       | 前提 → 操作                                                       | 観測できる結果                                                                                         | 保存範囲・副作用                                        | 根拠  |
| -------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------- | ----- |
| NEMU-001 | `nemu_link` 対応 → `2.4GHz (ESB)` / `BLE` を選択し確認で Continue | `SetRadioMode` を送信し、成功後に `GetStatus` を再読込して表示を更新する。Cancel は RPC を送らない     | デバイスの無線モードを変更。無線 Studio 接続が切れ得る  | S1/S2 |
| NEMU-002 | 鍵管理 → 16B PSK・任意 4B アドレス・偶数 ch (1-3 個) で書き込み   | 最新 `GetKeyStatus` からチャレンジ応答を自動算出し `ProvisionKey` を送信、成功後に鍵・全体状態を再読込 | デバイス NVS/フラッシュの鍵・アドレス・チャンネルを更新 | S2/S3 |
| NEMU-003 | 鍵状態 `READY` → `Update Channels`                                | 既存 PSK・アドレスを保持したまま `UpdateChannels` で偶数チャンネル一覧のみ更新する                     | デバイスのホップチャンネル設定を更新                    | S2/S3 |
| NEMU-004 | 鍵管理 → `Clear Key` → 確認ダイアログで承認                       | `ClearKey` を送信し、成功後に鍵状態を `EMPTY` へ更新する。Cancel は RPC を送らない                     | デバイス上の鍵・アドレス・チャンネルレコードを消去      | S1/S2 |
| NEMU-005 | 統計セクション → スコープ変更または `Reset Stats`                 | Global または指定偶数 ch の `GetPacketStats` を表示。`ResetPacketStats` 後に統計を再読込する           | デバイス RAM 上のパケット・RSSI カウンタをリセット      | S2    |
| NEMU-006 | 周波数スキャン → `Start Scan` / `Stop Scan` / `Read Results`      | 80ch RSSI スペクトラム棒グラフと推奨低ノイズ偶数チャンネル上位 3 件を表示する                          | デバイス上で非同期 2.4GHz RSSI スキャンを開始・停止     | S1/S2 |
| NEMU-007 | RF サーベイ → `Get Report` / クイックコマンド / 生 hex 送信       | `RfSurveySet` / `RfSurveyGet` で 64B `0x7c` フレームを送受信し、構造化デコードと 16進ダンプを表示する  | デバイスの RF サーベイセッション状態を変更し得る        | S2/S3 |

## 代表ユーザーフロー

### F1: 2.4GHz チャンネルスキャンからチャンネル更新まで（NEMU-003/006）

1. `/nemu-link` を開き、`Start Scan` で 80ch スキャンを実行する。
2. 推奨された低ノイズ偶数チャンネルの `Use in Channel Form` を押し、入力欄へ反映する。
3. 鍵が `READY` であれば `Update Channels` を実行し、Active Hop Channels が更新されることを確認する。

### F2: 無線モード切替と破壊的操作の中止（NEMU-001/004）

1. `2.4GHz (ESB)` または `BLE` をクリックし、確認ダイアログで Cancel すると RPC が送られないことを確認する。
2. `Clear Key` をクリックし、確認ダイアログで Cancel すると鍵が維持されることを確認する。

## 不変条件

- NEMU-I01: `Clear Key` と無線モード切替は確認ダイアログで Cancel した際にデバイス RPC を送らない（S1）。
- NEMU-I02: 偶数以外のチャンネル、0-80 範囲外、重複チャンネル、16B 以外の PSK、先頭 `0x7c` 以外の RF サーベイ電文はクライアント側検証で拒否する（S3）。
- NEMU-I03: 非アクティブタブでは周波数スキャン結果の自動ポーリングを停止する（S1）。

## エラーと復帰

- 入力検証エラーは各セクション内のエラーバナーに表示し RPC を送らない。
- RPC エラー（`-EBUSY`, `-EACCES`, `-EINVAL`, `-ENOTSUP` 等）や Studio ロックエラーはページ上部の alert に表示する。`Refresh` または個別セクションの再読込ボタンで最新状態へ復帰できる。

## 探索の観点

1. `nemu_link` サブシステムあり / なし（Subsystems の Demo トグル切替＋再接続）での表示切替。
2. `mockBackend` フラグ有無に応じたチャレンジ応答算出と、`ProvisionKey` / `UpdateChannels` / `ClearKey` の一連遷移。
3. 80ch 周波数スキャンの開始→ページング取得→途中停止→タブ切替時のポーリング停止。
4. RF サーベイの `QUERY` / `STATUS` / `READ` / `CANCEL` および任意 64B hex 送信。

## 既知の受け入れ済み不具合

承認根拠を確認できたものはなし。

## 未解決・未検証

実機ドングル・キーボード（`sekigon-gonnoc/zmk-feature-nemu-link` 実バックエンド）に対する無線モード切替時の再接続挙動、実測 RSSI 分布、RF サーベイ `PREPARE` / `START` 実セッション遷移は未検証。
