// Pictures of the game itself, without the menus on top. FiveM puts the game's picture in a WebGL
// texture when its settings are changed in the order below.
window.GameView = (() => {
  let gl = null;

  function start() {
    const canvas = document.createElement('canvas');
    gl = canvas.getContext('webgl', { antialias: false, depth: false, stencil: false, alpha: false, preserveDrawingBuffer: true });
    const shader = (type, source) => {
      const made = gl.createShader(type);
      gl.shaderSource(made, source);
      gl.compileShader(made);
      return made;
    };
    const program = gl.createProgram();
    gl.attachShader(program, shader(gl.VERTEX_SHADER, 'attribute vec2 at; varying vec2 uv; void main() { uv = at * 0.5 + 0.5; gl_Position = vec4(at, 0.0, 1.0); }'));
    gl.attachShader(program, shader(gl.FRAGMENT_SHADER, 'precision mediump float; varying vec2 uv; uniform sampler2D game; void main() { gl_FragColor = vec4(texture2D(game, uv).rgb, 1.0); }'));
    gl.linkProgram(program);
    gl.useProgram(program);

    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
    gl.texParameterf(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameterf(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameterf(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    for (const wrap of [gl.CLAMP_TO_EDGE, gl.MIRRORED_REPEAT, gl.REPEAT, gl.CLAMP_TO_EDGE]) gl.texParameterf(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);

    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.bindAttribLocation(program, 0, 'at');
    gl.vertexAttribPointer(gl.getAttribLocation(program, 'at'), 2, gl.FLOAT, false, 0, 0);
  }

  function refresh() {
    if (!gl) start();
    if (gl.canvas.width !== innerWidth || gl.canvas.height !== innerHeight) {
      gl.canvas.width = innerWidth;
      gl.canvas.height = innerHeight;
    }
    gl.viewport(0, 0, innerWidth, innerHeight);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  /** Part of the last picture of the game, in this size. */
  function crop(width, height, x, y, wide, tall) {
    const picture = document.createElement('canvas');
    picture.width = width;
    picture.height = height;
    const context = picture.getContext('2d');
    context.imageSmoothingQuality = 'high';
    context.drawImage(gl.canvas, x, y, wide, tall, 0, 0, width, height);
    return picture;
  }

  /** The middle of the screen as a picture of this size. */
  function take(width, height) {
    refresh();
    const part = Math.min(innerWidth, (innerHeight * width) / height);
    return crop(width, height, (innerWidth - part) / 2, 0, part, innerHeight);
  }

  /** Pictures of these parts of the screen: { x, y, w, h }, the middle and the size from 0 to 1. */
  function takeParts(parts, width, height) {
    refresh();
    return parts.map(({ x, y, w, h }) => crop(width, height, (x - w / 2) * innerWidth, (y - h / 2) * innerHeight, w * innerWidth, h * innerHeight));
  }

  /** The colour at a point of the screen, 0 to 1 from the top left. */
  function colourAt(x, y) {
    refresh();
    const pixel = new Uint8Array(4);
    gl.readPixels(Math.floor(x * innerWidth), Math.floor((1 - y) * innerHeight), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    return [...pixel.slice(0, 3)];
  }

  // The mannequins with nothing on are compared with every group, so what was read is kept.
  const known = new WeakMap();
  function pixels(picture) {
    if (!known.has(picture)) known.set(picture, picture.getContext('2d').getImageData(0, 0, picture.width, picture.height).data);
    return known.get(picture);
  }

  /**
   * How much of the wall is hidden at every pixel, 0 to 1. What stands in front of two walls of different
   * colours looks the same in both pictures; what lets the wall through changes along with it.
   */
  function hidden(first, second, walls) {
    const [a, b] = walls;
    const step = a.map((v, k) => v - b[k]);
    const size = step.reduce((sum, v) => sum + v * v, 0);
    const alpha = new Float32Array(first.length / 4);
    for (let i = 0; i < alpha.length; i += 1) {
      let through = 0;
      for (let k = 0; k < 3; k += 1) through += (first[i * 4 + k] - second[i * 4 + k]) * step[k];
      const own = 1 - through / size;
      alpha[i] = own < 0.05 ? 0 : own > 0.95 ? 1 : own;
    }
    return alpha;
  }

  /**
   * The same when the head changed too, between a light and a dark skin: what is behind the clothes is then
   * different at every pixel. Where it hardly is, as in the eyes, the pixels around decide.
   */
  function hiddenByAll(first, second, before, width, height) {
    const count = first.length / 4;
    const alpha = new Float32Array(count);
    const same = new Float32Array(count);
    const size = new Float32Array(count);
    for (let i = 0; i < count; i += 1) {
      for (let k = i * 4; k < i * 4 + 3; k += 1) {
        const step = before[0][k] - before[1][k];
        same[i] += (first[k] - second[k]) * step;
        size[i] += step * step;
      }
    }
    for (let i = 0; i < count; i += 1) {
      let through = same[i];
      let of = size[i];
      const x = i % width;
      const y = (i - x) / width;
      for (let reach = 3; of < 2500 && reach <= 12; reach += 3) {
        through = 0;
        of = 0;
        for (let v = Math.max(0, y - reach); v <= Math.min(height - 1, y + reach); v += 1) {
          for (let u = Math.max(0, x - reach); u <= Math.min(width - 1, x + reach); u += 1) {
            through += same[v * width + u];
            of += size[v * width + u];
          }
        }
      }
      alpha[i] = of ? Math.min(1, Math.max(0, 1 - through / of)) : 0;
    }
    return alpha;
  }

  /** Takes away the mannequin's head where the clothes did not change it. */
  function withoutHead(alpha, head, first, second, before, width, height) {
    const changed = new Float32Array(alpha.length);
    for (let i = 0; i < alpha.length; i += 1) {
      let most = 0;
      for (let k = i * 4; k < i * 4 + 3; k += 1) most = Math.max(most, Math.abs(first[k] - before[0][k]), Math.abs(second[k] - before[1][k]));
      changed[i] = Math.min(1, Math.max(0, (most - 9) / 24));
    }
    return alpha.map((own, i) => {
      if (!own || !head[i]) return own;
      // The neighbours decide about specks and pinholes.
      const x = i % width;
      const y = (i - x) / width;
      let around = 0;
      let count = 0;
      for (let v = Math.max(0, y - 2); v <= Math.min(height - 1, y + 2); v += 1) {
        for (let u = Math.max(0, x - 2); u <= Math.min(width - 1, x + 2); u += 1) {
          around += changed[v * width + u];
          count += 1;
        }
      }
      around /= count;
      return own * (around < 0.3 ? 0 : around > 0.75 ? 1 : changed[i]);
    });
  }

  /**
   * Cuts out what is worn and fits it into a picture of this size. `shot` is the picture before each of the two
   * walls and `bare` the same without clothes. With `swapped`, the head had another skin before the second wall.
   * Null when there is nothing to see.
   */
  function cutOut(shot, bare, walls, swapped, wide, tall) {
    const [picture] = shot;
    const { width, height } = picture;
    const [first, second] = shot.map(pixels);
    const before = bare.map(pixels);
    let alpha;
    if (swapped) alpha = hiddenByAll(first, second, before, width, height);
    else alpha = withoutHead(hidden(first, second, walls), hidden(before[0], before[1], walls), first, second, before, width, height);
    // A little off the edge, where the wall still shines through.
    alpha = alpha.map((own) => Math.min(1, Math.max(0, (own - 0.14) / 0.78)));

    const context = picture.getContext('2d');
    const image = context.createImageData(width, height);
    const { data } = image;
    let left = width;
    let right = -1;
    let top = height;
    let bottom = -1;
    let seen = 0;
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const i = y * width + x;
        const own = alpha[i];
        if (!own) continue;
        // Specks have next to nothing around them; pixels at an edge take the colour of the cloth beside them.
        let around = 0;
        let solid = 0;
        const sum = [0, 0, 0];
        for (let v = Math.max(0, y - 2); v <= Math.min(height - 1, y + 2); v += 1) {
          for (let u = Math.max(0, x - 2); u <= Math.min(width - 1, x + 2); u += 1) {
            const n = v * width + u;
            around += alpha[n];
            if (own < 1 && alpha[n] === 1) {
              for (let k = 0; k < 3; k += 1) sum[k] += first[n * 4 + k] + second[n * 4 + k];
              solid += 2;
            }
          }
        }
        if (around < 5) continue;
        for (let k = 0; k < 3; k += 1) {
          const at = i * 4 + k;
          if (own === 1) data[at] = (first[at] + second[at]) / 2;
          else if (solid) data[at] = sum[k] / solid;
          else data[at] = (first[at] + second[at] - (1 - own) * (before[0][at] + before[1][at])) / (2 * own);
        }
        data[i * 4 + 3] = own * 255;
        if (own > 0.25) {
          seen += 1;
          left = Math.min(left, x);
          right = Math.max(right, x);
          top = Math.min(top, y);
          bottom = Math.max(bottom, y);
        }
      }
    }
    if (seen < 80) return null;
    context.putImageData(image, 0, 0);

    const fitted = document.createElement('canvas');
    fitted.width = wide;
    fitted.height = tall;
    const [w, h] = [right - left + 3, bottom - top + 3];
    const scale = Math.min((wide * 0.92) / w, (tall * 0.92) / h, 1.6);
    const to = fitted.getContext('2d');
    to.imageSmoothingQuality = 'high';
    to.drawImage(picture, left - 1, top - 1, w, h, (wide - w * scale) / 2, (tall - h * scale) / 2, w * scale, h * scale);
    return fitted;
  }

  /** How bright what stands before the walls is, 0 to 255. */
  function brightness(shot, walls) {
    const [first, second] = shot.map(pixels);
    const alpha = hidden(first, second, walls);
    let sum = 0;
    let count = 0;
    alpha.forEach((own, i) => {
      if (own < 1) return;
      sum += (first[i * 4] + first[i * 4 + 1] + first[i * 4 + 2]) / 3;
      count += 1;
    });
    return count > 200 ? sum / count : 0;
  }

  return { take, takeParts, colourAt, cutOut, brightness };
})();
