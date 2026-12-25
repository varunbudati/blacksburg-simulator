// What a page is told about the graphics card, for the tests of the first look. Both run in the page before its scripts.

// A renderer's name as a software one gives it.
export function softwareRenderer() {
  const real = WebGL2RenderingContext.prototype.getParameter;
  WebGL2RenderingContext.prototype.getParameter = function (p) {
    return p === 0x9246 ? 'ANGLE (Google, SwiftShader Device, SwiftShader driver)' : real.call(this, p); // UNMASKED_RENDERER_WEBGL
  };
}

// A machine that can run Realistic, whatever draws it: a card's name, plenty of memory and no caveat.
export function capableMachine() {
  const real = WebGL2RenderingContext.prototype.getParameter;
  WebGL2RenderingContext.prototype.getParameter = function (p) {
    return p === 0x9246 ? 'ANGLE (Maker, Card Direct3D11)' : real.call(this, p);
  };
  const context = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type, attributes) {
    if (attributes) delete attributes.failIfMajorPerformanceCaveat;
    return context.call(this, type, attributes);
  };
  Object.defineProperty(Navigator.prototype, 'deviceMemory', { get: () => 8, configurable: true });
}
