// Renders lyrics and keeps the current line centered. Used by the main page,
// the full-screen stage and the projector window.
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

export class LyricsView {
  constructor(root) {
    this.root = root;
    root.classList.add('lyrics');
    this.inner = el('div', 'lyrics-inner');
    root.replaceChildren(this.inner);
    this.mode = 'empty';
    this.lines = [];
    this.els = [];
    this.active = -2;
    this.durationMs = 0;
    new ResizeObserver(() => this.relayout()).observe(root);
  }

  setMessage(text) {
    this.mode = 'msg';
    this.lines = [];
    this.els = [];
    this.active = -2;
    this.inner.style.transform = '';
    this.inner.replaceChildren(el('p', 'lyrics-msg', text));
  }

  /** data: {lines:[{t,text}], plain:string} */
  setLyrics(data, durationMs) {
    this.durationMs = durationMs || 0;
    this.active = -2;
    if (data.lines?.length) {
      this.mode = 'synced';
      this.lines = data.lines;
      this.els = data.lines.map((l) => el('p', 'line', l.text || '♪'));
    } else if (data.plain) {
      this.mode = 'plain';
      this.lines = [];
      this.els = data.plain.split(/\r?\n/).map((t) => el('p', 'line plain', t || '\u00a0'));
    } else {
      this.setMessage('Sin letra');
      return;
    }
    this.inner.replaceChildren(...this.els);
    this.inner.style.transform = 'translateY(0)';
    this.root.classList.toggle('is-plain', this.mode === 'plain');
  }

  update(posMs) {
    if (this.mode === 'synced') {
      // Last line whose time is <= position (binary search).
      let lo = 0;
      let hi = this.lines.length - 1;
      let i = -1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (this.lines[mid].t <= posMs) {
          i = mid;
          lo = mid + 1;
        } else hi = mid - 1;
      }
      if (i !== this.active) {
        this.els[this.active]?.classList.remove('active');
        this.els.forEach((e, k) => e.classList.toggle('past', k < i));
        this.els[i]?.classList.add('active');
        this.active = i;
        this.center(i);
      }
    } else if (this.mode === 'plain' && this.durationMs) {
      // Unsynced lyrics: scroll approximately along with the song.
      const max = Math.max(0, this.inner.scrollHeight - this.root.clientHeight);
      const frac = Math.min(1, Math.max(0, posMs / this.durationMs));
      this.inner.style.transform = `translateY(${-max * frac}px)`;
    }
  }

  center(i) {
    const target = this.els[Math.max(i, 0)];
    if (!target) return;
    const offset = target.offsetTop + target.offsetHeight / 2 - this.root.clientHeight / 2;
    this.inner.style.transform = `translateY(${-Math.max(0, offset)}px)`;
  }

  relayout() {
    if (this.mode === 'synced') this.center(this.active);
  }
}
