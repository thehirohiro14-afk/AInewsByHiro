/**
 * 画面描画とハッシュルーティング。
 * 記事データはビルド時に生成された data/content.json をまとめて読み込む。
 */

const view = document.querySelector('[data-view]');
const searchInput = document.querySelector('[data-search-input]');

const TYPE_META = {
  news: { label: 'ニュース', badge: 'badge--news', path: 'news' },
  tips: { label: '小技', badge: 'badge--tips', path: 'tips' },
};

/** @type {{site:object, articles:Array, categories:Array, tags:Array, counts:object, about?:string}} */
let data = null;

/* --------------------------------------------------------------
   ユーティリティ
   -------------------------------------------------------------- */

const escapeHtml = (text) =>
  String(text).replace(/[&<>"']/g, (ch) => {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
  });

/** 2026-08-14 → 2026年8月14日 */
function formatDate(value) {
  const [year, month, day] = value.split('-').map(Number);
  return `${year}年${month}月${day}日`;
}

/** 一覧で使う短い日付（2026.08.14） */
function formatShortDate(value) {
  return value.replace(/-/g, '.');
}

/** 「3日前」のような相対表記。1か月以上前は日付をそのまま返す */
function formatRelative(timestamp) {
  const days = Math.floor((Date.now() - timestamp) / 86400000);
  if (days <= 0) return '今日';
  if (days === 1) return '昨日';
  if (days < 7) return `${days}日前`;
  if (days < 31) return `${Math.floor(days / 7)}週間前`;
  return null;
}

function articleHref(article) {
  return `#/${TYPE_META[article.type].path}/${encodeURIComponent(article.slug)}`;
}

function typeBadge(article) {
  const meta = TYPE_META[article.type];
  return `<span class="badge ${meta.badge}">${meta.label}</span>`;
}

/** 検索語をタイトル・要約・本文・タグに対して素朴に突き合わせる */
function matchesQuery(article, query) {
  const needles = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (needles.length === 0) return true;
  const haystack = [
    article.title,
    article.summary,
    article.category,
    article.tags.join(' '),
    article.text,
  ]
    .join(' ')
    .toLowerCase();
  return needles.every((needle) => haystack.includes(needle));
}

/* --------------------------------------------------------------
   部品テンプレート
   -------------------------------------------------------------- */

function cardTemplate(article) {
  const relative = formatRelative(article.timestamp);
  return `
    <a class="card" href="${articleHref(article)}">
      <div class="card__top">
        ${typeBadge(article)}
        ${article.pinned ? '<span class="badge badge--pinned">注目</span>' : ''}
        ${article.category ? `<span class="meta">${escapeHtml(article.category)}</span>` : ''}
      </div>
      <h3 class="card__title">${escapeHtml(article.title)}</h3>
      ${article.summary ? `<p class="card__summary">${escapeHtml(article.summary)}</p>` : ''}
      <div class="card__foot meta">
        <time datetime="${article.date}">${formatShortDate(article.date)}</time>
        ${relative ? `<span>· ${relative}</span>` : ''}
        <span>· 約${article.readingMinutes}分</span>
      </div>
    </a>`;
}

function rowTemplate(article) {
  return `
    <a class="row" href="${articleHref(article)}">
      <span class="row__date">${formatShortDate(article.date)}</span>
      <span class="row__body">
        <span class="row__title">${escapeHtml(article.title)}</span>
        ${article.summary ? `<span class="row__summary">${escapeHtml(article.summary)}</span>` : ''}
      </span>
    </a>`;
}

function emptyState(message) {
  return `<p class="empty">${escapeHtml(message)}</p>`;
}

/* --------------------------------------------------------------
   各ページ
   -------------------------------------------------------------- */

