/* public/gill/turn.js
   Phones held upright (or that won't rotate, like some Samsungs with auto-rotate off):
   the whole game turns sideways on screen, so it always plays in landscape.
   Sizes, touches and boxes are reported to the game as if the phone were turned. */
(function () {
  if (!window.matchMedia || !matchMedia("(pointer: coarse)").matches) return;
  const portrait = matchMedia("(orientation: portrait)");
  const T = window.GILL_TURN = { on: false };
  const rw = () => document.documentElement.clientWidth, rh = () => document.documentElement.clientHeight;
  const def = (obj, key, get) => { try { Object.defineProperty(obj, key, { configurable: true, get }); } catch (e) { /* leave it */ } };
  def(window, "innerWidth", () => T.on ? rh() : rw());
  def(window, "innerHeight", () => T.on ? rw() : rh());
  const dx = Object.getOwnPropertyDescriptor(MouseEvent.prototype, "clientX"), dy = Object.getOwnPropertyDescriptor(MouseEvent.prototype, "clientY");
  if (dx && dy && dx.get && dy.get) {
    def(MouseEvent.prototype, "clientX", function () { return T.on ? dy.get.call(this) : dx.get.call(this); });
    def(MouseEvent.prototype, "clientY", function () { return T.on ? rw() - dx.get.call(this) : dy.get.call(this); });
  }
  const gb = Element.prototype.getBoundingClientRect;
  Element.prototype.getBoundingClientRect = function () {
    const r = gb.call(this);
    if (!T.on) return r;
    const W = rw();
    return new DOMRect(r.top, W - r.right, r.height, r.width);
  };
  const apply = () => {
    T.on = portrait.matches;
    const d = document.documentElement;
    d.classList.toggle("turned", T.on);
    // the size the turned page is drawn at, handed to the stylesheet so the picture on screen and the sizes
    // reported above are the same thing: turned, the page is as wide as the phone is tall and the other way round
    if (T.on) { d.style.setProperty("--rot-w", rh() + "px"); d.style.setProperty("--rot-h", rw() + "px"); }
    else { d.style.removeProperty("--rot-w"); d.style.removeProperty("--rot-h"); }
    dispatchEvent(new Event("resize"));
  };
  // iPhone reports the new screen size a beat after it says it has turned, so a page sized at the moment of
  // turning comes out too big (it looks zoomed in). Size again as the numbers settle, and put the page back at
  // the top: Safari can leave it scrolled a little after turning.
  let settleT = [];
  const settle = () => {
    apply();
    settleT.forEach(clearTimeout);
    settleT = [80, 250, 600, 1200].map(ms => setTimeout(() => { try { window.scrollTo(0, 0); } catch (e) { } apply(); }, ms));
  };
  try { document.documentElement.style.webkitTextSizeAdjust = "100%"; document.documentElement.style.textSizeAdjust = "100%"; } catch (e) { /* older browsers */ }
  portrait.addEventListener ? portrait.addEventListener("change", settle) : portrait.addListener(settle);
  addEventListener("orientationchange", settle);
  addEventListener("resize", () => { if (T.on !== portrait.matches) settle(); });
  if (window.visualViewport) visualViewport.addEventListener("resize", () => { if (T.on) apply(); });
  if (document.documentElement) apply(); else addEventListener("DOMContentLoaded", apply);
})();
