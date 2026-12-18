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
      this.els = data.lines.map((l) => {
        // Inline span so the karaoke fill follows reading order across wrapped lines.
        const p = el('p', 'line');
        p.append(el('span', 'txt', l.text || '♪'));
        return p;
      });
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
        const prev = this.els[this.active];
        if (prev) {
          prev.classList.remove('active');
          prev.style.removeProperty('--p');
        }
        this.els.forEach((e, k) => {
          e.classList.toggle('past', k < i);
          e.classList.toggle('next', k === i + 1);
        });
        this.els[i]?.classList.add('active');
        this.active = i;
        this.center(i);
      }
      // Karaoke: fill the current line from left to right while it's sung.
      const cur = this.lines[i];
      if (cur) {
        const p = Math.min(1, Math.max(0, (posMs - cur.t) / this.lineDuration(i)));
        this.els[i].style.setProperty('--p', `${(p * 100).toFixed(1)}%`);
      }
    } else if (this.mode === 'plain' && this.durationMs) {
      // Unsynced lyrics: scroll approximately along with the song.
      const max = Math.max(0, this.inner.scrollHeight - this.root.clientHeight);
      const frac = Math.min(1, Math.max(0, posMs / this.durationMs));
      this.inner.style.transform = `translateY(${-max * frac}px)`;
    }
  }

  /**
   * How long a line takes to be sung. LRC only says when each line starts, so use the
   * time until the next line, but not more than a reasonable time for its length
   * (otherwise the fill would crawl through instrumental breaks).
   */
  lineDuration(i) {
    const cur = this.lines[i];
    const next = this.lines[i + 1];
    const gap = next ? next.t - cur.t : 4000;
    const byLength = 900 + (cur.text || '').length * 110;
    return Math.max(300, Math.min(gap, byLength));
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