function renderHome() {
  const { articles, site, counts } = data;
  const pinned = articles.filter((a) => a.pinned).slice(0, 3);
  const news = articles.filter((a) => a.type === 'news').slice(0, 6);
  const tips = articles.filter((a) => a.type === 'tips').slice(0, 6);

  const latestDate = articles.length > 0 ? formatShortDate(articles[0].date) : '—';

  view.innerHTML = `
    <section class="hero">
      <h1>${escapeHtml(site.title)}</h1>
      <p>${escapeHtml(site.tagline)}</p>
      <div class="hero__stats">
        <span class="hero__stat"><b>${counts.tips}</b><span>小技</span></span>
        <span class="hero__stat"><b>${counts.news}</b><span>ニュース</span></span>
        <span class="hero__stat"><b>${latestDate}</b><span>最終更新</span></span>
      </div>
    </section>

    ${
      pinned.length > 0
        ? `<div class="section-head"><h2>注目</h2></div>
           <div class="card-grid">${pinned.map(cardTemplate).join('')}</div>`
        : ''
    }

    <div class="section-head">
      <h2>最新ニュース</h2>
      <a href="#/news">すべて見る →</a>
    </div>
    ${news.length > 0 ? `<div class="row-list">${news.map(rowTemplate).join('')}</div>` : emptyState('まだニュースがありません。')}

    <div class="section-head">
      <h2>使える小技</h2>
      <a href="#/tips">すべて見る →</a>
    </div>
    ${tips.length > 0 ? `<div class="card-grid">${tips.map(cardTemplate).join('')}</div>` : emptyState('まだ記事がありません。')}
  `;
}

function renderList(type, params) {
  const meta = TYPE_META[type];
  const activeCategory = params.get('category') || '';
  const activeTag = params.get('tag') || '';

  const all = data.articles.filter((article) => article.type === type);
  const categories = [...new Set(all.map((a) => a.category).filter(Boolean))];

  let items = all;
  if (activeCategory) items = items.filter((a) => a.category === activeCategory);
  if (activeTag) items = items.filter((a) => a.tags.includes(activeTag));

  const chip = (label, target, active) =>
    `<a class="chip${active ? ' chip--active' : ''}" href="${target}">${escapeHtml(label)}</a>`;

  const base = `#/${meta.path}`;
  const chips = [
    chip('すべて', base, !activeCategory && !activeTag),
    ...categories.map((name) =>
      chip(name, `${base}?category=${encodeURIComponent(name)}`, activeCategory === name)
    ),
  ].join('');

  const description =
    type === 'tips'
      ? '日々の業務でそのまま使える AI の小技・プロンプト集です。'
      : '社内の AI 関連のお知らせと、押さえておきたい外部ニュースです。';

  view.innerHTML = `
    <div class="page-head">
      <h1>${meta.label}</h1>
      <p>${description}（${items.length} 件${activeTag ? ` / タグ: ${escapeHtml(activeTag)}` : ''}）</p>
    </div>
    <div class="filters">${chips}</div>
    ${
      items.length === 0
        ? emptyState('該当する記事がありません。')
        : type === 'tips'
          ? `<div class="card-grid">${items.map(cardTemplate).join('')}</div>`
          : `<div class="row-list">${items.map(rowTemplate).join('')}</div>`
    }
  `;
}

function renderTag(tagName) {
  const items = data.articles.filter((article) => article.tags.includes(tagName));
  view.innerHTML = `
    <div class="page-head">
      <h1>タグ: ${escapeHtml(tagName)}</h1>
      <p>${items.length} 件の記事が見つかりました。</p>
    </div>
    ${items.length === 0 ? emptyState('該当する記事がありません。') : `<div class="card-grid">${items.map(cardTemplate).join('')}</div>`}
  `;
}

