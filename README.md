# AI 活用ノート

部署のメンバー向けに、**AI 活用のちょっとした小技**と**最新ニュース**を共有する社内向けサイトです。

記事は Markdown ファイル 1 つ。`content/` に置いてプッシュすれば、GitHub Actions が自動でビルドして公開します。

---

## できること

| 機能 | 説明 |
| --- | --- |
| 小技 / ニュースの 2 コーナー | カテゴリで絞り込める一覧つき |
| 全文検索 | 上部の検索窓、または `/` キー |
| プロンプトのコピー | コードブロック右上のボタンでワンクリック |
| 目次 | 記事の見出しから自動生成。読んでいる位置がハイライトされる |
| ダークモード | 自動 / ライト / ダークを切り替え |
| RSS 配信 | `feed.xml` をフィードリーダーに登録できる |
| スマホ対応 | 移動中でも読める |

外部ライブラリを一切使っていないので、`npm install` は不要です。

---

## 公開のしかた（最初の 1 回だけ）

1. このブランチを `main` にマージする
2. GitHub の **Settings → Pages** を開く
3. **Source** で **GitHub Actions** を選ぶ

以降は `main` にプッシュするたびに自動で公開されます。
公開 URL は `https://<ユーザー名>.github.io/<リポジトリ名>/` です。

> [!NOTE]
> 既定のブランチが `main` 以外の場合は、`.github/workflows/deploy.yml` の
> `branches: [main]` を実際のブランチ名に書き換えてください。

公開したら、`content/site.json` の `url` を実際の URL に更新してください（RSS のリンクに使われます）。

---

## 記事の追加

もっとも簡単なのは、GitHub の画面上で追加する方法です。

1. `content/tips/`（小技）または `content/news/`（ニュース）を開く
2. **Add file → Create new file** で `わかりやすい名前.md` を作る
3. `content/tips/_template.md` の中身をコピーして貼り付け、埋める
4. コミットする → 数分後に公開されます

詳しい書き方は [CONTRIBUTING.md](CONTRIBUTING.md) にまとめてあります。

---

## 手元で確認する

Node.js 18 以降があれば動きます。

```bash
npm start     # ビルドして http://localhost:4173 で表示
```

その他のコマンド:

```bash
npm run build   # dist/ に生成するだけ
npm test        # Markdown 変換のテスト
npm run check   # ビルド + テスト（CI と同じ内容）
```

---

## 構成

```
content/            記事（ここだけ触れば運用できます）
├── site.json         サイト名・説明・URL
├── about.md          「このサイトについて」ページ
├── tips/*.md         小技の記事
└── news/*.md         ニュースの記事
   （_ で始まるファイルはテンプレート扱いで公開されません）

site/               サイトの見た目
├── index.html
└── assets/{styles.css, app.js}

scripts/            ビルド処理
├── build.mjs         content/ → dist/ を生成
├── markdown.mjs      Markdown → HTML 変換
└── serve.mjs         ローカル確認用サーバー

test/               変換処理のテスト
dist/               生成物（Git 管理外）
```

---

## 運用のヒント

- **完璧を目指さない**: 3 行の小技でも十分価値があります
- **週 1 回の習慣に**: ニュースは「今週は 1 件だけ」でも続けるほうが読まれます
- **リクエストを拾う**: 「この作業を楽にしたい」を記事のネタにすると当たります
- **間違いは気軽に直す**: 誰でも修正してよい、と最初に周知しておくと運用が楽です
