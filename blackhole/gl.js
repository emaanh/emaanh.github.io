// The few things the picture asks of WebGL, in a shorter form.

// one triangle that covers the whole of whatever is being drawn into
const VERT = `#version 300 es
void main() { vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;

export function toolkit(gl) {
  // the kinds of image used: the numbers kept for each pixel, and how exactly
  const formats = {
    rgba32f: [gl.RGBA32F, gl.RGBA, gl.FLOAT],
    rg32f: [gl.RG32F, gl.RG, gl.FLOAT],
    r32f: [gl.R32F, gl.RED, gl.FLOAT],
    rgba16f: [gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT],
    rg16f: [gl.RG16F, gl.RG, gl.HALF_FLOAT],
    rg8: [gl.RG8, gl.RG, gl.UNSIGNED_BYTE]
  };

  function program(frag) {
    const id = gl.createProgram(), found = {};
    for (const [type, source] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, frag]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source); gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
      gl.attachShader(id, shader);
    }
    gl.linkProgram(id);
    if (!gl.getProgramParameter(id, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(id));
    return { id, at(name) { return name in found ? found[name] : (found[name] = gl.getUniformLocation(id, name)); } };
  }

  // an image: smooth ones are blended between their pixels, repeating ones start again past their edges
  function texture(w, h, format, { smooth = false, repeat = false, data = null } = {}) {
    const [inner, outer, type] = formats[format], id = gl.createTexture();
    const filter = smooth ? gl.LINEAR : gl.NEAREST, wrap = repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
    gl.bindTexture(gl.TEXTURE_2D, id);
    gl.texImage2D(gl.TEXTURE_2D, 0, inner, w, h, 0, outer, type, data);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    return id;
  }

  // a place to draw into: one or more images of the same size
  function target(w, h, kinds, options) {
    const images = kinds.map((format) => texture(w, h, format, options)), places = images.map((image, i) => gl.COLOR_ATTACHMENT0 + i);
    const buffer = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
    images.forEach((image, i) => { gl.framebufferTexture2D(gl.FRAMEBUFFER, places[i], gl.TEXTURE_2D, image, 0); });
    gl.drawBuffers(places);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { w, h, images, buffer };
  }
  function discard({ images, buffer }) { images.forEach((image) => { gl.deleteTexture(image); }); gl.deleteFramebuffer(buffer); }

  // a number, a list of two or three, or a turning of space (nine, as three columns)
  function uniform(at, value) {
    if (typeof value === 'number') gl.uniform1f(at, value);
    else if (value.length === 2) gl.uniform2f(at, value[0], value[1]);
    else if (value.length === 3) gl.uniform3f(at, value[0], value[1], value[2]);
    else gl.uniformMatrix3fv(at, false, value);
  }

  // draws with one program into a target; textures and uniforms go by their names in the shader
  function pass(p, into, textures, uniforms) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, into.buffer);
    gl.viewport(0, 0, into.w, into.h);
    gl.useProgram(p.id);
    Object.keys(textures).forEach((name, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, textures[name]); gl.uniform1i(p.at(name), i); });
    Object.keys(uniforms).forEach((name) => { uniform(p.at(name), uniforms[name]); });
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  return { program, texture, target, discard, pass };
}
