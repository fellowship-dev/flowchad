// chart_diff_fixture.mjs — flow files at a base and a head, for chart_diff_test.mjs and
// chart_diff_page_test.mjs. The door is shaped like a chat inn's first visit: an invitation
// link or a saved key, then the rooms. At the head a check of the link comes between them,
// the key screen says more, and the way back from the key is gone.
import fs from 'node:fs';
import path from 'node:path';

const chart = (lines) => `\`\`\`mermaid\nstateDiagram-v2\n${lines.map((l) => `    ${l}`).join('\n')}\n\`\`\`\n`;

export const DOOR_BEFORE = `# Coming in on a phone

- **Value moment:** The key goes in and the inn opens (\`door.key\`).

${chart([
  'state "door.invitation<br/>Paste your invitation link" as invitation',
  'state "door.key<br/>The inn\'s address and your key" as key',
  '[*] --> invitation : open the address with no key kept',
  'invitation --> key : Use a key instead',
  'key --> invitation : Use an invitation link instead',
  'invitation --> [*] : Enter, rooms.room',
  'key --> [*] : Enter, rooms.room',
])}`;

export const DOOR_AFTER = `# Coming in on a phone

- **Value moment:** The key goes in and the inn opens (\`door.key\`).

${chart([
  'state "door.invitation<br/>Paste your invitation link" as invitation',
  'state "door.checking<br/>Checking the link" as checking',
  'state "door.key<br/>The inn\'s address and your key, filled from the link" as key',
  '[*] --> invitation : open the address, no key kept',
  'invitation --> checking : Enter',
  'checking --> key : the inn takes the link',
  'checking --> invitation : the inn refuses it',
  'invitation --> [*] : Enter, rooms.room',
  'key --> [*] : Enter, rooms.room',
])}`;

// Only names move: the alias of one state, and the id of another whose words stay.
export const ROOMS_BEFORE = `# The rooms

- **Value moment:** A message is sent (\`rooms.sent\`).

${chart([
  'state "rooms.list<br/>Every room you are in" as list',
  'state "rooms.room<br/>One room, its messages" as room',
  'state "rooms.sent<br/>Your message, in the room" as sent',
  '[*] --> list',
  'list --> room : pick a room',
  'room --> sent : Send',
  'room --> list : Back',
])}`;

export const ROOMS_AFTER = `# The rooms

- **Value moment:** A message is sent (\`rooms.sent\`).

${chart([
  'state "rooms.lobby<br/>Every room you are in" as lobby',
  'state "rooms.room<br/>One room, its messages" as one_room',
  'state "rooms.sent<br/>Your message, in the room" as sent',
  '[*] --> lobby',
  'lobby --> one_room : pick a room',
  'one_room --> sent : Send',
  'one_room --> lobby : Back',
])}`;

export const GONE = `# An old help page

${chart(['state "help.page<br/>Help" as page', '[*] --> page'])}`;

export function writeSides(dir, { before = { door: DOOR_BEFORE, rooms: ROOMS_BEFORE, help: GONE }, after = { door: DOOR_AFTER, rooms: ROOMS_AFTER } } = {}) {
  for (const [side, files] of [['before', before], ['after', after]]) {
    fs.mkdirSync(path.join(dir, side), { recursive: true });
    for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, side, `${name}.md`), text);
  }
  return { before: path.join(dir, 'before'), after: path.join(dir, 'after') };
}
