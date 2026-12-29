// Pictures and names of clothes for the character editor. Pictures are files in clothes/, names and tags
// are in config/clothing.json. Both are made by staff in game. Players don't download the pictures up front:
// the editor asks for the ones it is about to show.
const fs = require('fs');
const path = require('path');

const root = GetResourcePath(GetCurrentResourceName());
const PICTURES = path.join(root, 'clothes', 'cutouts');
const LABELS = path.join(root, 'config', 'clothing.json');
const STAMP = path.join(PICTURES, 'made-again.txt'); // when a picture was last replaced
const KEY = /^[mf]_[cp]\d{1,2}_\d{1,4}$/;
// Sex, kind, add-on, number within the add-on, texture: m_c11_eup_pack_12_3
const PICTURE = /^[mf]_[cp]\d{1,2}_\w{0,64}_\d{1,4}_\d{1,3}$/;
const MAX_PICTURE = 80 * 1024;

const picturesOnDisk = () => {
  try {
    return fs.readdirSync(PICTURES).filter((f) => f.endsWith('.webp')).map((f) => f.slice(0, -5)).filter((k) => PICTURE.test(k));
  } catch {
    return [];
  }
};

fs.mkdirSync(PICTURES, { recursive: true });
let stamp = 'cutouts';
try {
  stamp = fs.readFileSync(STAMP, 'utf8').trim();
} catch {
  // No picture was replaced yet.
}

// Players throw away the pictures they remember when this changes, so it waits until the replacing is over.
let stamping = null;
function madeAgain() {
  clearTimeout(stamping);
  stamping = setTimeout(() => {
    stamp = String(Date.now());
    fs.writeFile(STAMP, stamp, () => {});
  }, 10000);
}

let labels = {};
try {
  if (fs.existsSync(LABELS)) labels = JSON.parse(fs.readFileSync(LABELS, 'utf8'));
} catch (error) {
  console.error(`[vMenu] config/clothing.json could not be read, so clothes have no names: ${error.message}`);
  labels = null;
}

const isStaff = (src) => IsPlayerAceAllowed(String(src), 'command.clothingpictures') || IsPlayerAceAllowed(String(src), 'vMenu.Everything');
const text = (value, length) => (typeof value === 'string' ? value.replace(/[\u0000-\u001f]/g, '').trim().slice(0, length) : '');

onNet('vMenu:clothing:load', () => {
  const src = global.source;
  emitNet('vMenu:clothing:loaded', src, { stamp, labels: labels || {}, staff: isStaff(src) && !!labels });
});

onNet('vMenu:clothing:label', (key, name, tag) => {
  const src = global.source;
  if (!isStaff(src) || !labels || typeof key !== 'string' || !KEY.test(key)) return;
  const label = { name: text(name, 32), tag: text(tag, 12).toUpperCase() };
  if (label.name || label.tag) labels[key] = label;
  else delete labels[key];
  try {
    const sorted = Object.fromEntries(Object.entries(labels).sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true })));
    fs.writeFileSync(LABELS, `${JSON.stringify(sorted, null, 2)}\n`);
  } catch (error) {
    console.error(`[vMenu] config/clothing.json could not be saved: ${error.message}`);
    emitNet('vMenu:clothing:refused', src, 'The server could not save that name.');
  }
});

onNet('vMenu:clothing:start', (what, redo) => {
  const src = global.source;
  if (!isStaff(src)) {
    emitNet('vMenu:clothing:refused', src, 'Only staff can take the clothing pictures.');
    return;
  }
  const test = what === 'test';
  const sexes = what === 'male' || test ? ['m'] : what === 'female' ? ['f'] : ['m', 'f'];
  // Tens of thousands of names, so not all at once.
  TriggerLatentClientEvent('vMenu:clothing:begin', src, 2000000, sexes, redo === 'redo' || test ? [] : picturesOnDisk(), test);
});

/** Writes one picture. Returns whether it was fit to keep. */
async function keep(key, image) {
  if (typeof key !== 'string' || !PICTURE.test(key) || typeof image !== 'string' || image.length > MAX_PICTURE * 1.4) return false;
  const match = /^data:image\/webp;base64,([A-Za-z0-9+/]+=*)$/.exec(image);
  if (!match) return false;
  const file = Buffer.from(match[1], 'base64');
  if (file.length > MAX_PICTURE || file.toString('latin1', 0, 4) !== 'RIFF' || file.toString('latin1', 8, 12) !== 'WEBP') return false;
  const to = path.join(PICTURES, `${key}.webp`);
  if (fs.existsSync(to)) madeAgain();
  try {
    await fs.promises.writeFile(to, file);
    return true;
  } catch (error) {
    console.error(`[vMenu] the picture ${key} could not be saved: ${error.message}`);
    return false;
  }
}

onNet('vMenu:clothing:pictures', async (items) => {
  const src = global.source;
  if (!isStaff(src) || !Array.isArray(items)) return;
  const kept = await Promise.all(items.slice(0, 16).map((item) => keep(item?.key, item?.image)));
  // The client waits for this before it sends many more.
  emitNet('vMenu:clothing:kept', src, kept.filter(Boolean).length);
});

onNet('vMenu:clothing:get', async (id, names) => {
  const src = global.source;
  if (!Number.isInteger(id) || !Array.isArray(names)) return;
  const pictures = {};
  await Promise.all(names.slice(0, 24).filter((name) => typeof name === 'string' && PICTURE.test(name)).map(async (name) => {
    try {
      pictures[name] = `data:image/webp;base64,${await fs.promises.readFile(path.join(PICTURES, `${name}.webp`), 'base64')}`;
    } catch {
      // Not made yet: the editor shows a number.
    }
  }));
  TriggerLatentClientEvent('vMenu:clothing:got', src, 2000000, id, pictures);
});