function renderSearch(query) {
  const trimmed = query.trim();
  const items = trimmed ? data.articles.filter((article) => matchesQuery(article, trimmed)) : [];

  view.innerHTML = `
    <div class="page-head">
      <h1>検索</h1>
      <p>${trimmed ? `「${escapeHtml(trimmed)}」の検索結果: ${items.length} 件` : 'キーワードを入力してください。'}</p>
    </div>
    ${
      !trimmed
        ? `<div class="filters">${data.tags
            .slice(0, 20)
            .map(
              (tag) =>
                `<a class="chip" href="#/tag/${encodeURIComponent(tag.name)}">${escapeHtml(tag.name)}<small>${tag.count}</small></a>`
            )
            .join('')}</div>`
        : items.length === 0
          ? emptyState('見つかりませんでした。別のキーワードでお試しください。')
          : `<div class="card-grid">${items.map(cardTemplate).join('')}</div>`
    }
  `;
}

function renderArticle(type, slug) {
  const article = data.articles.find((item) => item.type === type && item.slug === slug);
  if (!article) {
    view.innerHTML = `
      <div class="page-head"><h1>記事が見つかりません</h1>
      <p>URL が古い可能性があります。<a href="#/">ホームに戻る</a></p></div>`;
    return;
  }

  document.title = `${article.title} | ${data.site.title}`;

  // 前後の記事は同じ種別の中でたどる（articles は新しい順）
  const siblings = data.articles.filter((item) => item.type === type);
  const index = siblings.indexOf(article);
  const newer = siblings[index - 1];
  const older = siblings[index + 1];

  const toc =
    article.headings.length >= 2
      ? `<nav class="toc" aria-label="目次">
           <h2>目次</h2>
           <ul>
             ${article.headings
               .map(
                 (heading) =>
                   `<li class="level-${heading.level}"><a href="#${encodeURIComponent(heading.id)}" data-toc="${escapeHtml(heading.id)}">${escapeHtml(heading.text)}</a></li>`
               )
               .join('')}
           </ul>
         </nav>`
      : '<div></div>';

  view.innerHTML = `
    <div class="article-layout">
      <article class="article">
        <header class="article__header">
          <a class="back-link" href="#/${TYPE_META[type].path}">← ${TYPE_META[type].label}一覧</a>
          <div class="card__top">
            ${typeBadge(article)}
            ${article.pinned ? '<span class="badge badge--pinned">注目</span>' : ''}
            ${article.category ? `<span class="meta">${escapeHtml(article.category)}</span>` : ''}
          </div>
          <h1>${escapeHtml(article.title)}</h1>
          ${article.summary ? `<p class="article__summary">${escapeHtml(article.summary)}</p>` : ''}
          <div class="meta">
            <time datetime="${article.date}">${formatDate(article.date)}</time>
            ${article.updated ? `<span>· ${formatDate(article.updated)} 更新</span>` : ''}
            ${article.author ? `<span>· ${escapeHtml(article.author)}</span>` : ''}
            <span>· 約${article.readingMinutes}分で読めます</span>
          </div>
        </header>

        <div class="prose" data-prose>${article.html}</div>

        <footer class="article__footer">
          ${
            article.sourceUrl
              ? `<p class="meta">出典: <a href="${escapeHtml(article.sourceUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(article.source || article.sourceUrl)}</a></p>`
              : article.source
                ? `<p class="meta">出典: ${escapeHtml(article.source)}</p>`
                : ''
          }
          ${
            article.tags.length > 0
              ? `<div class="tag-list">${article.tags
                  .map(
                    (tag) =>
                      `<a class="tag" href="#/tag/${encodeURIComponent(tag)}"># ${escapeHtml(tag)}</a>`
                  )
                  .join('')}</div>`
              : ''
          }
          <div class="pager">
            ${
              older
                ? `<a href="${articleHref(older)}"><span>← 前の記事</span><b>${escapeHtml(older.title)}</b></a>`
                : '<span></span>'
            }
            ${
              newer
                ? `<a class="is-next" href="${articleHref(newer)}"><span>次の記事 →</span><b>${escapeHtml(newer.title)}</b></a>`
                : ''
            }
          </div>
        </footer>
      </article>
      ${toc}
    </div>
  `;

  enhanceCodeBlocks();
  setupAnchorLinks();
  setupTocHighlight();
}

