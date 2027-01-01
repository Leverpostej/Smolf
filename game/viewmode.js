// The camera's view mode: one button switches between following the play and the whole map.
// Whole map, once chosen, stays for the rest of the match: turn starts, shots and closing the
// menu all return to it. The button shows what pressing it will do: ⤢ whole map, or ◎ back to
// the ball (in whole-map mode, or after the player dragged the view away). UI only.

const WHOLE = { icon: '⤢', title: 'Whole map (O)' };
const BACK = { icon: '◎', title: 'Back to the ball (O)' };

export class ViewMode {
  /** follow(): back to following the play (the start zone while placing, else the active ball). */
  constructor(camera, button, follow) {
    this.camera = camera;
    this.button = button;
    this.follow = follow;
    this.whole = false;
    this.shown = null;
    if (button) button.addEventListener('click', () => this.toggle());
  }

  /** A new match starts in follow mode. */
  reset() {
    this.whole = false;
    this.refresh();
  }

  toggle() {
    if (this.whole || this.camera.free) this.back();
    else {
      this.whole = true;
      this.camera.overview();
    }
    this.refresh();
  }

  /** Back to following the ball (and out of whole-map mode). */
  back() {
    this.whole = false;
    this.follow();
    this.refresh();
  }

  /** A turn starts or an overlay closes: return to the mode's view. */
  settle() {
    if (this.whole) this.camera.overview();
    else this.follow();
  }

  /** A shot was fired: whole-map mode keeps the whole map; otherwise follow the ball. */
  shot() {
    if (this.whole) this.camera.overview();
    else this.camera.free = false;
  }

  /** The window changed size: whole-map mode fits the map again. */
  resized() {
    if (this.whole) this.camera.overview();
  }

  /** Keeps the button's icon in step (cheap: it touches the DOM only on a change). */
  refresh() {
    const want = this.whole || this.camera.free ? BACK : WHOLE;
    if (want === this.shown || !this.button) return;
    this.shown = want;
    this.button.textContent = want.icon;
    this.button.title = want.title;
    this.button.setAttribute('aria-label', want.title.replace(/ \(O\)$/, ''));
  }
}
