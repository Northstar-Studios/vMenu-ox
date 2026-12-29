// Pictures and names of clothes for the character editor. Pictures are files in nui/clothes, names and
// tags are in config/clothing.json. Both are made by staff in game.
const fs = require('fs');
const path = require('path');

const root = GetResourcePath(GetCurrentResourceName());
const PICTURES = path.join(root, 'nui', 'clothes');
const LABELS = path.join(root, 'config', 'clothing.json');
const KEY = /^[mf]_[cp]\d{1,2}_\d{1,4}$/;
const MAX_PICTURE = 80 * 1024;

const picturesOnDisk = () => {
  try {
    return fs.readdirSync(PICTURES).filter((f) => f.endsWith('.webp')).map((f) => f.slice(0, -5)).filter((k) => KEY.test(k));
  } catch {
    return [];
  }
};

// Players only have the files that were there when the resource started.
const sent = picturesOnDisk();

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
  emitNet('vMenu:clothing:loaded', src, { pictures: sent, labels: labels || {}, staff: isStaff(src) && !!labels });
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

onNet('vMenu:clothing:start', (sex, redo) => {
  const src = global.source;
  if (!isStaff(src)) {
    emitNet('vMenu:clothing:refused', src, 'Only staff can take the clothing pictures.');
    return;
  }
  const sexes = sex === 'male' ? ['m'] : sex === 'female' ? ['f'] : ['m', 'f'];
  emitNet('vMenu:clothing:begin', src, sexes, redo === 'redo' ? [] : picturesOnDisk());
});

onNet('vMenu:clothing:picture', (key, image) => {
  const src = global.source;
  if (!isStaff(src) || typeof key !== 'string' || !KEY.test(key) || typeof image !== 'string' || image.length > MAX_PICTURE * 1.4) return;
  const match = /^data:image\/webp;base64,([A-Za-z0-9+/]+=*)$/.exec(image);
  if (!match) return;
  const file = Buffer.from(match[1], 'base64');
  if (file.length > MAX_PICTURE || file.toString('latin1', 0, 4) !== 'RIFF' || file.toString('latin1', 8, 12) !== 'WEBP') return;
  fs.writeFile(path.join(PICTURES, `${key}.webp`), file, (error) => {
    if (error) console.error(`[vMenu] the picture ${key} could not be saved: ${error.message}`);
  });
});
