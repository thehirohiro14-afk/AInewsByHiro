#!/usr/bin/env node
/**
 * content/ 配下の Markdown を読み込み、dist/ に公開用の静的サイトを生成する。
 *
 *   content/tips/*.md   → 小技・ノウハウ記事
 *   content/news/*.md   → お知らせ・最新ニュース
 *   content/site.json   → サイト名などの設定
 *
 * 出力:
 *   dist/index.html, dist/assets/*   … site/ からのコピー
 *   dist/data/content.json           … 記事データ（HTML 変換済み）
 *   dist/feed.xml                    … RSS フィード
 *   dist/media/*                     … content/assets/ からのコピー（記事内の画像など）
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderMarkdown, escapeHtml } from './markdown.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CONTENT_DIR = path.join(ROOT, 'content');
const SITE_DIR = path.join(ROOT, 'site');
const DIST_DIR = path.join(ROOT, 'dist');

const TYPES = [
  { dir: 'news', type: 'news', label: 'ニュース' },
  { dir: 'tips', type: 'tips', label: '小技' },
];

const DEFAULT_SITE = {
  title: 'AI 活用ノート',
  tagline: '部署のみんなに、今日から使える AI の小技と最新ニュースを。',
  description: '部署内向けに AI 活用の小技と最新ニュースを共有するサイトです。',
  url: '',
  organization: '',
  contact: '',
};

/** 前段の YAML 風フロントマターを取り出す（対応するのは単純な key: value と配列のみ） */
function parseFrontMatter(source, filePath) {
  const match = source.replace(/^﻿/, '').match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) {
    throw new Error(`${filePath}: 先頭に --- で囲んだフロントマターが必要です`);
  }

  const meta = {};
  for (const rawLine of match[1].split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line === '' || line.startsWith('#')) continue;

    const pair = line.match(/^([A-Za-z_][\w-]*)\s*:\s*(.*)$/);
    if (!pair) {
      throw new Error(`${filePath}: フロントマターの行を解釈できません → ${rawLine}`);
    }

    const key = pair[1];
    let value = pair[2].trim();

    if (value.startsWith('[') && value.endsWith(']')) {
      meta[key] = value
        .slice(1, -1)
        .split(',')
        .map((item) => stripQuotes(item.trim()))
        .filter((item) => item !== '');
      continue;
    }

    value = stripQuotes(value);
    if (value === 'true' || value === 'false') {
      meta[key] = value === 'true';
    } else {
      meta[key] = value;
    }
  }

  return { meta, body: match[2] };
}

function stripQuotes(value) {
  return value.replace(/^["'](.*)["']$/s, '$1');
}

/** YYYY-MM-DD 形式かどうかを確かめ、Date に変換する */
function parseDate(value, filePath, field) {
  if (!value) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value))) {
    throw new Error(`${filePath}: ${field} は YYYY-MM-DD 形式で書いてください → ${value}`);
  }
  const date = new Date(`${value}T00:00:00+09:00`);
  if (Number.isNaN(date.getTime())) {
    throw new Error(`${filePath}: ${field} が日付として不正です → ${value}`);
  }
  return date;
}

/** 日本語主体の本文を前提に、ざっくりした読了時間（分）を出す */
function readingMinutes(plain) {
  const cjk = (plain.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/gu) || []).length;
  const words = plain.replace(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean).length;
  return Math.max(1, Math.round(cjk / 500 + words / 200));
}

/** 1 記事分の Markdown を読み込んで、公開用のオブジェクトに変換する */
async function loadArticle(filePath, type) {
  const source = await fs.readFile(filePath, 'utf8');
  const relative = path.relative(ROOT, filePath);
  const { meta, body } = parseFrontMatter(source, relative);

  if (!meta.title) throw new Error(`${relative}: title は必須です`);
  if (!meta.date) throw new Error(`${relative}: date は必須です`);

  const published = parseDate(meta.date, relative, 'date');
  const updated = parseDate(meta.updated, relative, 'updated');
  const slug = meta.slug || path.basename(filePath, '.md');
  const { html, headings, plain } = renderMarkdown(body);

  return {
    id: `${type}/${slug}`,
    type,
    slug,
    title: String(meta.title),
    date: meta.date,
    updated: meta.updated || null,
    timestamp: published.getTime(),
    updatedTimestamp: updated ? updated.getTime() : null,
    category: meta.category ? String(meta.category) : '',
    tags: Array.isArray(meta.tags) ? meta.tags.map(String) : meta.tags ? [String(meta.tags)] : [],
    summary: meta.summary ? String(meta.summary) : '',
    author: meta.author ? String(meta.author) : '',
    source: meta.source ? String(meta.source) : '',
    sourceUrl: meta.sourceUrl ? String(meta.sourceUrl) : '',
    pinned: meta.pinned === true,
    draft: meta.draft === true,
    html,
    headings,
    // 検索インデックスが膨らみすぎないよう本文は先頭のみ持たせる
    text: plain.slice(0, 4000),
    readingMinutes: readingMinutes(plain),
  };
}

