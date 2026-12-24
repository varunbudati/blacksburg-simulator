// upload.js: what is on the graphics card need not be held by the page as well. Only for what is never changed or read
// again; a lost graphics context ends the page, so nothing is ever sent a second time.

function release() { this.array = null; }

export function freeOnUpload(attribute) {
  attribute.onUpload(release);
}

// For a data texture: its image keeps its size.
export function freeImageOnUpload(texture) {
  texture.onUpdate = () => { texture.image.data = null; };
  return texture;
}
