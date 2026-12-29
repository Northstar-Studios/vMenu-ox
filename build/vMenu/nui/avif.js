// Saves pictures as AVIF. The browser can show those but not save them, so its AV1 video encoder makes one
// frame of the colours and one of the transparency, and this puts both into an AVIF file.
window.Avif = (() => {
  const bytes = (...parts) => {
    const flat = parts.map((part) => (typeof part === 'string' ? [...part].map((c) => c.charCodeAt(0)) : typeof part === 'number' ? [part] : part));
    const all = new Uint8Array(flat.reduce((sum, part) => sum + part.length, 0));
    let at = 0;
    flat.forEach((part) => {
      all.set(part, at);
      at += part.length;
    });
    return all;
  };
  const u16 = (n) => [n >> 8, n & 255];
  const u32 = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  const box = (type, ...parts) => {
    const body = bytes(...parts);
    return bytes(u32(body.length + 8), type, body);
  };
  const fullBox = (type, version, flags, ...parts) => box(type, version, 0, u16(flags), ...parts);

  /** An encoded frame without its time marker, which does not belong in a picture. */
  function withoutMarker(frame) {
    return frame[0] >> 3 === 2 && frame[1] === 0 ? frame.subarray(2) : frame;
  }

  function file(width, height, colour, alpha) {
    const item = (id) => fullBox('infe', 2, 0, u16(id), u16(0), 'av01', 0);
    const setup = box('av1C', 0x81, 0x04, 0x0c, 0);
    const props = box('ipco',
      fullBox('ispe', 0, 0, u32(width), u32(height)),
      setup,
      fullBox('pixi', 0, 0, 3, 8, 8, 8),
      box('colr', 'nclx', u16(1), u16(13), u16(6), 0x80),
      fullBox('auxC', 0, 0, 'urn:mpeg:mpegB:cicp:systems:auxiliary:alpha', 0));
    const uses = fullBox('ipma', 0, 0, u32(2), u16(1), 4, 1, 0x82, 3, 4, u16(2), 4, 1, 0x82, 3, 0x85);
    const head = box('ftyp', 'avif', u32(0), 'avif', 'mif1', 'miaf', 'MA1B');
    const meta = (from) => fullBox('meta', 0, 0,
      fullBox('hdlr', 0, 0, u32(0), 'pict', u32(0), u32(0), u32(0), 0),
      fullBox('pitm', 0, 0, u16(1)),
      fullBox('iloc', 0, 0, 0x44, 0, u16(2),
        u16(1), u16(0), u16(1), u32(from), u32(colour.length),
        u16(2), u16(0), u16(1), u32(from + colour.length), u32(alpha.length)),
      fullBox('iinf', 0, 0, u16(2), item(1), item(2)),
      fullBox('iref', 0, 0, box('auxl', u16(2), u16(1), u16(1))),
      box('iprp', props, uses));
    return bytes(head, meta(head.length + meta(0).length + 8), box('mdat', colour, alpha));
  }

  /** Lets the colours run on where nothing is: an edge against black would leave a dark rim. */
  function runOn({ data, width, height }) {
    const known = new Uint8Array(width * height);
    let edge = [];
    const mean = [0, 0, 0];
    let count = 0;
    for (let i = 0; i < known.length; i += 1) {
      if (data[i * 4 + 3] < 128) continue;
      known[i] = 1;
      edge.push(i);
      count += 1;
      for (let k = 0; k < 3; k += 1) mean[k] += data[i * 4 + k];
    }
    for (let far = 0; far < 8; far += 1) {
      const next = [];
      edge.forEach((i) => {
        const x = i % width;
        for (const n of [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, i - width, i + width]) {
          if (n < 0 || n >= known.length || known[n]) continue;
          known[n] = 1;
          if (data[n * 4 + 3] < 16) for (let k = 0; k < 3; k += 1) data[n * 4 + k] = data[i * 4 + k];
          next.push(n);
        }
      });
      edge = next;
    }
    for (let i = 0; i < known.length; i += 1) {
      if (!known[i]) for (let k = 0; k < 3; k += 1) data[i * 4 + k] = mean[k] / Math.max(1, count);
    }
  }

  const SPACE = { primaries: 'bt709', transfer: 'iec61966-2-1', matrix: 'smpte170m', fullRange: true };

  /** The picture as the two frames: brightness with colour, and transparency as brightness. */
  function planes(image) {
    const { data, width, height } = image;
    const size = width * height;
    const colour = new Uint8Array(size * 1.5).fill(128);
    const alpha = new Uint8Array(size * 1.5).fill(128);
    for (let i = 0; i < size; i += 1) {
      colour[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2] + 0.5;
      alpha[i] = data[i * 4 + 3];
    }
    for (let y = 0; y < height; y += 2) {
      for (let x = 0; x < width; x += 2) {
        const sum = [0, 0, 0];
        for (const i of [y * width + x, y * width + x + 1, (y + 1) * width + x, (y + 1) * width + x + 1]) {
          for (let k = 0; k < 3; k += 1) sum[k] += data[i * 4 + k] / 4;
        }
        const at = size + ((y / 2) * width) / 2 + x / 2;
        colour[at] = Math.min(255, 128.5 - 0.168736 * sum[0] - 0.331264 * sum[1] + 0.5 * sum[2]);
        colour[at + size / 4] = Math.min(255, 128.5 + 0.5 * sum[0] - 0.418688 * sum[1] - 0.081312 * sum[2]);
      }
    }
    return [colour, alpha];
  }

  async function frameOf(plane, width, height, bits) {
    let made;
    let failed;
    const encoder = new VideoEncoder({
      output: (chunk) => {
        made = new Uint8Array(chunk.byteLength);
        chunk.copyTo(made);
      },
      error: (error) => { failed = error; },
    });
    encoder.configure({ codec: 'av01.0.04M.08', width, height, bitrate: bits, framerate: 1, latencyMode: 'quality', hardwareAcceleration: 'prefer-software' });
    const frame = new VideoFrame(plane, { format: 'I420', codedWidth: width, codedHeight: height, timestamp: 0, colorSpace: SPACE });
    encoder.encode(frame, { keyFrame: true });
    frame.close();
    await encoder.flush();
    encoder.close();
    if (failed || !made) throw failed || new Error('no frame');
    return withoutMarker(made);
  }

  const asUrl = (file) => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(new Blob([file], { type: 'image/avif' }));
  });

  /** A canvas as an AVIF data address, about a third smaller than WebP. Its sides must be even. */
  async function encode(canvas) {
    const { width, height } = canvas;
    const image = canvas.getContext('2d').getImageData(0, 0, width, height);
    runOn(image);
    const [colour, alpha] = planes(image);
    const frames = await Promise.all([frameOf(colour, width, height, 18000), frameOf(alpha, width, height, 6000)]);
    return asUrl(file(width, height, ...frames));
  }

  let works;
  /** Whether this browser can make AVIF pictures and show them. */
  function able() {
    works ||= (async () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 64;
        canvas.height = 64;
        const context = canvas.getContext('2d');
        context.fillStyle = '#c04020';
        context.fillRect(0, 0, 32, 64);
        const picture = new Image();
        picture.src = await encode(canvas);
        await picture.decode();
        context.clearRect(0, 0, 64, 64);
        context.drawImage(picture, 0, 0);
        const [red, , blue, solid] = context.getImageData(16, 32, 1, 1).data;
        return picture.width === 64 && red > 150 && blue < 90 && solid > 240 && context.getImageData(48, 32, 1, 1).data[3] < 15;
      } catch (error) {
        console.warn('No AVIF pictures here, so they are saved as WebP', error);
        return false;
      }
    })();
    return works;
  }

  return { encode, able };
})();
