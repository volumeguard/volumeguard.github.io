import { initCursor, initMagnets } from './cursor';
import { root } from './dom';
import { initHeader } from './header';
import { expectGl, startLoader } from './loader';
import { playIntro, watchReveals } from './reveal';
import { initSmoothScroll } from './smooth';
import { splitHeadings } from './split';
import { arrive, initTransitions } from './transition';

export interface BootOptions {
  /** The page renders a 3D scene and the loader should wait for its first frame. */
  gl?: boolean;
  /** Set false to skip the loader curtain and play the entrance straight away. */
  loader?: boolean;
}

/** Shared start-up for every page: chrome, motion system and the loader curtain. */
export function boot(options: BootOptions = {}): void {
  if (options.gl) expectGl();
  initTransitions();
  splitHeadings();
  watchReveals();
  initSmoothScroll();
  initHeader();
  initCursor();
  initMagnets();
  const ready = (): void => {
    arrive();
    setTimeout(playIntro, root.classList.contains('tx-in') ? 300 : 450);
  };
  if (options.loader === false) {
    root.classList.add('loaded');
    ready();
  } else {
    startLoader(ready);
  }
}
