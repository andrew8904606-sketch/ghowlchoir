import design from './assets/layout.js';

const root = document.getElementById('concert');
const compact = window.matchMedia('(max-width: 767px)');

function create(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function hotspot(path, label, [left, top, width, height]) {
  const link = create('a', 'hotspot');
  link.href = path;
  link.append(create('span', 'sr-only', label));
  for (const [key, value] of Object.entries({left, top, width, height})) {
    link.style.setProperty('--' + key, value);
  }
  return link;
}

function illustration(mode, name, width, height) {
  const image = create('img');
  image.src = `./assets/${mode}-${name}.webp`;
  image.alt = '';
  image.width = width * 2;
  image.height = height * 2;
  image.decoding = name === 'hero' ? 'sync' : 'async';
  return image;
}

function score() {
  const section = create('section', 'score');
  section.id = 'programme';
  section.setAttribute('aria-labelledby', 'programme-title');
  const title = create('h2', 'score-title', '节目单');
  title.id = 'programme-title';
  const groups = create('div', 'score-groups');
  let start = 1;

  for (const {title, rows} of design.music) {
    const group = create('section', 'score-group');
    group.append(create('h3', '', title));
    const pieces = create('ol', 'score-list');
    pieces.start = start;
    for (const {title, type, parts} of rows) {
      const row = create('li', 'score-row');
      const piece = create('div', 'score-piece');
      piece.append(create('span', '', title));
      if (parts) piece.append(create('small', 'score-parts', parts));
      row.append(piece);
      if (type) row.append(create('span', 'score-type', type));
      pieces.append(row);
    }
    start += rows.length;
    group.append(pieces);
    groups.append(group);
  }

  const encore = create('aside', 'score-encore');
  encore.append(
    create('h3', '', '还有安可'),
    create('p', '', '曲目留到现场揭晓。'),
  );
  section.append(title, groups, encore);
  return section;
}

function render() {
  const mode = compact.matches ? 'mobile' : 'desktop';
  const layout = design[mode];
  const {hero, footer, nav, links} = layout.page;
  const frame = create('div', 'layout layout-' + mode);
  frame.style.setProperty('--design-width', layout.width);

  const cover = create('header', 'cover');
  cover.append(
    create('h1', 'sr-only', '音有爱 · 2027 新年音乐会'),
    create('p', 'sr-only', '中山大学东校园合唱团与交响乐团。12 月 19 日，周六 19:30，化学材料综合楼 B101。'),
    illustration(mode, 'hero', layout.width, hero),
  );
  const qr = create('img', 'consultation-qr');
  qr.src = './assets/consultation-qr.png';
  qr.alt = '音有爱新年音乐会观众咨询群微信二维码';
  qr.width = 886;
  qr.height = 886;
  const consultation = create('figure', 'consultation');
  const caption = create('figcaption');
  caption.append(
    create('strong', '', '演出咨询群'),
    create('span', '', '11 月 25 日前有效'),
  );
  consultation.append(qr, caption);
  cover.append(consultation);
  if (nav) cover.append(hotspot('#programme', '查看节目单', nav));

  const closing = create('footer', 'closing');
  closing.append(
    create('h2', 'sr-only', '演出信息'),
    create('p', 'sr-only', '主办：共青团中山大学委员会、中山大学化学学院、中山大学计算机学院。承办：中山大学合唱团（东校区）、中山大学交响乐团（东校区）。指导：中山大学艺术学院。'),
    create('h2', 'sr-only', '演出回顾'),
    illustration(mode, 'footer', layout.width, footer),
  );
  for (const {title, bvid, box} of links) {
    closing.append(hotspot(`https://www.bilibili.com/video/${bvid}/`, `在 B 站观看《${title}》`, box));
  }
  frame.append(cover, score(), closing);
  root.replaceChildren(frame);
}

compact.addEventListener('change', render);
render();
