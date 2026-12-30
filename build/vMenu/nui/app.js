(() => {
  const $ = (id) => document.getElementById(id);
  const menu = $('menu');
  const POSITION_KEY = 'vmenu_menu_pos';
  const RESOURCE = typeof GetParentResourceName === 'function' ? GetParentResourceName() : 'vMenu';

  let state = null;
  let rows = [];
  let moving = false;

  function el(tag, className, ...children) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    node.append(...children.filter((c) => c != null));
    return node;
  }

  function flag(node, name, on) {
    if (on) node.dataset[name] = on === true ? '' : on;
    else delete node.dataset[name];
  }

  function post(name, data) {
    return fetch(`https://${RESOURCE}/${name}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=UTF-8' },
      body: typeof data === 'string' ? data : JSON.stringify(data || {}),
    });
  }

  // Drawings

  function svg(box, path) {
    const holder = document.createElement('template');
    holder.innerHTML = `<svg viewBox="0 0 ${box}">${path}</svg>`;
    return holder.content.firstChild;
  }

  const ICONS = {
    info: '<path fill-rule="evenodd" d="M9 0a9 9 0 1 1 0 18A9 9 0 0 1 9 0ZM7.7 7.6v6h2.6v-6H7.7ZM9 3.6a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3Z"/>',
    lock: '<path fill-rule="evenodd" d="M9 1a4.3 4.3 0 0 0-4.3 4.3V8H3.2v9h11.6V8h-1.5V5.300A4.3 4.3 0 0 0 9 1Zm2.200 7H6.800V5.300a2.200 2.200 0 0 1 4.400 0V8Z"/>',
    star: '<path d="m9 1 2.400 5.200 5.600.7-4.100 3.900 1.100 5.600L9 13.600l-5 2.800 1.100-5.600L1 6.900l5.600-.7L9 1Z"/>',
    warning: '<path fill-rule="evenodd" d="M9 1.200 17.700 16.600H.3L9 1.200ZM7.900 6.600v5h2.200v-5H7.900Zm0 6.200v2h2.200v-2H7.900Z"/>',
    tick: '<path d="m2 9.500 2-2 3.200 3.200L14 3.800l2 2-8.800 9L2 9.500Z"/>',
    male: '<path fill-rule="evenodd" d="M10.500 1.500h6v6h-2.200V5.300l-2.700 2.700a5.500 5.500 0 1 1-1.600-1.600l2.700-2.700h-2.200V1.500ZM7 7.700a3.300 3.300 0 1 0 0 6.600 3.300 3.300 0 0 0 0-6.600Z"/>',
    female: '<path fill-rule="evenodd" d="M9 .8a5.300 5.300 0 0 1 1.100 10.500v1.600h2.100V15h-2.100v2.200H7.900V15H5.800v-2.100h2.100v-1.600A5.300 5.300 0 0 1 9 .8Zm0 2.200a3.100 3.100 0 1 0 0 6.200A3.100 3.100 0 0 0 9 3Z"/>',
    car: '<path fill-rule="evenodd" d="M4.500 3.500h9L15.300 8l1.700 1.400V15h-2.600v-1.700H3.600V15H1V9.400L2.700 8l1.800-4.500Zm1.400 1.900L5 7.800h8l-.9-2.400H5.900ZM4.300 9.600a1 1 0 1 0 0 2 1 1 0 0 0 0-2Zm9.400 0a1 1 0 1 0 0 2 1 1 0 0 0 0-2Z"/>',
    gun: '<path d="M1 4h15.500v4H10l-1 2.600H6.800L5.600 15H1.800l1.600-7H1V4Z"/>',
    ammo: '<path d="M3 6.500 4.700 2l1.700 4.500V16H3V6.500Zm4.300 0L9 2l1.700 4.500V16H7.300V6.500Zm4.300 0L13.300 2 15 6.500V16h-3.400V6.500Z"/>',
  };
  const icon = (name) => (ICONS[name] ? el('span', 'icon', svg('18 18', ICONS[name])) : null);
  const chevron = (left) => el('span', left ? 'chevron chevron--left' : 'chevron', svg('8 13', '<path d="m1.700 1.700 4.800 4.800-4.800 4.800"/>'));

  // GTA's text codes: ~r~ and the like colour what follows, ~s~ goes back, ~n~ is a new line.
  const COLOURS = { r: 'r', b: 'b', g: 'g', q: 'g', y: 'y', o: 'o', p: 'p', c: 'm', m: 'm', t: 'm' };

  function write(node, text, lines) {
    node.textContent = '';
    let colour = null;
    String(text ?? '').replace(/<\/?C>/g, '').split(/~([^~\s]*)~/).forEach((part, i) => {
      if (i % 2) {
        const code = part.toLowerCase();
        if (code === 'n') node.append(lines ? document.createElement('br') : ' ');
        else if (code === 's' || code === 'w') colour = null;
        else if (COLOURS[code]) colour = COLOURS[code];
      } else if (part) node.append(colour ? el('span', `c-${colour}`, part) : part);
    });
    return node;
  }

  const rgb = (c) => (c ? `rgb(${c.r}, ${c.g}, ${c.b})` : 'transparent');

  // Options

  function buildRow(item) {
    if (item.type === 'separator') {
      const node = el('div', 'row row--separator', write(el('span'), item.label));
      return { node, item, update() {} };
    }
    const text = el('span');
    const label = el('div', 'row__label', text);
    const end = el('div', 'row__end');
    const node = el('div', 'row', icon(item.leftBadge), label, end);
    write(text, item.label);

    let update = () => {};
    if (item.rightLabel) end.append(write(el('span', 'row__text'), item.rightLabel));

    if (item.type === 'checkbox') {
      const box = el('span', 'box', svg('14 14', '<path d="m2 7.300 3.400 3.400L12 3.800"/>'));
      end.append(box);
      update = (next) => flag(box, 'checked', next.checked);
    } else if (item.type === 'slider') {
      const track = el('span', 'track', el('i'));
      end.append(track);
      update = (next) => track.style.setProperty('--part', next.percent / 100);
    } else if (item.type === 'list') {
      const value = el('span', item.swatch ? 'swatch' : 'value__text');
      end.append(el('span', 'value', chevron(true), value, chevron(false)));
      update = (next, before) => {
        if (next.swatch) {
          value.style.background = rgb(next.swatch);
          return;
        }
        if (before && before.value === next.value) return;
        write(value, next.value);
        flag(value, 'step', false);
        if (!before) return;
        const last = next.count - 1;
        const forward = next.index == null || (before.index === last && next.index === 0) || (next.index > before.index && !(before.index === 0 && next.index === last && last > 1));
        void value.offsetWidth;
        flag(value, 'step', forward ? 'next' : 'previous');
      };
    }
    const badge = icon(item.rightBadge);
    if (badge) end.append(badge);
    if (item.submenu) end.append(chevron(false));
    if (!end.childNodes.length) end.remove();
    flag(node, 'disabled', item.enabled === false);
    update(item, null);
    return { node, label, text, item, update };
  }

  /** Everything that needs the option drawn again. The rest moves in place. */
  const shape = (i) => [i.type, i.label, i.enabled, i.leftBadge, i.rightBadge, i.rightLabel, i.submenu, !!i.swatch].join('\u0001');

  /** A label too long for its row slides along while it is selected. */
  function readLong(row, on) {
    if (!row.label) return;
    flag(row.label, 'long', false);
    if (!on) return;
    row.text.style.maxWidth = 'none';
    const over = row.text.offsetWidth - row.label.clientWidth;
    row.text.style.maxWidth = '';
    if (over <= 1) return;
    row.text.style.setProperty('--shift', `${-over}px`);
    row.text.style.setProperty('--time', `${1400 + over * 14}ms`);
    flag(row.label, 'long', true);
  }

  function renderRows(next, turned) {
    const holder = $('rows');
    if (!next.items.length) {
      holder.replaceChildren(el('div', 'row row--empty', 'Nothing here yet'));
      rows = [];
      return;
    }
    const drawn = next.items.map((item, i) => {
      const row = rows[i];
      if (turned || !row || shape(row.item) !== shape(item)) return buildRow(item);
      row.update(item, row.item);
      row.item = item;
      return row;
    });
    if (drawn.length !== holder.childNodes.length || drawn.some((row, i) => row !== rows[i])) holder.replaceChildren(...drawn.map((row) => row.node));
    drawn.forEach((row, i) => {
      const on = i === next.selected && row.item.type !== 'separator';
      if (on === (row.node.dataset.on !== undefined) && row === rows[i]) return;
      flag(row.node, 'on', on);
      readLong(row, on);
    });
    rows = drawn;
  }

  // Panels under the menu

  function panel(node, data, draw) {
    const text = data ? JSON.stringify(data) : '';
    if (node.dataset.shown === text) return;
    node.dataset.shown = text;
    node.hidden = !data;
    if (data) draw(node, data);
  }

  const drawDescription = (node, text) => write(node, text, true);

  function drawStats(node, stats) {
    node.replaceChildren(...stats.map((stat) => {
      const more = el('i', 'more');
      const base = el('i');
      more.style.setProperty('--part', stat.upgraded / 100);
      base.style.setProperty('--part', stat.percent / 100);
      return el('div', 'stat', stat.label, el('span', 'track', more, base));
    }));
  }

  function drawColours(node, { swatches, index }) {
    if (node.childNodes.length !== swatches.length) node.replaceChildren(...swatches.map(() => el('i')));
    swatches.forEach((colour, i) => {
      node.childNodes[i].style.background = rgb(colour);
      flag(node.childNodes[i], 'on', i === index);
    });
  }

  // The menu

  function setAccent(colour) {
    if (colour) document.documentElement.style.setProperty('--accent', rgb(colour));
  }

  function setMenu(next) {
    const opened = !state || menu.hidden || menu.dataset.leaving !== undefined;
    const turned = opened || next.id !== state.id;
    const cursor = $('cursor');
    if (opened) {
      clearTimeout(leaving);
      flag(menu, 'leaving', false);
      menu.hidden = false;
    }
    setAccent(next.accent);
    menu.dataset.side = next.side;
    write($('title'), next.title);
    $('counter').textContent = `${next.pretext.replace(/~[^~]*~/g, '')}${next.position} / ${next.total}`;

    if (turned) cursor.style.transition = 'none';
    cursor.style.setProperty('--at', next.selected);
    flag(cursor, 'off', !next.items.length || next.items[next.selected]?.type === 'separator');
    renderRows(next, turned);
    if (turned) {
      void cursor.offsetWidth;
      cursor.style.transition = '';
      const body = $('body');
      flag(body, 'turn', false);
      if (!opened) {
        void body.offsetWidth;
        flag(body, 'turn', next.depth < state.depth ? 'out' : 'in');
      }
    }

    const shown = next.items.length;
    const bar = $('scroll');
    bar.hidden = next.total <= shown;
    bar.firstChild.style.height = `${(shown / next.total) * 100}%`;
    bar.firstChild.style.top = `${(next.offset / next.total) * 100}%`;

    panel($('stats'), next.stats, drawStats);
    panel($('colours'), next.colours, drawColours);
    panel($('description'), next.description.replace(/~[^~]*~/g, '').trim() && next.description, drawDescription);

    state = next;
    showHints();
  }

  let leaving = 0;
  function hideMenu() {
    if (menu.hidden || moving) return;
    flag(menu, 'leaving', true);
    clearTimeout(leaving);
    leaving = setTimeout(() => { menu.hidden = true; flag(menu, 'leaving', false); showHints(); }, 130);
    showHints();
  }

  // Key hints

  const KEY_CODES = {
    'Mouse Left': [108], 'Mouse Right': [109], 'Mouse Up': [110], 'Mouse Down': [111], 'Mouse Left / Right': [112],
    'Mouse Up / Down': [113], Mouse: [114], 'Scroll Up': [115], 'Scroll Down': [116], 'Mouse Wheel': [117],
    'Num -': [130], 'Num +': [131], 'Num .': [132, 147], 'Num /': [133, 148], 'Num *': [134, 149], 'Num Enter': [135], 'Num =': [146],
    Up: [194], Down: [195], Left: [196], Right: [197], Delete: [198, 202, 205, 208, 210, 213], Esc: [199, 203],
    Insert: [200, 206, 211, 214], End: [201, 204, 207, 209, 212, 215], '"': [216], '`': [217],
    'Left Shift': [1000, 1038, 1072, 1076], 'Right Shift': [1001, 1039, 1073, 1077], Tab: [1002], Enter: [1003, 1040, 150], Backspace: [1004],
    'Print Screen': [1005, 1020, 1029, 1041, 1052, 1063], 'Scroll Lock': [1006, 1021, 1030, 1042, 1053, 1064], Pause: [1007, 1043, 1054, 1065],
    Home: [1008, 1022, 1031, 1044, 1055, 1066], 'Page Up': [1009, 1023, 1032, 1045, 1056, 1067], 'Page Down': [1010, 1024, 1033, 1046, 1057, 1068],
    'Num Lock': [1011, 1025, 1034, 1047, 1058, 1069], 'Caps Lock': [1012, 1026, 1035, 1048, 1059, 1070], 'Left Ctrl': [1013, 1027, 1036, 1049, 1060],
    'Right Ctrl': [1014, 1028, 1037, 1050, 1061], 'Left Alt': [1015, 1074], 'Right Alt': [1016, 1051, 1075], Menu: [1017, 1062, 1071],
    'Left Win': [1018], 'Right Win': [1019], Space: [2000],
  };
  const KEYS = {};
  Object.entries(KEY_CODES).forEach(([name, codes]) => codes.forEach((code) => { KEYS[code] = name; }));
  for (let i = 0; i < 8; i++) KEYS[100 + i] = `Mouse ${i + 1}`;
  for (let i = 0; i < 24; i++) KEYS[170 + i] = `F${i + 1}`;
  for (let i = 0; i < 10; i++) KEYS[136 + i] = `Num ${i}`;

  /** GTA's own key codes, such as b_199 or t_W%b_1000, as names. */
  function keyNames(raw) {
    return String(raw ?? '').replace(/~/g, '').split('%').map((piece) => {
      const code = /^b_(\d+)$/.exec(piece);
      if (code) return KEYS[code[1]];
      const text = /^t_(.+)$/.exec(piece);
      return text && (text[1].length === 1 ? text[1].toUpperCase() : text[1]);
    }).filter(Boolean);
  }

  /** Controller buttons by GTA control. */
  const PAD = { 201: 'A', 202: 'B', 177: 'B', 22: 'X', 179: 'X', 214: 'X', 21: 'A', 30: 'LS', 31: 'LS', 107: 'LS', 152: 'LB', 153: 'RB', 44: 'RB', 20: 'Down', 74: 'Right' };
  const SHAPES = { A: 'round', B: 'round', X: 'round', Y: 'round', LS: 'stick', LB: 'left', RB: 'right' };
  const ARROWS = { Up: 0, Right: 90, Down: 180, Left: 270 };

  function keycap(name, pad) {
    const cap = el('kbd', '', name);
    if (name in ARROWS) {
      const arrow = svg('11 11', '<path d="M5.500 1 10.500 9.500H.5Z"/>');
      arrow.style.transform = `rotate(${ARROWS[name]}deg)`;
      cap.replaceChildren(arrow);
      cap.setAttribute('aria-label', name);
    }
    if (pad) cap.dataset.pad = SHAPES[name] || 'plain';
    return cap;
  }

  const groups = new Map();
  let hintsShown = '';
  const ACCEPT = 201;
  const CANCEL = 202;

  function menuHints() {
    const item = state.items[state.selected];
    const usable = item && item.enabled !== false && item.type !== 'separator';
    const list = [];
    if (state.total > 1) list.push({ keys: ['Up', 'Down'], label: 'Navigate' });
    if (usable && (item.type === 'list' || item.type === 'slider')) list.push({ keys: ['Left', 'Right'], label: 'Change' });
    state.hints.forEach((hint) => {
      let { label } = hint;
      if (hint.control === ACCEPT && /^select$/i.test(label)) {
        if (!usable) return;
        if (item.submenu) label = 'Open';
        else if (item.type === 'checkbox') label = item.checked ? 'Turn off' : 'Turn on';
      }
      if (hint.control === CANCEL && /^back$/i.test(label) && !state.depth) label = 'Close';
      list.push({ ...hint, label });
    });
    return list;
  }

  function showHints() {
    const open = state && !menu.hidden && menu.dataset.leaving === undefined;
    let list = [];
    let pad = false;
    if (moving) list = [{ keys: ['Mouse Left'], label: 'Drag to move' }, { keys: ['R'], label: 'Reset' }, { keys: ['Enter'], label: 'Save' }];
    else {
      if (open && state.hints.length) {
        list = menuHints();
        pad = state.pad;
      }
      groups.forEach((group, name) => {
        // Noclip's keys would push the menu's own off the screen.
        if (open && name === 'noclip') return;
        list = list.concat(group.hints);
        pad = pad || group.pad;
      });
    }
    const ready = list.map((hint) => {
      const button = pad && !hint.keys && PAD[hint.control];
      return { label: hint.label, keys: button ? [button] : hint.keys || keyNames(hint.key) };
    }).filter((hint) => hint.keys.length);

    const text = JSON.stringify([pad, ready]);
    if (text === hintsShown) return;
    hintsShown = text;
    const footer = $('hints');
    const old = new Map([...footer.children].map((node) => [node.dataset.text, node]));
    footer.replaceChildren(...ready.map((hint) => {
      const id = JSON.stringify([pad, hint]);
      if (old.has(id)) return old.get(id);
      const node = el('span', 'hint', ...hint.keys.map((key) => keycap(key, pad)), write(el('span'), hint.label));
      node.dataset.text = id;
      // A hint that only changed its words should not fly in again.
      if ([...old.keys()].some((key) => JSON.stringify(JSON.parse(key)[1].keys) === JSON.stringify(hint.keys))) node.style.animation = 'none';
      return node;
    }));
  }

  // Sounds

  const SOUNDS = ['move', 'change', 'select', 'back'];
  const VOLUME = 0.8;
  const buffers = {};
  let audio = null;
  let gain = null;
  const played = {};

  function loadSounds() {
    audio = new AudioContext({ latencyHint: 'interactive' });
    gain = audio.createGain();
    gain.connect(audio.destination);
    SOUNDS.forEach((name) => fetch(`sounds/${name}.wav`)
      .then((r) => r.arrayBuffer())
      .then((data) => audio.decodeAudioData(data))
      .then((buffer) => { buffers[name] = buffer; })
      .catch((error) => console.warn(`Sound ${name} did not load`, error)));
  }

  function play(name, volume) {
    const denied = name === 'deny';
    const buffer = buffers[denied ? 'move' : name];
    const now = performance.now();
    if (!buffer || now - (played[name] ?? -99) < 45) return;
    played[name] = now;
    if (audio.state === 'suspended') audio.resume();
    gain.gain.value = volume * VOLUME;
    const source = audio.createBufferSource();
    source.buffer = buffer;
    // Nothing happened: the same tap, lower.
    source.playbackRate.value = denied ? 0.6 : name === 'move' || name === 'change' ? 0.97 + Math.random() * 0.06 : 1;
    source.connect(gain);
    source.start();
  }

  // Moving the menu

  let drag = null;

  function place(position) {
    flag(menu, 'placed', !!position);
    menu.style.left = position ? `${position.x}%` : '';
    menu.style.top = position ? `${position.y}%` : '';
  }

  function savedPosition() {
    try {
      const saved = JSON.parse(localStorage.getItem(POSITION_KEY));
      return saved && typeof saved.x === 'number' && typeof saved.y === 'number' ? saved : null;
    } catch {
      return null;
    }
  }

  // The left stick moves the menu while it is being placed.
  let freePad = null;
  function movePad(on) {
    if (freePad) freePad();
    freePad = null;
    window.NsrpPad?.focus(on);
    if (!on) return;
    const key = (name) => dispatchEvent(new KeyboardEvent('keydown', { key: name }));
    let at = null;
    freePad = window.NsrpPad?.claim({
      hints: [['LS', 'Move'], ['A', 'Save'], ['X', 'Reset'], ['B', 'Done']],
      press(button) {
        if (button === 'a' || button === 'b') key('Enter');
        else if (button === 'x') { at = null; key('r'); }
      },
      stick({ x, y, dt }) {
        if (!x && !y) {
          if (at) localStorage.setItem(POSITION_KEY, JSON.stringify(at.spot));
          at = null;
          return true;
        }
        const box = menu.getBoundingClientRect();
        at = at || { x: box.left, y: box.top };
        at.x = Math.min(innerWidth - menu.offsetWidth, Math.max(0, at.x + x * dt * innerHeight * 0.7));
        at.y = Math.min(innerHeight - menu.offsetHeight, Math.max(0, at.y + y * dt * innerHeight * 0.7));
        at.spot = { x: settle(at.x, menu.offsetWidth, innerWidth), y: settle(at.y, menu.offsetHeight, innerHeight) };
        place(at.spot);
        return true;
      },
    }) || null;
  }

  function setMoving(on) {
    if (on === moving) return;
    moving = on;
    drag = null;
    $('mover').hidden = !on;
    flag(menu, 'moving', on);
    if (on) {
      clearTimeout(leaving);
      flag(menu, 'leaving', false);
      menu.hidden = !state;
      showHints();
    } else hideMenu();
    movePad(on);
  }

  /** Keeps the menu on the screen, and lets it catch on the middle. */
  function settle(at, size, room) {
    const middle = (room - size) / 2;
    const caught = Math.abs(at - middle) <= 12 ? middle : at;
    return (Math.max(0, Math.min(caught, Math.max(0, room - size))) / room) * 100;
  }

  $('mover').addEventListener('pointerdown', (e) => {
    const { left, top } = menu.getBoundingClientRect();
    drag = { x: e.clientX - left, y: e.clientY - top, last: null };
    e.target.setPointerCapture(e.pointerId);
  });
  $('mover').addEventListener('pointermove', (e) => {
    if (!drag) return;
    drag.last = { x: settle(e.clientX - drag.x, menu.offsetWidth, innerWidth), y: settle(e.clientY - drag.y, menu.offsetHeight, innerHeight) };
    place(drag.last);
  });
  const drop = () => {
    if (drag?.last) localStorage.setItem(POSITION_KEY, JSON.stringify(drag.last));
    drag = null;
  };
  $('mover').addEventListener('pointerup', drop);
  $('mover').addEventListener('pointercancel', drop);

  // Import and export

  const storage = $('storage');

  function openStorage(data) {
    $('output').value = JSON.stringify(data);
    $('copy').textContent = 'Copy';
    $('error').hidden = true;
    storage.hidden = false;
    window.NsrpPad?.focus(true);
  }

  function closeStorage() {
    storage.hidden = true;
    window.NsrpPad?.focus(false);
    post('disableImportExportNUI', { close: true });
  }

  $('storage-close').addEventListener('click', closeStorage);
  $('copy').addEventListener('click', () => {
    $('output').select();
    $('copy').textContent = document.execCommand('copy') ? 'Copied' : 'Press Ctrl + C to copy';
  });
  $('accept').addEventListener('change', (e) => { $('import-button').disabled = !e.target.checked; });
  $('import-file').addEventListener('change', (e) => { $('file-name').textContent = e.target.files[0]?.name || 'Or choose a .json file'; });
  $('import').addEventListener('submit', async (e) => {
    e.preventDefault();
    const file = $('import-file').files[0];
    const text = (file ? await file.text() : $('import-data').value).trim();
    let problem = text ? '' : 'Paste your exported data or choose a file first.';
    if (text) {
      try {
        JSON.parse(text);
      } catch {
        problem = 'That is not valid exported data. Copy all of it and try again.';
      }
    }
    $('error').textContent = problem;
    $('error').hidden = !problem;
    if (problem) return;
    await post('importData', text);
    storage.hidden = true;
    window.NsrpPad?.focus(false);
  });

  addEventListener('keydown', (e) => {
    if (moving) {
      if (e.key === 'Enter' || e.key === 'Escape') {
        setMoving(false);
        post('moveMenuDone');
      } else if (e.key === 'r' || e.key === 'R' || e.key === 'Backspace') {
        localStorage.removeItem(POSITION_KEY);
        place(null);
      }
    } else if (!storage.hidden && e.key === 'Escape') closeStorage();
  });

  addEventListener('message', ({ data }) => {
    if (!data || typeof data !== 'object') return;
    switch (data.action) {
      case 'setMenu': return setMenu(data.state);
      case 'setVisible': return data.visible ? undefined : hideMenu();
      case 'setAccent': return setAccent(data.accent);
      case 'setHints':
        if (data.hints.length) groups.set(data.group, data);
        else groups.delete(data.group);
        return showHints();
      case 'sound': return play(data.name, data.volume);
      case 'moveMenu': return setMoving(!!data.enabled);
      // vMenu sends its saved data without an action.
      default: if (data.saved_vehicles !== undefined) openStorage(data);
    }
  });

  place(savedPosition());
  loadSounds();

  // The character editor uses these too.
  window.VMenu = { el, flag, post, svg, play };
})();
