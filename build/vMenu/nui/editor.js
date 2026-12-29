// The character editor. MpPedEditor.cs opens it, answers every change with how the ped looks now, and
// moves the camera. Pictures and names of clothes come from client/editor.lua.
(() => {
  const { el, flag, post, svg, play } = window.VMenu;
  const root = document.getElementById('editor');
  const FAVOURITES = 'vmenu_editor_favourites';

  let data = null;      // what there is to choose from
  let values = null;    // what the ped has now
  let clothing = { labels: {}, staff: false };
  let tab = null;
  let category = null;
  let search = '';
  let onlyFavourites = false;
  let onlyTag = '';
  let changed = false;
  let asked = 0;        // changes sent, so that an old answer never undoes a newer choice
  let volume = 0.8;
  let ui = {};
  let tiles = [];
  const last = {};      // the category each tab was left on

  let favourites;
  try {
    favourites = new Set(JSON.parse(localStorage.getItem(FAVOURITES)) || []);
  } catch {
    favourites = new Set();
  }

  // What can be changed

  const EYES = ['Green', 'Emerald', 'Light blue', 'Ocean blue', 'Light brown', 'Dark brown', 'Hazel', 'Dark grey', 'Light grey', 'Pink', 'Yellow', 'Purple', 'Blackout', 'Shades of grey', 'Tequila sunrise', 'Atomic', 'Warp', 'ECola', 'Space ranger', 'Ying yang', 'Bullseye', 'Lizard', 'Dragon', 'Extra terrestrial', 'Goat', 'Smiley', 'Possessed', 'Demon', 'Infected', 'Alien', 'Undead', 'Zombie'];
  const MOODS = ['Normal', 'Happy', 'Angry', 'Focused', 'Injured', 'Stressed', 'Smug', 'Sulking'];

  // Each feature, with what the two ends of its slider do.
  const FEATURES = [
    ['Nose width', 'Narrow', 'Wide'], ['Nose tip height', 'High', 'Low'], ['Nose length', 'Long', 'Short'],
    ['Nose bridge', 'Curved out', 'Curved in'], ['Nose tip angle', 'Up', 'Down'], ['Nose twist', 'Left', 'Right'],
    ['Brow height', 'High', 'Low'], ['Brow depth', 'In', 'Out'],
    ['Cheekbone height', 'High', 'Low'], ['Cheekbone width', 'Narrow', 'Wide'], ['Cheek fullness', 'Full', 'Hollow'],
    ['Eye opening', 'Wide', 'Narrow'], ['Lip fullness', 'Full', 'Thin'],
    ['Jaw width', 'Narrow', 'Wide'], ['Jaw shape', 'Round', 'Square'],
    ['Chin height', 'High', 'Low'], ['Chin length', 'In', 'Out'], ['Chin width', 'Pointed', 'Square'], ['Chin dimple', 'None', 'Deep'],
    ['Neck thickness', 'Thin', 'Thick'],
  ];

  const part = (id, label, view, extra) => ({ id, label, view, kind: 'part', ...extra });
  const overlay = (index, label, view, extra) => ({ id: `o${index}`, index, label, view, kind: 'overlay', ...extra });
  const features = (id, label, list) => ({ id, label, view: 'head', kind: 'features', list });
  const tattoos = (index, label, view) => ({ id: `t${index}`, index, label, view, kind: 'tattoo' });

  const TABS = [
    { id: 'face', label: 'Face', categories: [
      { id: 'mother', label: 'Mother', view: 'head', kind: 'parent' },
      { id: 'father', label: 'Father', view: 'head', kind: 'parent' },
      { id: 'eyes', label: 'Eye colour', view: 'head', kind: 'eyes' },
      { id: 'mood', label: 'Expression', view: 'head', kind: 'mood' },
    ] },
    { id: 'features', label: 'Features', categories: [
      features('nose', 'Nose', [0, 1, 2, 3, 4, 5]),
      features('eyesbrows', 'Eyes and brows', [11, 6, 7]),
      features('cheeks', 'Cheeks', [8, 9, 10]),
      features('jaw', 'Lips and jaw', [12, 13, 14]),
      features('chin', 'Chin and neck', [15, 16, 17, 18, 19]),
    ] },
    { id: 'overlays', label: 'Overlays', categories: [
      overlay(0, 'Blemishes', 'head'), overlay(3, 'Ageing', 'head'), overlay(6, 'Complexion', 'head'),
      overlay(7, 'Sun damage', 'head'), overlay(9, 'Freckles', 'head'), overlay(11, 'Body marks', 'upper'),
      overlay(4, 'Make-up', 'head', { colours: 'makeupColours' }), overlay(5, 'Blush', 'head', { colours: 'makeupColours' }),
      overlay(8, 'Lipstick', 'head', { colours: 'makeupColours' }),
    ] },
    { id: 'hair', label: 'Hair', categories: [
      { id: 'hair', label: 'Hairstyle', view: 'head', kind: 'hair' },
      overlay(2, 'Eyebrows', 'head', { colours: 'hairColours' }),
      overlay(1, 'Facial hair', 'head', { colours: 'hairColours', men: true }),
      overlay(10, 'Chest hair', 'upper', { colours: 'hairColours', men: true }),
    ] },
    { id: 'apparel', label: 'Apparel', categories: [
      part('c11', 'Tops', 'upper'), part('c8', 'Undershirts', 'upper'), part('c3', 'Arms and gloves', 'upper'),
      part('c4', 'Trousers', 'lower'), part('c6', 'Shoes', 'feet'),
      part('c9', 'Body armour', 'upper', { none: 0 }), part('c5', 'Bags', 'back', { none: 0 }), part('c7', 'Neckwear', 'upper', { none: 0 }), part('c10', 'Decals', 'upper', { none: 0 }),
      part('c1', 'Masks', 'head', { none: 0 }), part('p0', 'Hats', 'head', { none: -1 }), part('p1', 'Glasses', 'head', { none: -1 }), part('p2', 'Earpieces', 'head', { none: -1 }),
      part('p6', 'Watches', 'leftArm', { none: -1 }), part('p7', 'Bracelets', 'rightArm', { none: -1 }),
    ] },
    { id: 'tattoos', label: 'Tattoos', categories: [
      tattoos(0, 'Head', 'head'), tattoos(1, 'Torso', 'upper'), tattoos(2, 'Left arm', 'leftArm'), tattoos(3, 'Right arm', 'rightArm'),
      tattoos(4, 'Left leg', 'leftLeg'), tattoos(5, 'Right leg', 'rightLeg'), tattoos(6, 'Badges', 'upper'),
    ] },
  ];

  const kindOf = (id) => (id[0] === 'c' ? 'component' : 'prop');
  const keyOf = (id, value) => `${data.male ? 'm' : 'f'}_${id}_${value}`;
  const labelOf = (id, value) => clothing.labels[keyOf(id, value)];
  const categoriesOf = (which) => which.categories.filter((c) => !c.men || data.male);

  /** "MP_Airraces_Tattoo_003_M" is "Airraces 003". */
  function tattooName(name) {
    const words = name.replace(/^(mp|fm|mpfm)_/i, '').split('_')
      .filter((w) => !/^(mp|fm|m|f|tat|tattoo|tattoos|tee|tshirt|clothing)$/i.test(w));
    return words.join(' ').replace(/([a-z])([A-Z0-9])/g, '$1 $2').trim() || name;
  }

  /** The tiles of a category: { value, name, number, image, tag, key }. */
  function items(c) {
    const list = [];
    const count = (total, make) => { for (let i = 0; i < total; i += 1) list.push({ value: i, number: i, ...make(i) }); };
    if (c.kind === 'parent') {
      // Anyone can be either parent; the usual ones come first.
      const [first, second] = c.id === 'father' ? [data.men, data.women] : [data.women, data.men];
      [...first, ...second].forEach((p) => list.push({ value: p.id, number: list.length + 1, name: p.name, image: p.image }));
    } else if (c.kind === 'eyes') count(EYES.length, (i) => ({ name: EYES[i] }));
    else if (c.kind === 'mood') count(MOODS.length, (i) => ({ name: MOODS[i] }));
    else if (c.kind === 'overlay') {
      list.push({ value: -1, name: 'None' });
      count(data.overlays[c.index], (i) => ({ name: `Style ${i + 1}`, number: i + 1 }));
    } else if (c.kind === 'tattoo') data.tattoos[c.index].forEach((name, i) => list.push({ value: i, number: i + 1, name: tattooName(name) }));
    else if (c.kind === 'part' || c.kind === 'hair') {
      const id = c.kind === 'hair' ? 'c2' : c.id;
      if (c.none === -1) list.push({ value: -1, name: 'None' });
      count(data.parts[id], (i) => {
        if (i === c.none) return { name: 'None', number: undefined };
        const label = labelOf(id, i);
        const key = keyOf(id, i);
        return { key, name: label?.name || `${c.label} ${i}`, tag: label?.tag, image: shots.get(`${key}_0`) };
      });
    }
    return list;
  }

  /** The value a category has now. Tattoos have several. */
  function worn(c) {
    if (c.kind === 'tattoo') return values.tattoos[c.index];
    if (c.kind === 'part') return [values.parts[c.id].value];
    if (c.kind === 'hair') return [values.hair.value];
    if (c.kind === 'overlay') return [values.overlays[c.index].opacity > 0 ? values.overlays[c.index].style : -1];
    if (c.kind === 'features') return [];
    return [values[c.id]];
  }

  /** What the list of categories says after each name. */
  function summary(c) {
    if (c.kind === 'tattoo') return worn(c).length || '';
    if (c.kind === 'features') return c.list.filter((i) => Math.abs(values.features[i]) > 0.01).length || '';
    if (c.kind === 'parent' || c.kind === 'eyes' || c.kind === 'mood') return '';
    const [value] = worn(c);
    if (value === (c.none ?? -1)) return '';
    return c.kind === 'overlay' ? value + 1 : value;
  }

  // Talking to the game

  const sound = (name) => play(name, volume);

  async function send(name, body) {
    const reply = await post(name, body);
    const answer = await reply.json();
    return typeof answer === 'string' ? JSON.parse(answer) : answer;
  }

  async function change(kind, id, value, texture = 0) {
    changed = true;
    asked += 1;
    const mine = asked;
    try {
      const reply = await send('editorSet', { kind, id, value, texture });
      if (reply.ok && mine === asked && data) {
        values = reply.values;
        refresh();
        planPictures(0); // the textures of what is worn now
      }
    } catch (error) {
      console.warn('The game did not answer', error);
    }
  }

  // Pictures of clothes. Staff make them with /clothingpictures and the server keeps them. The page asks for
  // the ones in view and remembers them on the player's PC, until the server says that some were made again.

  const shots = new Map(); // 'm_c11_55_0', the last being the texture -> picture, or null when there is none
  const collections = {}; // 'm_c11' -> which add-on each run of items is from
  const STAMP = 'vmenu-clothes';
  let known = false; // whether the server has told about its pictures
  let loading = false;
  let loadTimer = null;

  const saved = new Promise((done) => {
    try {
      const ask = indexedDB.open('vmenu-clothes', 1);
      ask.onupgradeneeded = () => ask.result.createObjectStore('pictures');
      ask.onsuccess = () => done(ask.result);
      ask.onerror = () => done(null);
    } catch {
      done(null);
    }
  });

  async function onDisk(mode, work) {
    const db = await saved;
    if (!db) return undefined;
    return new Promise((done) => {
      try {
        const ask = work(db.transaction('pictures', mode).objectStore('pictures'));
        ask.onsuccess = () => done(ask.result);
        ask.onerror = () => done(undefined);
      } catch {
        done(undefined);
      }
    });
  }

  const groupOf = (id) => `${data.male ? 'm' : 'f'}_${id}`;
  const shotKey = ({ id, value, texture }) => `${keyOf(id, value)}_${texture}`;

  /** The name of a picture on the server. It stays the same when other clothes are added before the item. */
  function fileOf({ id, value, texture }) {
    const run = collections[groupOf(id)].filter((r) => r.from <= value).pop();
    return run && `${groupOf(id)}_${run.name.replace(/[^A-Za-z0-9_]/g, '_')}_${value - run.from + run.first}_${texture}`;
  }

  function planPictures(wait = 60) {
    clearTimeout(loadTimer);
    if (known) loadTimer = setTimeout(loadPictures, wait);
  }

  /** What still needs a picture: the textures of the item that is worn, then the tiles in view. */
  function wanted() {
    const id = category.kind === 'hair' ? 'c2' : category.id;
    const list = [];
    if (category.kind === 'part') {
      const { value, textures } = values.parts[id];
      if (value >= 0 && textures > 1) for (let i = 0; i < textures; i += 1) list.push({ id, value, texture: i });
    }
    const view = ui.grid.getBoundingClientRect();
    tiles.forEach((node) => {
      const { top, bottom } = node.getBoundingClientRect();
      if (node.item.key && bottom > view.top && top < view.bottom) list.push({ id, value: node.item.value, texture: 0 });
    });
    // The worn item is both a tile and a texture, but its picture is needed once.
    const seen = new Set(shots.keys());
    return list.filter((want) => !seen.has(shotKey(want)) && seen.add(shotKey(want)));
  }

  function showShot(want, picture) {
    shots.set(shotKey(want), picture);
    if (!want.texture) {
      const node = tiles.find((n) => n.item.key === keyOf(want.id, want.value));
      if (node) putPicture(node.firstChild, picture);
    }
    if (category.id === want.id && values.parts[want.id].value === want.value) showTexture(want.texture, picture);
  }

  async function loadPictures() {
    if (loading) return;
    loading = true;
    try {
      while (data && known && ['part', 'hair'].includes(category?.kind)) {
        const id = category.kind === 'hair' ? 'c2' : category.id;
        const { male } = data;
        collections[groupOf(id)] ||= (await send('editorCollections', { id })).runs || [];
        if (!data || data.male !== male) break;
        const batch = wanted().slice(0, 24).filter((want) => collections[groupOf(want.id)]);
        if (!batch.length) break;
        const names = batch.map(fileOf);
        const found = await Promise.all(names.map((name) => name && onDisk('readonly', (store) => store.get(name))));
        const absent = names.filter((name, i) => name && !found[i]);
        const { pictures, late } = absent.length ? await send('clothingWanted', { names: absent }) : { pictures: {} };
        if (!data || data.male !== male) break;
        if (late) {
          // No answer is not the same as no picture.
          planPictures(1000);
          break;
        }
        batch.forEach((want, i) => {
          const sent = pictures?.[names[i]];
          if (sent) onDisk('readwrite', (store) => store.put(sent, names[i]));
          showShot(want, found[i] || sent || null);
        });
      }
    } catch (error) {
      console.warn('The pictures of clothes could not be loaded', error);
    }
    loading = false;
  }

  // Dragging sends the newest value once per frame, not every step.
  const waiting = new Map();
  function changeSoon(kind, id, value) {
    if (!waiting.size) {
      requestAnimationFrame(() => {
        const all = [...waiting.values()];
        waiting.clear();
        all.forEach((args) => change(...args));
      });
    }
    waiting.set(`${kind}${id}`, [kind, id, value]);
  }

  let move = null;
  function view(step) {
    if (!move) {
      move = { turn: 0, zoom: 1, lift: 0, shift: 0 };
      requestAnimationFrame(() => {
        send('editorView', move).catch(() => {});
        move = null;
      });
    }
    move.turn += step.turn || 0;
    move.zoom *= step.zoom || 1;
    move.lift += step.lift || 0;
    move.shift += step.shift || 0;
  }

  /** The middle of the gap between the two panels, where the character stands. */
  function middle() {
    // Not their rectangles, which move while the panels slide in.
    const at = (ui.left.offsetLeft + ui.left.offsetWidth + ui.right.offsetLeft) / 2 / innerWidth;
    ui.ped.style.left = `${at * 100}%`;
    return at;
  }
  const lookAt = (name, reset) => send('editorView', { name, middle: middle(), ...(reset && { reset }) }).catch(() => {});

  function pick(c, value, texture = 0) {
    if (c.kind === 'tattoo') change('tattoo', c.index, value);
    else if (c.kind === 'overlay') change('overlay', c.index, value);
    else if (c.kind === 'part') change(kindOf(c.id), Number(c.id.slice(1)), value, texture);
    else change(c.kind === 'parent' ? c.id : c.kind, 0, value);
  }

  // Pieces

  const ICONS = {
    search: ['18 18', '<path fill-rule="evenodd" d="M7.500 1a6.500 6.500 0 0 1 5.200 10.400l4.300 4.200-1.500 1.500-4.200-4.300A6.500 6.500 0 1 1 7.500 1Zm0 2.200a4.300 4.300 0 1 0 0 8.600 4.300 4.300 0 0 0 0-8.600Z"/>'],
    star: ['18 18', '<path d="m9 1 2.400 5.200 5.600.7-4.100 3.900 1.100 5.600L9 13.600l-5 2.800 1.100-5.600L1 6.900l5.600-.7L9 1Z"/>'],
    filter: ['18 18', '<path d="M1.500 2.500h15l-5.700 7v6.300l-3.600-2V9.500l-5.700-7Z"/>'],
    tick: ['14 14', '<path d="m1.500 7.200 1.700-1.700 2.500 2.500 5.200-5.200 1.700 1.700-6.900 6.900-4.200-4.200Z"/>'],
  };
  const icon = (name) => (ICONS[name] ? svg(...ICONS[name]) : svg('256 256', window.EDITOR_ICONS[name] || ''));

  function button(className, text, action) {
    const node = el('button', className, text);
    node.type = 'button';
    node.addEventListener('click', action);
    return node;
  }

  /** A slider. `mid` draws the bar from the middle out, for values that go both ways. */
  function slider({ label, low, high, value, min = 0, max = 1, mid, show }, onInput) {
    const input = el('input');
    const output = el('output');
    Object.assign(input, { type: 'range', min, max, step: 0.01 });
    input.setAttribute('aria-label', label);
    const track = el('div', 'ed-slider__track', el('i'), input);
    const node = el('div', 'ed-slider', el('div', 'ed-slider__head', el('span', '', label), output), track,
      low ? el('div', 'ed-slider__ends', el('span', '', low), el('span', '', high)) : null);
    const paint = () => {
      const at = (input.value - min) / (max - min);
      const from = mid ? Math.min(0.5, at) : 0;
      track.style.setProperty('--from', from);
      track.style.setProperty('--size', mid ? Math.abs(at - 0.5) : at);
      track.style.setProperty('--at', at);
      output.textContent = show ? show(Number(input.value)) : `${Math.round(at * 100)}%`;
    };
    input.value = value;
    paint();
    input.addEventListener('input', () => {
      // The middle is easy to miss by hand.
      if (mid && Math.abs(input.value) < 0.04) input.value = 0;
      paint();
      onInput(Number(input.value));
    });
    input.addEventListener('change', () => { sound('change'); input.blur(); });
    node.set = (next) => {
      if (input.matches(':active')) return;
      input.value = next;
      paint();
    };
    return node;
  }

  function palette(label, colours, onPick) {
    const grid = el('div', 'ed-colours');
    const swatches = colours.map((c, i) => {
      const node = button('', '', () => { sound('change'); onPick(i); });
      node.style.background = `rgb(${c.r}, ${c.g}, ${c.b})`;
      node.setAttribute('aria-label', `${label} ${i + 1}`);
      return node;
    });
    grid.append(...swatches);
    const node = section(label, grid);
    node.set = (index) => swatches.forEach((s, i) => flag(s, 'on', i === index));
    return node;
  }

  const section = (title, ...children) => el('section', 'ed-section', el('h3', '', title), ...children);

  // Left side: tabs, search, categories and tiles

  function openTab(next, quiet) {
    if (tab === next) return;
    const direction = tab && TABS.indexOf(next) < TABS.indexOf(tab) ? -1 : 1;
    tab = next;
    ui.tabs.forEach((node, i) => flag(node, 'on', TABS[i] === tab));
    ui.categories.replaceChildren(...categoriesOf(tab).map((c, i) => {
      const node = button('ed-category', '', () => openCategory(c));
      node.append(icon(c.id), el('span', '', c.label), el('b'));
      node.category = c;
      node.style.setProperty('--i', i);
      return node;
    }));
    ui.heading.textContent = tab.label;
    ui.heading.style.animation = 'none';
    void ui.heading.offsetWidth;
    ui.heading.style.animation = '';
    if (!quiet) sound('select');
    openCategory(last[tab.id] || categoriesOf(tab)[0], true, direction);
  }

  function openCategory(next, quiet, direction = 0) {
    if (category === next) return;
    category = next;
    last[tab.id] = next;
    search = '';
    ui.search.value = '';
    if (!quiet) sound('move');
    ui.categories.childNodes.forEach((node) => flag(node, 'on', node.category === category));
    lookAt(category.view);
    drawTiles(direction);
    drawRight();
    refresh();
    scrollToWorn();
  }

  function visible(item) {
    const favourite = item.key && favourites.has(item.key);
    if (onlyFavourites && category.kind !== 'features' && !favourite) return false;
    if (onlyTag && item.key && item.tag !== onlyTag) return false;
    const wanted = search.toLowerCase();
    return !wanted || String(item.number ?? '') === wanted || item.name.toLowerCase().includes(wanted);
  }

  function tags() {
    return [...new Set(Object.values(clothing.labels).map((l) => l.tag).filter(Boolean))].sort();
  }

  function putPicture(face, source) {
    if (!source) return;
    const image = el('img');
    image.decoding = 'async';
    image.alt = '';
    image.addEventListener('load', () => {
      if (!image.isConnected) return; // another picture took its place
      flag(face, 'picture', true);
      face.querySelectorAll('img').forEach((old) => { if (old !== image) old.remove(); });
    });
    image.addEventListener('error', () => image.remove());
    image.src = source;
    face.append(image);
  }

  function tile(item, i) {
    const number = item.number === undefined ? '' : String(item.number);
    const face = el('span', 'ed-tile__face', el('i', '', item.name === 'None' ? 'None' : number));
    putPicture(face, item.image);
    const node = button('ed-tile', face, () => {
      sound('select');
      pick(category, item.value);
      show([...(category.kind === 'tattoo' ? toggled(worn(category), item.value) : [item.value])]);
    });
    node.append(el('span', 'ed-tile__name', el('span', '', item.name)), el('span', 'ed-tile__tick', icon('tick')));
    if (item.tag) {
      const label = el('em', '', item.tag);
      flag(label, 'leo', /^leo$/i.test(item.tag));
      node.querySelector('.ed-tile__name').append(label);
    }
    if (item.key) {
      const star = el('span', 'ed-tile__star', icon('star'));
      star.title = 'Favourite';
      star.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!favourites.delete(item.key)) favourites.add(item.key);
        localStorage.setItem(FAVOURITES, JSON.stringify([...favourites]));
        flag(star, 'on', favourites.has(item.key));
        sound('change');
        if (onlyFavourites) drawTiles();
      });
      flag(star, 'on', favourites.has(item.key));
      node.append(star);
    }
    node.item = item;
    node.style.setProperty('--i', Math.min(i, 16));
    return node;
  }

  const toggled = (list, value) => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);

  function drawTiles(direction = 0) {
    if (category.kind === 'features') {
      tiles = [];
      const wanted = search.toLowerCase();
      const from = wanted ? FEATURES.map((_, i) => i).filter((i) => FEATURES[i][0].toLowerCase().includes(wanted)) : category.list;
      ui.sliders = from.map((i) => {
        const [label, low, high] = FEATURES[i];
        const node = slider({ label, low, high, value: values.features[i], min: -1, max: 1, mid: true, show: (v) => Math.round(v * 100) },
          (v) => changeSoon('feature', i, v));
        node.feature = i;
        return node;
      });
      ui.grid.replaceChildren(...(ui.sliders.length ? ui.sliders : [empty()]));
    } else {
      ui.sliders = [];
      tiles = items(category).filter(visible).map(tile);
      ui.grid.replaceChildren(...(tiles.length ? tiles : [empty()]));
      show(worn(category));
    }
    ui.grid.scrollTop = 0;
    planPictures();
    flag(ui.grid, 'list', category.kind === 'features');
    ui.grid.style.setProperty('--from', `${direction * 3}rem`);
    ui.grid.style.animation = 'none';
    void ui.grid.offsetWidth;
    ui.grid.style.animation = '';
    const filtering = category.kind === 'part' || category.kind === 'hair';
    ui.favourites.hidden = !filtering;
    ui.filter.hidden = !filtering || !tags().length;
    ui.search.placeholder = `Search ${category.label.toLowerCase()} by name${category.kind === 'features' ? '' : ' or number'}`;
  }

  function empty() {
    let text = `Nothing here matches “${search}”.`;
    if (!search) text = onlyFavourites ? 'No favourites here yet. Point at a tile and click its star.' : onlyTag ? `Nothing here is tagged ${onlyTag}.` : 'There is nothing to choose here.';
    return el('p', 'ed-empty', text);
  }

  function show(list) {
    tiles.forEach((node) => flag(node, 'on', list.includes(node.item.value)));
  }

  function scrollToWorn(smooth) {
    const node = tiles.find((t) => t.dataset.on !== undefined);
    if (!node) return;
    const top = node.getBoundingClientRect().top - ui.grid.getBoundingClientRect().top + ui.grid.scrollTop;
    if (top < ui.grid.scrollTop || top + node.offsetHeight > ui.grid.scrollTop + ui.grid.clientHeight) {
      ui.grid.scrollTo({ top: top - ui.grid.clientHeight / 2 + node.offsetHeight / 2, behavior: smooth ? 'smooth' : 'auto' });
    }
  }

  /** The arrow keys try things on one after the other. */
  function step(by) {
    if (!tiles.length) return;
    const at = tiles.findIndex((t) => t.dataset.on !== undefined);
    if (category.kind === 'tattoo') {
      const focused = tiles.indexOf(document.activeElement);
      const next = tiles[Math.max(0, Math.min(tiles.length - 1, focused + (focused < 0 ? 1 : by)))];
      next.focus();
      sound('move');
      return;
    }
    const next = Math.max(0, Math.min(tiles.length - 1, at < 0 ? 0 : at + by));
    if (next === at) return sound('deny');
    sound('move');
    pick(category, tiles[next].item.value);
    show([tiles[next].item.value]);
    scrollToWorn(true);
  }

  // Right side: what goes with the choice

  function drawRight() {
    const c = category;
    const parts = [];
    ui.live = {};
    if (c.kind === 'part') {
      ui.live.textures = section('Textures', el('div', 'ed-textures'));
      parts.push(ui.live.textures);
      if (clothing.staff) {
        ui.live.staff = staffLabels(c);
        parts.push(ui.live.staff);
      }
    } else if (c.kind === 'parent') {
      ui.live.shape = slider({ label: 'Face shape', low: 'Father', high: 'Mother', value: values.shape }, (v) => changeSoon('shape', 0, v));
      ui.live.skin = slider({ label: 'Skin tone', low: 'Father', high: 'Mother', value: values.skin }, (v) => changeSoon('skin', 0, v));
      parts.push(section('Resemblance', ui.live.shape, ui.live.skin));
    } else if (c.kind === 'hair') {
      ui.live.colour = palette('Colour', data.hairColours, (i) => change('hairColour', 0, i));
      ui.live.highlight = palette('Highlights', data.hairColours, (i) => change('hairHighlight', 0, i));
      parts.push(ui.live.colour, ui.live.highlight);
    } else if (c.kind === 'overlay') {
      ui.live.opacity = slider({ label: 'Strength', value: values.overlays[c.index].opacity }, (v) => changeSoon('overlayOpacity', c.index, v));
      parts.push(section(c.label, ui.live.opacity));
      if (c.colours) {
        ui.live.colour = palette('Colour', data[c.colours], (i) => change('overlayColour', c.index, i));
        parts.push(ui.live.colour);
      }
    } else if (c.kind === 'features') {
      parts.push(section('Features', button('ed-wide', 'Reset every feature', () => { sound('select'); change('resetFeatures', 0, 0); })));
    } else if (c.kind === 'tattoo') {
      parts.push(section('Tattoos',
        button('ed-wide', `Remove all from ${c.label.toLowerCase()}`, () => { sound('select'); change('clearTattoos', c.index, 0); }),
        button('ed-wide', 'Remove every tattoo', () => { sound('select'); change('clearTattoos', -1, 0); })));
    }
    if (tab.id === 'face') parts.push(section('Not sure?', button('ed-wide', 'Random face', () => { sound('select'); change('randomize', 0, 0); })));
    ui.options.replaceChildren(...parts);
  }

  function showTexture(i, picture) {
    const node = ui.live.textures?.lastChild.childNodes[i];
    if (!node || node.querySelector('img')) return;
    if (!picture) return;
    const image = el('img');
    image.alt = '';
    image.src = picture;
    node.prepend(image);
  }

  function drawTextures(now) {
    const { textures: count, texture } = now;
    const holder = ui.live.textures.lastChild;
    const key = `${category.id} ${now.value} ${count}`;
    if (holder.dataset.key !== key) {
      holder.dataset.key = key;
      holder.replaceChildren(...Array.from({ length: count }, (_, i) => {
        const node = button('', el('b', '', String(i + 1)), () => {
          sound('change');
          pick(category, now.value, i);
          holder.childNodes.forEach((n, at) => flag(n, 'on', at === i));
        });
        node.setAttribute('aria-label', `Texture ${i + 1}`);
        return node;
      }));
      for (let i = 0; i < count; i += 1) {
        const picture = shots.get(shotKey({ id: category.id, value: now.value, texture: i }));
        if (picture !== undefined) showTexture(i, picture);
      }
    }
    ui.live.textures.hidden = count < 2;
    holder.childNodes.forEach((n, i) => flag(n, 'on', i === texture));
  }

  /** Staff can name clothes and tag them, for everyone. */
  function staffLabels(c) {
    const name = el('input');
    const tag = el('input');
    Object.assign(name, { maxLength: 32, placeholder: 'Name' });
    Object.assign(tag, { maxLength: 12, placeholder: 'Tag, like LEO' });
    const form = el('form', 'ed-staff', name, tag, el('button', 'ed-wide', 'Save for everyone'));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const { value } = values.parts[c.id];
      const label = { name: name.value.trim(), tag: tag.value.trim().toUpperCase() };
      const key = keyOf(c.id, value);
      if (label.name || label.tag) clothing.labels[key] = label;
      else delete clothing.labels[key];
      post('clothingLabel', { key, ...label });
      sound('select');
      document.activeElement.blur();
      drawTiles();
      refresh();
      scrollToWorn();
    });
    const node = section('Staff label', form);
    let shown = null;
    node.set = (value) => {
      node.hidden = value === (c.none ?? -1);
      if (shown === value) return;
      shown = value;
      const label = labelOf(c.id, value);
      name.value = label?.name || '';
      tag.value = label?.tag || '';
    };
    return node;
  }

  /** Brings everything on screen in line with the ped. */
  function refresh() {
    const c = category;
    show(worn(c));
    ui.sliders.forEach((s) => s.set(values.features[s.feature]));
    ui.categories.childNodes.forEach((node) => { node.lastChild.textContent = summary(node.category); });

    const { live } = ui;
    if (c.kind === 'part') {
      drawTextures(values.parts[c.id]);
      live.staff?.set(values.parts[c.id].value);
    } else if (c.kind === 'parent') {
      live.shape.set(values.shape);
      live.skin.set(values.skin);
    } else if (c.kind === 'hair') {
      live.colour.set(values.hair.colour);
      live.highlight.set(values.hair.highlight);
    } else if (c.kind === 'overlay') {
      live.opacity.set(values.overlays[c.index].opacity);
      live.colour?.set(values.overlays[c.index].colour);
    }

    const [value] = worn(c);
    const all = c.kind === 'tattoo' ? worn(c).length : 0;
    const item = c.kind === 'features' || c.kind === 'tattoo' ? null : items(c).find((i) => i.value === value);
    ui.title.textContent = c.label;
    ui.choice.textContent = c.kind === 'tattoo' ? `${all || 'No'} tattoo${all === 1 ? '' : 's'} here` : item ? item.name : c.kind === 'features' ? 'Drag a slider to shape the face' : '';
  }

  // Windows: saving and leaving

  let closeWindow = null;

  function openWindow(node) {
    ui.window.replaceChildren(node);
    ui.window.hidden = false;
    flag(ui.window, 'leaving', false);
    sound('select');
    closeWindow = () => {
      closeWindow = null;
      flag(ui.window, 'leaving', true);
      setTimeout(() => { if (!closeWindow) ui.window.hidden = true; }, 140);
    };
  }

  const back = () => { sound('back'); closeWindow?.(); };

  function askSave() {
    if (closeWindow) return;
    const name = el('input');
    Object.assign(name, { type: 'text', maxLength: 30, value: data.name || data.citizen, id: 'ed-name', spellcheck: false });
    name.setAttribute('autocomplete', 'off');
    const error = el('p', 'ed-error');
    error.setAttribute('role', 'alert');

    let chosen = data.category;
    const groups = data.categories.length ? el('div', 'ed-chips', ...['', ...data.categories].map((group) => {
      const node = button('', group || 'No category', () => {
        chosen = group;
        sound('change');
        groups.childNodes.forEach((n) => flag(n, 'on', n === node));
      });
      flag(node, 'on', group === chosen);
      return node;
    })) : null;

    const ours = data.citizen && !data.another;
    const main = el('input');
    Object.assign(main, { type: 'checkbox', checked: data.main });
    main.addEventListener('change', () => sound('change'));
    const link = ours ? el('label', 'ed-check', main, el('i', '', icon('tick')),
      el('span', '', el('b', '', `This is how ${data.citizen} looks`), el('small', '', 'Loads whenever you play them, and takes their photo for the website and records.'))) : null;

    let owner = 'Choose a character in the selector first to tie this ped to them.';
    if (ours) owner = `Only for ${data.citizen}.`;
    else if (data.another) owner = `This ped belongs to ${data.owner}, and stays theirs.`;

    const confirm = el('button', 'ed-main', 'Save character');
    const form = el('form', 'ed-window', el('h2', '', data.saved ? 'Save changes' : 'Save character'), el('p', '', owner),
      el('label', 'ed-field', el('span', '', 'Name'), name), groups ? el('div', 'ed-field', el('span', '', 'Category'), groups) : null, link, error,
      el('div', 'ed-actions', button('', 'Keep editing', back), confirm));
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (confirm.disabled) return;
      confirm.disabled = true;
      let reply = { ok: false, error: 'The game did not answer. Try again.' };
      try {
        reply = await send('editorSave', { name: name.value, category: chosen, main: !!link && main.checked });
      } catch (problem) {
        console.warn(problem);
      }
      if (reply.ok) {
        sound('select');
        if (link && main.checked) flag(ui.curtain, 'on', true);
        closeWindow?.();
        return;
      }
      confirm.disabled = false;
      error.textContent = reply.error;
      sound('deny');
      name.focus();
    });
    openWindow(form);
    name.focus();
    name.select();
  }

  function askLeave() {
    if (closeWindow) return;
    const leave = () => { sound('back'); send('editorLeave', {}).catch(() => {}); };
    if (!changed && data.saved) {
      leave();
      return;
    }
    const stay = button('', 'Keep editing', back);
    openWindow(el('div', 'ed-window', el('h2', '', 'Leave without saving?'),
      el('p', '', data.saved ? `Your changes to ${data.name} will be lost.` : 'This character will not be kept.'),
      el('div', 'ed-actions', stay, button('ed-danger', 'Leave', leave))));
    stay.focus();
  }

  // The page itself

  function hint(keys, text) {
    return el('span', 'hint', ...keys.map((k) => el('kbd', '', window.EDITOR_ICONS[k] ? icon(k) : k)), el('span', '', text));
  }

  function build() {
    ui = { live: {}, sliders: [] };
    ui.stage = el('div', 'ed-stage');
    ui.tabs = TABS.map((t) => button('ed-tab', t.label, () => openTab(t)));
    const turn = (by) => openTab(TABS[(TABS.indexOf(tab) + by + TABS.length) % TABS.length]);
    ui.turn = turn;
    const tabs = el('nav', 'ed-tabs', button('ed-tab ed-tab--key', el('kbd', '', 'Q'), () => turn(-1)), ...ui.tabs, button('ed-tab ed-tab--key', el('kbd', '', 'E'), () => turn(1)));

    ui.search = el('input');
    ui.search.type = 'text';
    ui.search.spellcheck = false;
    ui.search.setAttribute('aria-label', 'Search');
    ui.search.addEventListener('input', () => {
      search = ui.search.value.trim();
      drawTiles();
    });
    ui.favourites = button('', '', () => {
      onlyFavourites = !onlyFavourites;
      flag(ui.favourites, 'on', onlyFavourites);
      sound('change');
      drawTiles();
    });
    ui.favourites.title = 'Only favourites';
    ui.favourites.append(icon('star'));
    ui.filter = button('', '', () => {
      const all = ['', ...tags()];
      onlyTag = all[(all.indexOf(onlyTag) + 1) % all.length];
      flag(ui.filter, 'on', !!onlyTag);
      ui.filter.lastChild.textContent = onlyTag;
      sound('change');
      drawTiles();
    });
    ui.filter.title = 'Only one tag';
    ui.filter.append(icon('filter'), el('span'));
    const bar = el('label', 'ed-search', icon('search'), ui.search, ui.filter, ui.favourites);

    ui.categories = el('nav', 'ed-categories');
    ui.grid = el('div', 'ed-grid');
    ui.grid.addEventListener('scroll', () => planPictures(120), { passive: true });
    ui.heading = el('h1');
    ui.left = el('div', 'ed-left', ui.heading, el('div', 'ed-body', ui.categories, el('div', 'ed-items', bar, ui.grid)));

    ui.title = el('h2');
    ui.choice = el('p', 'ed-choice');
    ui.options = el('div', 'ed-options');
    const who = el('div', 'ed-who', icon('person'), el('b', '', (data.another ? data.owner : data.citizen) || 'No character'));
    ui.right = el('aside', 'ed-right', el('div', 'ed-title', ui.title, ui.choice), ui.options);
    const save = button('ed-main', el('kbd', '', 'Tab'), askSave);
    save.append('Save character');
    const exit = button('', el('kbd', '', 'Esc'), askLeave);
    exit.append('Exit');
    const menu = el('nav', 'ed-menu', save, exit);
    ui.ped = el('div', 'ed-ped', el('b', '', data.saved ? data.name : 'New ped'), el('span', '', data.saved ? 'Editing' : data.male ? 'Male' : 'Female'));

    ui.window = el('div', 'ed-windows');
    ui.window.hidden = true;
    ui.curtain = el('div', 'ed-curtain', el('p', '', `Taking a photo of ${data.citizen}`));
    const hints = el('footer', 'ed-hints',
      hint(['←', '→'], 'Try on'), hint(['mouseLeft'], 'Rotate'), hint(['mouseRight'], 'Move camera'), hint(['mouseWheel'], 'Zoom'), hint(['F'], 'Reset view'));
    root.replaceChildren(ui.stage, tabs, who, ui.left, ui.right, ui.ped, menu, hints, ui.window, ui.curtain);

    ui.stage.addEventListener('pointerdown', (e) => {
      document.activeElement?.blur();
      ui.stage.setPointerCapture(e.pointerId);
      flag(ui.stage, 'held', true);
    });
    ui.stage.addEventListener('pointermove', (e) => {
      if (ui.stage.dataset.held === undefined) return;
      if (e.buttons & 1) view({ turn: (e.movementX / innerHeight) * 260 });
      else if (e.buttons & 6) view({ lift: e.movementY / innerHeight, shift: e.movementX / innerHeight });
    });
    const release = () => flag(ui.stage, 'held', false);
    ui.stage.addEventListener('pointerup', release);
    ui.stage.addEventListener('pointercancel', release);
    ui.stage.addEventListener('wheel', (e) => view({ zoom: e.deltaY > 0 ? 1.1 : 0.9 }), { passive: true });
  }

  root.addEventListener('contextmenu', (e) => e.preventDefault());
  addEventListener('resize', () => { if (data) send('editorView', { middle: middle() }).catch(() => {}); });

  addEventListener('keydown', (e) => {
    if (!data || root.hidden) return;
    const typing = e.target.matches?.('input[type=text], input:not([type])');
    if (e.key === 'Escape') {
      e.preventDefault();
      if (closeWindow) back();
      else if (typing) e.target.blur();
      else askLeave();
      return;
    }
    if (closeWindow) return;
    if (e.key === 'Tab') {
      e.preventDefault();
      askSave();
      return;
    }
    if (typing || e.ctrlKey || e.altKey) return;
    // Four tiles in a row.
    const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -4, ArrowDown: 4 }[e.key];
    if (by) {
      if (e.target.matches?.('input[type=range]')) return;
      e.preventDefault();
      step(by);
    } else if (e.repeat) return;
    else if (e.key === 'q' || e.key === 'Q') ui.turn(-1);
    else if (e.key === 'e' || e.key === 'E') ui.turn(1);
    else if (e.key === 'f' || e.key === 'F') lookAt(category.view, true);
    else if (e.key === '/') {
      e.preventDefault();
      ui.search.focus();
    }
  });

  let closing = null;

  function open(message) {
    clearTimeout(closing);
    closeWindow = null;
    data = { ...message, ...message.catalogue };
    values = message.values;
    volume = message.volume;
    known = false;
    shots.forEach((picture, key) => { if (!picture) shots.delete(key); });
    changed = false;
    tab = category = null;
    onlyFavourites = false;
    onlyTag = '';
    Object.keys(last).forEach((k) => delete last[k]);
    build();
    flag(root, 'leaving', false);
    root.hidden = false;
    openTab(TABS.find((t) => t.id === (data.saved ? 'apparel' : 'face')), true);
  }

  function close() {
    if (!data) return;
    known = false;
    flag(root, 'leaving', true);
    closing = setTimeout(() => {
      root.hidden = true;
      root.replaceChildren();
      data = null;
    }, 260);
  }

  async function setClothing(message) {
    clothing = { labels: message.labels && !Array.isArray(message.labels) ? message.labels : {}, staff: !!message.staff };
    const stamp = String(message.stamp || 0);
    if (localStorage.getItem(STAMP) !== stamp) {
      shots.clear();
      await onDisk('readwrite', (store) => store.clear());
      localStorage.setItem(STAMP, stamp);
    }
    if (!data) return;
    known = true;
    drawTiles();
    drawRight();
    refresh();
    scrollToWorn();
  }

  // Making the pictures of clothes, with /clothingpictures

  const progress = el('div', 'ed-progress', el('b'), el('span'));
  progress.hidden = true;
  document.body.append(progress);

  const PICTURE = [384, 268];
  const SHOT = [576, 402]; // before it is cut out and fitted
  let bare = null; // the mannequins with nothing on, before each wall
  let began = 0;
  let sheet = null;
  let cutting = Promise.resolve();
  let sizes = [];

  /** Waits until the wall in the game has this colour, so that the picture is never one of the moment before. */
  async function seeWall(wall) {
    const until = Date.now() + 4000;
    while (Date.now() < until) {
      await new Promise(requestAnimationFrame);
      const colour = window.GameView.colourAt(0.004, 0.5);
      const more = colour[2] - colour[0];
      if (wall === 1 ? more > 50 : more < -50) return colour;
    }
    return null;
  }

  /**
   * Every item twice, before a blue and a red wall. Where the head is in
   * the picture it has another skin before the red one, so that it can be told from masks and hats. The game carries on while the pictures are cut out.
   */
  async function photographClothes({ step, cells, keys, swapped, done, total, test }) {
    progress.hidden = step === 'end';
    if (step === 'end') {
      bare = null;
      began = 0;
      sizes = [];
      sheet?.remove();
      sheet = null;
      return;
    }
    if (step === 'look') {
      const size = sizes.reduce((sum, one) => sum + one, 0) / Math.max(1, sizes.length) / 1024;
      progress.firstChild.textContent = 'Test pictures. Nothing was saved.';
      progress.lastChild.textContent = `${await window.Avif.able() ? 'AVIF' : 'WebP'}, ${size.toFixed(1)} KB each. Press Backspace to close.`;
      return;
    }
    began ||= Date.now();
    const minutes = Math.ceil(((Date.now() - began) / Math.max(1, done)) * (total - done) / 60000);
    progress.firstChild.textContent = `Clothing pictures ${done} of ${total}`;
    progress.lastChild.textContent = `${done > 60 ? `About ${minutes} minute${minutes === 1 ? '' : 's'} left. ` : ''}Hold Backspace to stop. You can carry on later.`;
    progress.style.setProperty('--part', done / Math.max(1, total));

    const walls = [await seeWall(1)];
    const first = walls[0] && window.GameView.takeParts(cells, ...SHOT);
    if (first) await post('clothingWall', { wall: 2 });
    walls.push(first && await seeWall(2));
    if (!walls[1]) {
      post('clothingShot', { ok: false });
      return;
    }
    const second = window.GameView.takeParts(cells, ...SHOT);
    const shots = first.map((picture, i) => [picture, second[i]]);
    if (step === 'bare') {
      bare = shots;
      post('clothingShot', { ok: true, levels: shots.map((shot) => window.GameView.brightness(shot, walls)) });
      return;
    }
    post('clothingShot', { ok: true });
    const without = bare;
    cutting = cutting.then(async () => {
      const items = [];
      for (let i = 0; i < keys.length; i += 1) {
        await new Promise((next) => { setTimeout(next); });
        const picture = window.GameView.cutOut(shots[i], without[i], walls, swapped, ...PICTURE);
        const image = picture && (await window.Avif.able() ? await window.Avif.encode(picture) : picture.toDataURL('image/webp', 0.86));
        items.push({ key: keys[i], image: image || false });
        if (image) sizes.push(image.length * 0.75);
      }
      if (test) {
        if (!sheet) {
          sheet = el('div', 'ed-sheet');
          document.body.prepend(sheet);
        }
        items.forEach(({ key, image }) => {
          const picture = el(image ? 'img' : 'p');
          if (image) {
            picture.src = image;
            picture.alt = '';
          }
          sheet.append(el('figure', '', picture, el('figcaption', '', image ? key : `${key} is empty`)));
        });
      }
      await post('clothingPictures', { items });
    }).catch((error) => {
      console.warn('The pictures could not be cut out', error);
      return post('clothingPictures', { items: keys.map((key) => ({ key, image: false })) });
    });
  }

  addEventListener('message', ({ data: message }) => {
    switch (message?.action) {
      case 'editorOpen': return open(message);
      case 'editorClose': return close();
      case 'editorPhoto':
        return requestAnimationFrame(() => post('characterPhoto', { citizen: message.citizen, image: window.GameView.take(480, 640).toDataURL('image/webp', 0.88) }));
      case 'clothing': return setClothing(message);
      case 'clothingShot': return photographClothes(message);
      default: return undefined;
    }
  });
})();
