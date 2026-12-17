// entry.js — the whole chat page as the Pony builds it, and then what the person who
// is looking did before: opened the room list on a phone, or scrolled up.
import { mock } from './mock.js';
import { store } from './server.js';
import 'pony:page'; // the script of docs/index.html, which brings in web/src

const $ = (id) => document.getElementById(id);
const soon = (ready, then) => { const look = () => (ready() ? then() : setTimeout(look, 10)); look(); };

// A browser with no key stops at the door, and that is where the flow starts.
soon(() => (store.door ? !$('gate').hidden : $('log').querySelector('.msg')), () => {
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
  // In the room, as on a phone where a room is a screen of its own: reply to a line.
  // (openRoom forgets a reply, so this waits for the room to be open and drawn.)
  if (store.replying) {
    const inRoom = () => !$('app').dataset.view || $('app').dataset.view === 'room';
    const reply = () => setTimeout(() => window.ponyWalk.replyTo(store.replying), 300);
    if (inRoom()) reply();
    else { const opened = new MutationObserver(() => { if (inRoom()) { opened.disconnect(); reply(); } }); opened.observe($('app'), { attributes: true, attributeFilter: ['data-view'] }); }
  }
  mock.start();
});