async function listMarkdown(dir) {
  let entries;
  try {
    entries = await fs.readdir(dir);
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
  return entries
    .filter((name) => name.endsWith('.md') && !name.startsWith('_'))
    .map((name) => path.join(dir, name));
}

async function loadSiteConfig() {
  try {
    const raw = await fs.readFile(path.join(CONTENT_DIR, 'site.json'), 'utf8');
    return { ...DEFAULT_SITE, ...JSON.parse(raw) };
  } catch (error) {
    if (error.code === 'ENOENT') return { ...DEFAULT_SITE };
    throw new Error(`content/site.json を読めません: ${error.message}`);
  }
}

/** RSS 用に RFC 822 形式（JST）の日付文字列を作る */
function toRfc822(timestamp) {
  return new Date(timestamp).toUTCString();
}

function buildFeed(site, articles) {
  const base = site.url ? site.url.replace(/\/+$/, '') : '';
  const items = articles
    .slice(0, 30)
    .map((article) => {
      const link = `${base}/#/${article.type}/${article.slug}`;
      return [
        '    <item>',
        `      <title>${escapeHtml(article.title)}</title>`,
        `      <link>${escapeHtml(link)}</link>`,
        `      <guid isPermaLink="false">${escapeHtml(article.id)}</guid>`,
        `      <pubDate>${toRfc822(article.timestamp)}</pubDate>`,
        article.category ? `      <category>${escapeHtml(article.category)}</category>` : '',
        `      <description>${escapeHtml(article.summary || article.text.slice(0, 160))}</description>`,
        '    </item>',
      ]
        .filter(Boolean)
        .join('\n');
    })
    .join('\n');

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0">',
    '  <channel>',
    `    <title>${escapeHtml(site.title)}</title>`,
    `    <link>${escapeHtml(base || '/')}</link>`,
    `    <description>${escapeHtml(site.description)}</description>`,
    '    <language>ja</language>',
    `    <lastBuildDate>${toRfc822(Date.now())}</lastBuildDate>`,
    items,
    '  </channel>',
    '</rss>',
    '',
  ].join('\n');
}

async function copyDir(from, to) {
  try {
    await fs.access(from);
  } catch {
    return;
  }
  await fs.cp(from, to, { recursive: true });
}

/** content/about.md（任意）を読み込んで「このサイトについて」ページ用の HTML にする */
async function loadAbout() {
  try {
    const source = await fs.readFile(path.join(CONTENT_DIR, 'about.md'), 'utf8');
    return renderMarkdown(source).html;
  } catch (error) {
    if (error.code === 'ENOENT') return '';
    throw error;
  }
}

async function main() {
  const site = await loadSiteConfig();
  const about = await loadAbout();
  const articles = [];
  const seen = new Map();

  for (const { dir, type } of TYPES) {
    const files = await listMarkdown(path.join(CONTENT_DIR, dir));
    for (const file of files) {
      const article = await loadArticle(file, type);
      const previous = seen.get(article.id);
      if (previous) {
        throw new Error(`slug が重複しています: ${article.id}（${previous} と ${path.relative(ROOT, file)}）`);
      }
      seen.set(article.id, path.relative(ROOT, file));
      if (!article.draft) articles.push(article);
    }
  }

  // 新しい順。同日なら pinned を優先する
  articles.sort((a, b) => b.timestamp - a.timestamp || Number(b.pinned) - Number(a.pinned));

  const categories = {};
  const tags = {};
  for (const article of articles) {
    if (article.category) {
      categories[article.category] = (categories[article.category] || 0) + 1;
    }
    for (const tag of article.tags) {
      tags[tag] = (tags[tag] || 0) + 1;
    }
  }

  const payload = {
    site,
    about,
    generatedAt: new Date().toISOString(),
    counts: {
      total: articles.length,
      news: articles.filter((a) => a.type === 'news').length,
      tips: articles.filter((a) => a.type === 'tips').length,
    },
    categories: Object.entries(categories)
      .sort((a, b) => b[1] - a[1])
      .map(([name, count]) => ({ name, count })),
    tags: Object.entries(tags)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ja'))
      .map(([name, count]) => ({ name, count })),
    articles,
  };

  await fs.rm(DIST_DIR, { recursive: true, force: true });
  await fs.mkdir(path.join(DIST_DIR, 'data'), { recursive: true });
  await copyDir(SITE_DIR, DIST_DIR);
  await copyDir(path.join(CONTENT_DIR, 'assets'), path.join(DIST_DIR, 'media'));
  await fs.writeFile(
    path.join(DIST_DIR, 'data', 'content.json'),
    JSON.stringify(payload, null, process.env.PRETTY_JSON ? 2 : 0)
  );
  await fs.writeFile(path.join(DIST_DIR, 'feed.xml'), buildFeed(site, articles));
  // GitHub Pages が _ 始まりのパスを Jekyll 扱いしないようにする
  await fs.writeFile(path.join(DIST_DIR, '.nojekyll'), '');

  const drafts = seen.size - articles.length;
  console.log(
    `✅ ${articles.length} 件を書き出しました（ニュース ${payload.counts.news} / 小技 ${payload.counts.tips}` +
      `${drafts > 0 ? ` / 下書き ${drafts} 件は除外` : ''}） → ${path.relative(ROOT, DIST_DIR)}/`
  );
}

main().catch((error) => {
  console.error(`\n❌ ビルド失敗: ${error.message}\n`);
  process.exit(1);
});
