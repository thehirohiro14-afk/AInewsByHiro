import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderMarkdown, toPlainText, escapeHtml } from '../scripts/markdown.mjs';

const html = (source) => renderMarkdown(source).html;

test('段落と改行', () => {
  assert.equal(html('こんにちは\n世界'), '<p>こんにちは<br>世界</p>');
});

test('HTML を含む本文はエスケープされる', () => {
  assert.equal(html('<script>alert(1)</script>'), '<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>');
  assert.equal(escapeHtml(`"&'`), '&quot;&amp;&#39;');
});

test('見出しには id が付き、h2/h3 だけ目次に載る', () => {
  const { html: out, headings } = renderMarkdown('# 大見出し\n\n## 中見出し\n\n### 小見出し\n\n#### 除外');
  assert.match(out, /<h2 id="中見出し">中見出し<\/h2>/);
  assert.deepEqual(
    headings.map((h) => [h.level, h.text]),
    [
      [2, '中見出し'],
      [3, '小見出し'],
    ]
  );
});

test('強調とリンク', () => {
  assert.equal(html('**太字** と *斜体*'), '<p><strong>太字</strong> と <em>斜体</em></p>');
  assert.equal(
    html('[社内](#/tips/foo) と [外部](https://example.com)'),
    '<p><a href="#/tips/foo">社内</a> と <a href="https://example.com" target="_blank" rel="noopener noreferrer">外部</a></p>'
  );
});

test('インラインコードの中は他の記法として解釈されない', () => {
  assert.equal(html('`**そのまま**`'), '<p><code>**そのまま**</code></p>');
  assert.equal(html('`<div>`'), '<p><code>&lt;div&gt;</code></p>');
});

test('数字だけの段落が退避スロットと衝突しない', () => {
  // 番兵の復元処理が、本文中の数字を誤って置換しないことの確認
  assert.equal(html('`a` 1 2 3 `b`'), '<p><code>a</code> 1 2 3 <code>b</code></p>');
});

test('コードブロックは言語つきで出力され、中身は変換されない', () => {
  const out = html('```text\n# 見出しではない\n**太字ではない**\n```');
  assert.equal(
    out,
    '<pre><code class="language-text" data-lang="text"># 見出しではない\n**太字ではない**</code></pre>'
  );
});

test('リストとネスト', () => {
  assert.equal(html('- a\n- b'), '<ul><li>a</li><li>b</li></ul>');
  assert.equal(html('1. a\n2. b'), '<ol><li>a</li><li>b</li></ol>');
  assert.equal(html('- 親\n  - 子'), '<ul><li>親<ul><li>子</li></ul></li></ul>');
});

test('チェックリスト', () => {
  const out = html('- [ ] 未\n- [x] 済');
  assert.match(out, /<li class="task"><input type="checkbox" disabled> 未<\/li>/);
  assert.match(out, /<li class="task"><input type="checkbox" disabled checked> 済<\/li>/);
});

test('表は横スクロール枠に包まれ、寄せ指定が反映される', () => {
  const out = html('| 左 | 右 |\n| --- | ---: |\n| a | b |');
  assert.match(out, /^<div class="table-scroll"><table>/);
  assert.match(out, /<th style="text-align:right">右<\/th>/);
  assert.match(out, /<td style="text-align:right">b<\/td>/);
});

test('通常の引用', () => {
  assert.equal(html('> 引用です'), '<blockquote><p>引用です</p></blockquote>');
});

test('コールアウトは種類ごとのクラスと日本語ラベルになる', () => {
  const out = html('> [!WARNING]\n> 気をつけて');
  assert.equal(
    out,
    '<div class="callout callout--warning"><p class="callout__title">注意</p><p>気をつけて</p></div>'
  );
  assert.match(html('> [!TIP]\n> こつ'), /callout--tip.*ヒント/);
});

test('水平線', () => {
  assert.equal(html('---'), '<hr>');
});

test('検索用テキストはコードと記法を落とす', () => {
  const plain = toPlainText('# 見出し\n\n本文です。\n\n```\nコードは除外\n```\n\n[リンク](https://example.com)');
  assert.equal(plain.includes('コードは除外'), false);
  assert.equal(plain.includes('見出し'), true);
  assert.equal(plain.includes('リンク'), true);
  assert.equal(plain.includes('https://example.com'), false);
});
