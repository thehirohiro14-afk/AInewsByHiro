/**
 * 依存パッケージなしの軽量 Markdown → HTML 変換。
 * 社内向け記事で使う範囲（見出し / リスト / 表 / コード / 引用 / 強調 / リンク）に絞っている。
 */

const ESCAPE_MAP = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

// インラインコードの退避に使う番兵。本文に現れず、HTML エスケープでも変化しない文字を選ぶ。
const SLOT = String.fromCharCode(0);

export function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (ch) => ESCAPE_MAP[ch]);
}

/** 見出しから URL アンカー用の id を作る（日本語はそのまま残す） */
function slugifyHeading(text) {
  return text
    .toLowerCase()
    .replace(/<[^>]+>/g, '')
    .replace(/[^\p{Letter}\p{Number}\s-]/gu, '')
    .trim()
    .replace(/\s+/g, '-');
}

/** インライン記法（コード / 強調 / リンク / 打ち消し）を変換する */
function renderInline(raw) {
  // インラインコードを先に退避しておき、中身が他の記法として解釈されるのを防ぐ
  const codeSlots = [];
  let text = String(raw).replace(/`([^`]+)`/g, (_, code) => {
    codeSlots.push(`<code>${escapeHtml(code)}</code>`);
    return `${SLOT}${codeSlots.length - 1}${SLOT}`;
  });

  text = escapeHtml(text);

  // 画像 → リンク → 強調 の順に処理する
  text = text.replace(
    /!\[([^\]]*)\]\(([^)\s]+)(?:\s+&quot;([^&]*)&quot;)?\)/g,
    (_, alt, src, title) =>
      `<img src="${src}" alt="${alt}"${title ? ` title="${title}"` : ''} loading="lazy">`
  );

  text = text.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, href) => {
    const external = /^https?:\/\//.test(href);
    const attrs = external ? ' target="_blank" rel="noopener noreferrer"' : '';
    return `<a href="${href}"${attrs}>${label}</a>`;
  });

  text = text.replace(/\*\*\*([^*]+)\*\*\*/g, '<strong><em>$1</em></strong>');
  text = text.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  text = text.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
  text = text.replace(/~~([^~]+)~~/g, '<del>$1</del>');

  // 裸の URL（すでに <a href="..."> になっているものは対象外）
  text = text.replace(/(^|[\s(])(https?:\/\/[^\s<)"]+)/g, (_, lead, url) => {
    return `${lead}<a href="${url}" target="_blank" rel="noopener noreferrer">${url}</a>`;
  });

  return text.replace(
    new RegExp(`${SLOT}(\\d+)${SLOT}`, 'g'),
    (_, index) => codeSlots[Number(index)]
  );
}

const CALLOUT_LABELS = {
  NOTE: { label: 'メモ', kind: 'note' },
  TIP: { label: 'ヒント', kind: 'tip' },
  IMPORTANT: { label: '重要', kind: 'important' },
  WARNING: { label: '注意', kind: 'warning' },
  CAUTION: { label: '要確認', kind: 'warning' },
};

/** 連続した引用行を、通常の引用文または GitHub 風のコールアウトに変換する */
function renderBlockquote(lines) {
  const body = lines.map((line) => line.replace(/^>\s?/, ''));
  const calloutMatch = body[0]?.match(/^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*(.*)$/i);

  if (calloutMatch) {
    const meta = CALLOUT_LABELS[calloutMatch[1].toUpperCase()];
    const rest = [calloutMatch[2], ...body.slice(1)].filter((line) => line.trim() !== '');
    return (
      `<div class="callout callout--${meta.kind}">` +
      `<p class="callout__title">${meta.label}</p>` +
      renderBlocks(rest) +
      '</div>'
    );
  }

  return `<blockquote>${renderBlocks(body)}</blockquote>`;
}

/** ヘッダ行 + 区切り行 + データ行 からなる表を変換する */
function renderTable(lines) {
  const toCells = (line) =>
    line
      .replace(/^\s*\|/, '')
      .replace(/\|\s*$/, '')
      .split('|')
      .map((cell) => cell.trim());

  const aligns = toCells(lines[1]).map((spec) => {
    if (/^:-+:$/.test(spec)) return ' style="text-align:center"';
    if (/^-+:$/.test(spec)) return ' style="text-align:right"';
    return '';
  });

  const head = toCells(lines[0])
    .map((cell, i) => `<th${aligns[i] ?? ''}>${renderInline(cell)}</th>`)
    .join('');

  const rows = lines
    .slice(2)
    .map((line) => {
      const cells = toCells(line)
        .map((cell, i) => `<td${aligns[i] ?? ''}>${renderInline(cell)}</td>`)
        .join('');
      return `<tr>${cells}</tr>`;
    })
    .join('');

  return `<div class="table-scroll"><table><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table></div>`;
}

function isTableStart(lines, index) {
  const separator = lines[index + 1] ?? '';
  return (
    (lines[index] ?? '').includes('|') &&
    separator.includes('-') &&
    separator.includes('|') &&
    /^\s*\|?[\s:|-]+$/.test(separator)
  );
}

/** リスト項目のインデント段数（スペース 2 つ、またはタブ 1 つで 1 段） */
function indentLevel(line) {
  const lead = line.match(/^[\t ]*/)[0];
  return Math.floor(lead.replace(/\t/g, '  ').length / 2);
}

/**
 * 連続したリスト行をネスト込みで変換する。
 * @param items { level, ordered, text } の配列
 * @returns [html, 次に処理すべき添字]
 */
function renderList(items, startIndex, level) {
  const ordered = items[startIndex].ordered;
  const parts = [];
  let i = startIndex;

  while (i < items.length && items[i].level >= level) {
    if (items[i].level > level) {
      const [nested, nextIndex] = renderList(items, i, items[i].level);
      if (parts.length === 0) {
        // 直前の項目がない（いきなり深い階層で始まった）場合はそのまま並べる
        parts.push(nested);
      } else {
        parts[parts.length - 1] = parts[parts.length - 1].replace(/<\/li>$/, `${nested}</li>`);
      }
      i = nextIndex;
      continue;
    }
    if (items[i].ordered !== ordered) break;

    const task = items[i].text.match(/^\[([ xX])\]\s+(.*)$/);
    if (task) {
      const checked = task[1].toLowerCase() === 'x' ? ' checked' : '';
      parts.push(
        `<li class="task"><input type="checkbox" disabled${checked}> ${renderInline(task[2])}</li>`
      );
    } else {
      parts.push(`<li>${renderInline(items[i].text)}</li>`);
    }
    i += 1;
  }

  const tag = ordered ? 'ol' : 'ul';
  return [`<${tag}>${parts.join('')}</${tag}>`, i];
}

/** ブロック要素をまとめて変換する。見出しは headings 配列に集める（目次用） */
function renderBlocks(lines, headings) {
  const html = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (line.trim() === '') {
      i += 1;
      continue;
    }

    // コードブロック
    const fence = line.match(/^\s*```+\s*([\w+-]*)\s*$/);
    if (fence) {
      const lang = fence[1] ?? '';
      const buffer = [];
      i += 1;
      while (i < lines.length && !/^\s*```+\s*$/.test(lines[i])) {
        buffer.push(lines[i]);
        i += 1;
      }
      i += 1;
      const langAttr = lang ? ` class="language-${lang}" data-lang="${lang}"` : '';
      html.push(`<pre><code${langAttr}>${escapeHtml(buffer.join('\n'))}</code></pre>`);
      continue;
    }

    // 水平線
    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      html.push('<hr>');
      i += 1;
      continue;
    }

    // 見出し
    const heading = line.match(/^(#{1,6})\s+(.*)$/);
    if (heading) {
      const level = heading[1].length;
      const inner = renderInline(heading[2]);
      const id = slugifyHeading(heading[2]);
      if (headings && (level === 2 || level === 3)) {
        headings.push({ level, id, text: heading[2].replace(/[`*_]/g, '') });
      }
      html.push(`<h${level} id="${id}">${inner}</h${level}>`);
      i += 1;
      continue;
    }

    // 引用 / コールアウト
    if (/^>\s?/.test(line)) {
      const buffer = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) {
        buffer.push(lines[i]);
        i += 1;
      }
      html.push(renderBlockquote(buffer));
      continue;
    }

    // 表
    if (isTableStart(lines, i)) {
      const buffer = [];
      while (i < lines.length && lines[i].includes('|') && lines[i].trim() !== '') {
        buffer.push(lines[i]);
        i += 1;
      }
      html.push(renderTable(buffer));
      continue;
    }

    // リスト
    if (/^[\t ]*([-*+]|\d+\.)\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^[\t ]*([-*+]|\d+\.)\s+/.test(lines[i])) {
        const match = lines[i].match(/^[\t ]*([-*+]|\d+\.)\s+(.*)$/);
        items.push({
          level: indentLevel(lines[i]),
          ordered: /\d/.test(match[1]),
          text: match[2],
        });
        i += 1;
      }
      const [listHtml] = renderList(items, 0, items[0].level);
      html.push(listHtml);
      continue;
    }

    // 段落（空行または他のブロック開始まで）
    const paragraph = [];
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !/^(#{1,6}\s|>\s?|\s*```)/.test(lines[i]) &&
      !/^[\t ]*([-*+]|\d+\.)\s+/.test(lines[i]) &&
      !/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(lines[i]) &&
      !isTableStart(lines, i)
    ) {
      paragraph.push(lines[i].trim());
      i += 1;
    }
    if (paragraph.length > 0) {
      html.push(`<p>${renderInline(paragraph.join('\n')).replace(/\n/g, '<br>')}</p>`);
    }
  }

  return html.join('\n');
}

/**
 * Markdown 本文を HTML に変換する。
 * @returns {{ html: string, headings: Array<{level:number,id:string,text:string}>, plain: string }}
 */
export function renderMarkdown(source) {
  const headings = [];
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const html = renderBlocks(lines, headings);
  return { html, headings, plain: toPlainText(source) };
}

/** 検索インデックス用に、記法を落としたテキストを作る */
export function toPlainText(source) {
  return source
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[#>*_~`|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
