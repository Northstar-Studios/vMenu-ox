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

  /** The middle of the screen as a picture of this size. */
  function take(width, height) {
    if (!gl) start();
    gl.canvas.width = innerWidth;
    gl.canvas.height = innerHeight;
    gl.viewport(0, 0, innerWidth, innerHeight);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    const picture = document.createElement('canvas');
    picture.width = width;
    picture.height = height;
    const context = picture.getContext('2d');
    context.imageSmoothingQuality = 'high';
    const part = Math.min(innerWidth, (innerHeight * width) / height);
    context.drawImage(gl.canvas, (innerWidth - part) / 2, 0, part, innerHeight, 0, 0, width, height);
    return picture;
  }

  /** Clears the green wall behind the clothes. */
  function cutOut(picture) {
    const context = picture.getContext('2d');
    const image = context.getImageData(0, 0, picture.width, picture.height);
    const { data } = image;
    for (let i = 0; i < data.length; i += 4) {
      const others = Math.max(data[i], data[i + 2]);
      const green = data[i + 1] > 40 ? (data[i + 1] - others) / data[i + 1] : 0;
      if (green > 0.42) {
        data[i + 3] = 255 * Math.max(0, 1 - (green - 0.42) / 0.26);
        data[i + 1] = others;
      }
    }
    context.putImageData(image, 0, 0);
    return picture;
  }

  /** Whether nothing came through, so that no black pictures are shown as clothes. */
  function isEmpty(picture) {
    const small = document.createElement('canvas');
    small.width = small.height = 8;
    const context = small.getContext('2d');
    context.drawImage(picture, 0, 0, 8, 8);
    return context.getImageData(0, 0, 8, 8).data.every((v, i) => i % 4 === 3 || v < 3);
  }

  return { take, cutOut, isEmpty };
})();
