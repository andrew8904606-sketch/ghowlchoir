import design from './assets/layout.js';
import notes from './programme-notes.js';

const root = document.getElementById('concert');
const compact = window.matchMedia('(max-width: 767px)');
const selections = { mobile: new Map(), desktop: new Map() };

function create(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function useInk(node, [sprite, x, y, , height], images, top = 0, length = height) {
  node.classList.add('ink');
  node.style.setProperty('--sprite', `url("./assets/${sprite}.webp")`);
  node.style.setProperty('--sprite-width', images[sprite]);
  node.style.setProperty('--x', x);
  node.style.setProperty('--y', y + top);
  node.style.setProperty('--height', length);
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

function track(mode, images, item, states, id) {
  const block = create('div');
  const button = create('button');
  button.type = 'button';
  button.id = 'track-' + id;
  button.setAttribute('aria-controls', 'intro-' + id);
  button.append(create('span', 'sr-only', item.type ? `${item.title}，${item.type}` : item.title));
  const panel = create('div', 'programme-note');
  panel.id = 'intro-' + id;
  const note = notes[item.title];
  if (item.parts && mode === 'mobile') {
    panel.append(create('p', 'note-parts', item.parts));
  }
  panel.append(create('p', '', note.text));
  block.append(button, panel);

  const setExpanded = expanded => {
    const appearance = expanded ? states.open : states.closed;
    const [, , , , height, split] = appearance;
    useInk(button, appearance, images, 0, expanded ? split : height);
    panel.classList.toggle('concealed', !expanded);
    button.setAttribute('aria-expanded', String(expanded));
  };

  setExpanded(selections[mode].get(id) ?? states.opened);
  button.addEventListener('click', () => {
    const expanded = button.getAttribute('aria-expanded') === 'false';
    selections[mode].set(id, expanded);
    setExpanded(expanded);
  });
  return block;
}

function score(mode, {lanes, images}) {
  const section = create('section', 'score');
  section.id = 'programme';
  section.setAttribute('aria-labelledby', 'programme-title');
  const title = create('h2', 'sr-only', '节目单');
  title.id = 'programme-title';
  section.append(title);

  for (const {width, groups} of lanes) {
    const lane = create('div', 'lane');
    lane.style.setProperty('--width', width);
    for (const {chapter, header, rows} of groups) {
      const {title, rows: titles} = design.music[chapter];
      const heading = create('h3');
      heading.style.margin = '0';
      heading.append(create('span', 'sr-only', title));
      useInk(heading, header, images);
      const group = create('div');
      group.append(heading);
      rows.forEach((states, index) => {
        group.append(track(mode, images, titles[index], states, `${chapter}-${index}`));
      });
      lane.append(group);
    }
    section.append(lane);
  }
  section.append(create('h3', 'hidden-tracks', '隐藏曲目'));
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
  frame.append(cover, score(mode, layout), closing);
  root.replaceChildren(frame);
}

compact.addEventListener('change', render);
render();