function renderAbout() {
  const { site } = data;
  view.innerHTML = `
    <div class="article-layout">
      <article class="article">
        <header class="article__header">
          <h1>このサイトについて</h1>
          <p class="article__summary">${escapeHtml(site.description)}</p>
        </header>
        <div class="prose" data-prose>${data.about || defaultAboutHtml()}</div>
      </article>
      <div></div>
    </div>
  `;
  enhanceCodeBlocks();
  setupAnchorLinks();
}

/** content/about.md が無いときに表示する既定の説明 */
function defaultAboutHtml() {
  return `
    <p>このサイトは、部署のメンバーが AI をうまく使うための小技と、押さえておきたいニュースをまとめた場所です。</p>
    <h2>記事の追加方法</h2>
    <p>リポジトリの <code>content/tips/</code> または <code>content/news/</code> に Markdown ファイルを追加して
    プッシュすると、自動でこのサイトに反映されます。</p>
    <p>詳しい手順はリポジトリの <code>CONTRIBUTING.md</code> を参照してください。</p>`;
}

/* --------------------------------------------------------------
   記事描画後の付加機能
   -------------------------------------------------------------- */

/** コードブロックにコピーボタンを付ける（プロンプトをそのまま使えるように） */
function enhanceCodeBlocks() {
  for (const pre of view.querySelectorAll('.prose pre')) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'copy-button';
    button.textContent = 'コピー';
    button.addEventListener('click', async () => {
      const text = pre.querySelector('code')?.innerText ?? '';
      try {
        await navigator.clipboard.writeText(text);
      } catch {
        // クリップボード API が使えない環境向けのフォールバック
        const area = document.createElement('textarea');
        area.value = text;
        document.body.append(area);
        area.select();
        document.execCommand('copy');
        area.remove();
      }
      button.textContent = 'コピーしました';
      button.classList.add('is-copied');
      setTimeout(() => {
        button.textContent = 'コピー';
        button.classList.remove('is-copied');
      }, 1600);
    });
    pre.append(button);
  }
}

/**
 * 見出しへのアンカー（#見出しid）はハッシュルーティングと衝突するため、
 * URL を書き換えずにスクロールだけ行う。
 */
function setupAnchorLinks() {
  const anchors = view.querySelectorAll('.toc a[href^="#"], .prose a[href^="#"]');
  for (const anchor of anchors) {
    const href = anchor.getAttribute('href');
    if (href.startsWith('#/')) continue; // ページ遷移リンクはそのまま
    anchor.addEventListener('click', (event) => {
      const target = document.getElementById(decodeURIComponent(href.slice(1)));
      if (!target) return;
      event.preventDefault();
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }
}

/** スクロール位置に応じて目次の現在地を光らせる */
function setupTocHighlight() {
  const links = new Map();
  for (const link of view.querySelectorAll('[data-toc]')) {
    links.set(link.dataset.toc, link);
  }
  if (links.size === 0) return;

  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        for (const link of links.values()) link.classList.remove('is-active');
        links.get(entry.target.id)?.classList.add('is-active');
      }
    },
    { rootMargin: '-90px 0px -70% 0px', threshold: 0 }
  );

  for (const id of links.keys()) {
    const heading = document.getElementById(id);
    if (heading) observer.observe(heading);
  }
}

/* --------------------------------------------------------------
   ルーティング
   -------------------------------------------------------------- */

/** "#/tips?category=x" を [セグメント配列, URLSearchParams] に分解する */
function parseHash() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [pathPart, queryPart] = raw.split('?');
  const segments = pathPart.split('/').filter(Boolean).map(decodeURIComponent);
  return [segments, new URLSearchParams(queryPart || '')];
}

