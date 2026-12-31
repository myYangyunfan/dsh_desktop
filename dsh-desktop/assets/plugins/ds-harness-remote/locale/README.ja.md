# DS Harness Remote

[公式サイト](https://dsh.r2049.cn/) · [Web クライアント](https://dsh.r2049.cn/app) · [iOS ベータ](https://github.com/liguobao/ds-harness-remote/issues/20) · [Android ダウンロード](https://github.com/liguobao/ds-harness-remote/releases/latest)

**P2P ネットワークで直接接続**し、別のパソコン、ブラウザー、スマートフォンから、作業用パソコン上の DeepSeek Harness を引き続き使えます。ワークスペース、セッション、ツール、プロジェクト設定は元のパソコンに保持されます。

## 主な機能

- Harness のワークスペースとセッションを開き、メッセージ送信、モデル切り替え、タスク中断、承認操作ができます。
- **[デバイス間のモデル共有](https://github.com/liguobao/ds-harness-remote/blob/main/docs/model-sharing.md)**：エンドツーエンドで暗号化された接続を通じて、リモートホストが共有するモデルを利用できます。Agent は手元の端末で動作し、会話もその端末に残ります。一度共有すれば、どこでも使えます。
- Codex には App Server 経由で、Cursor、Google Antigravity、Pi、OpenCode、Claude Code、Harness Agent などには ACP 経由で接続できます。
- ワークスペースのファイル閲覧、プレビュー、有効化済みのリモートターミナルを利用できます。
- Harness は必要に応じて [Remote Tools](https://github.com/liguobao/ds-harness-remote/blob/main/docs/remote-tools.md) を読み込みます。Agent はホストの検索、セッションの管理、許可されたファイルの転送を行えます。
- 複数のクライアントが同じホストに同時接続できます。RPC とデータストリームは接続ごとに分離されます。
- **P2P 直接接続を優先**：端末間で直接データを転送し、接続後のセッションデータは中継サーバーを経由しません。ホストのパブリック IP や公開ポートは不要です。
- **通信は常にエンドツーエンド暗号化**：直接接続できない場合は TURN または Relay に自動で切り替えます。中継サーバーはセッションの内容を復号できません。
- **Hive 連携（実験的機能）**。DSH Go と組み合わせ、複数のデバイス上の Agent がグループチャットで連携し、タスクを割り振れます。
- **サードパーティープラグイン連携**。他のプラグインに Remote RPC 機能を提供し、デバイス間の呼び出しに対応します。
- **Agent 共有**。[Agent Share](https://github.com/AkaraChen/agent-share) と組み合わせ、他のデバイスやユーザーと Agent を共有できます。

## 使い始めるには

1. 作業用パソコンにプラグインをインストールして有効化し、サイドバーの **Remote** を開き、知乎、GitHub、Google、QQ などでログインします。
2. 別のパソコンの Remote、[ブラウザー](https://dsh.r2049.cn/app)、[iOS アプリ（ベータ）](https://github.com/liguobao/ds-harness-remote/issues/20)、[Android アプリ](https://github.com/liguobao/ds-harness-remote/releases/latest)、または [DSH Go](https://github.com/ccch1mneyyy/dsh-go) で同じアカウントにログインします。
3. オンラインのホストとワークスペースを選択します。作業用パソコンは起動し、インターネットに接続したままにしてください。

## おすすめの組み合わせ

[DSH Go](https://github.com/ccch1mneyyy/dsh-go) はサードパーティー製の DeepSeek Harness Android クライアントです。スマートフォン上で DSH を実行するほか、本プラグイン経由でパソコン上の DSH にリモート接続できます。

[Agent Share](https://github.com/AkaraChen/agent-share) は Agent のサンドボックス分離に対応し、Remote と組み合わせて他のデバイスやユーザーと Agent を共有できます。

[詳しい使い方](https://github.com/liguobao/ds-harness-remote/blob/main/docs/README.ja.md) · [セルフホスティング](https://github.com/liguobao/ds-harness-remote/blob/main/apps/server/README.md) · [問題を報告](https://github.com/liguobao/ds-harness-remote/issues)
