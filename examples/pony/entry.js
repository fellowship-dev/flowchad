// entry.js — the whole chat page as the Pony builds it, and then what the person who
// is looking did before: opened the room list on a phone, or scrolled up.
import { mock } from './mock.js';
import { store } from './server.js';
import 'pony:page'; // the script of docs/index.html, which brings in web/src

const $ = (id) => document.getElementById(id);
const soon = (ready, then) => { const look = () => (ready() ? then() : setTimeout(look, 10)); look(); };

soon(() => $('log').querySelector('.msg'), () => {
  if (store.up) $('log').scrollTop = 0;
  // the list slides in: wait until it stands still, or its buttons are not there to press
  if (store.menu && $('roomsBtn').offsetParent) { $('roomsBtn').click(); soon(() => $('rooms').getBoundingClientRect().left >= 0 || !$('rooms').classList.contains('open'), () => {}); }
  if (store.hasty) {
    const opened = new MutationObserver(() => {
      if ($('sheet').hidden) return;
      opened.disconnect(); store.pressed = true;
      setTimeout(() => [...$('sheet').querySelectorAll('button')].find((b) => b.textContent === 'Save')?.click(), 0);
    });
    opened.observe($('sheet'), { attributes: true, childList: true });
  }
  mock.start();
});