function setActiveNav(name) {
  for (const link of document.querySelectorAll('[data-nav]')) {
    if (link.dataset.nav === name) {
      link.setAttribute('aria-current', 'page');
    } else {
      link.removeAttribute('aria-current');
    }
  }
}

function route() {
  if (!data) return;

  const [segments, params] = parseHash();
  const [first, second] = segments;

  document.title = data.site.title;

  if (!first) {
    setActiveNav('home');
    renderHome();
  } else if (first === 'about') {
    setActiveNav('about');
    renderAbout();
  } else if (first === 'search') {
    setActiveNav(null);
    const query = params.get('q') || '';
    if (searchInput && searchInput.value !== query) searchInput.value = query;
    renderSearch(query);
  } else if (first === 'tag' && second) {
    setActiveNav(null);
    renderTag(second);
  } else if (TYPE_META[first]) {
    setActiveNav(first);
    if (second) {
      renderArticle(first, second);
    } else {
      renderList(first, params);
    }
  } else {
    setActiveNav(null);
    view.innerHTML = `<div class="page-head"><h1>ページが見つかりません</h1>
      <p><a href="#/">ホームに戻る</a></p></div>`;
  }

  window.scrollTo({ top: 0 });
}

/* --------------------------------------------------------------
   初期化
   -------------------------------------------------------------- */

function applySiteMeta() {
  const { site } = data;
  document.querySelector('[data-site-title]').textContent = site.title;
  document.querySelector('[data-site-tagline]').textContent = site.tagline;
  document.querySelector('[data-footer-org]').textContent = [site.organization, site.contact]
    .filter(Boolean)
    .join(' · ');
  const description = document.querySelector('meta[name="description"]');
  if (description) description.setAttribute('content', site.description);
}

function setupThemeToggle() {
  const button = document.querySelector('[data-theme-toggle]');
  const icon = document.querySelector('[data-theme-icon]');
  const order = ['auto', 'light', 'dark'];
  const icons = { auto: '🌗', light: '☀️', dark: '🌙' };
  const labels = { auto: '端末の設定に合わせる', light: 'ライト', dark: 'ダーク' };

  const apply = (mode) => {
    document.documentElement.dataset.theme = mode;
    icon.textContent = icons[mode];
    button.title = `配色: ${labels[mode]}`;
    if (mode === 'auto') {
      localStorage.removeItem('theme');
    } else {
      localStorage.setItem('theme', mode);
    }
  };

  apply(localStorage.getItem('theme') || 'auto');

  button.addEventListener('click', () => {
    const current = document.documentElement.dataset.theme || 'auto';
    apply(order[(order.indexOf(current) + 1) % order.length]);
  });
}

function setupSearch() {
  if (!searchInput) return;
  let timer = null;

  searchInput.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const query = searchInput.value.trim();
      location.hash = query ? `#/search?q=${encodeURIComponent(query)}` : '#/';
    }, 220);
  });

  document.querySelector('[data-search-form]')?.addEventListener('submit', (event) => {
    event.preventDefault();
    clearTimeout(timer);
    const query = searchInput.value.trim();
    if (query) location.hash = `#/search?q=${encodeURIComponent(query)}`;
  });

  // "/" キーで検索欄にフォーカス
  document.addEventListener('keydown', (event) => {
    if (event.key === '/' && !/^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName ?? '')) {
      event.preventDefault();
      searchInput.focus();
    }
  });
}

async function init() {
  setupThemeToggle();
  setupSearch();

  try {
    const response = await fetch('data/content.json', { cache: 'no-cache' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    data = await response.json();
  } catch (error) {
    view.innerHTML = `<p class="empty">記事データを読み込めませんでした（${escapeHtml(error.message)}）。<br>
      ローカルで確認する場合は <code>npm start</code> を実行してください。</p>`;
    return;
  }

  applySiteMeta();
  window.addEventListener('hashchange', route);
  route();
}

init();
