import { writeFile } from 'node:fs/promises';

const sourceUrl = 'https://www.unicode.org/Public/emoji/latest/emoji-test.txt';
const response = await fetch(sourceUrl);
if (!response.ok) {
  throw new Error(`Could not download the latest Unicode Emoji data: ${response.status}`);
}

const source = await response.text();
const versionMatch = source.match(/^# Version: ([\d.]+)$/m);
if (!versionMatch) throw new Error('The Unicode Emoji data did not declare a version.');
const unicodeVersion = versionMatch[1];
const groups = [];
const groupsByName = new Map();
let currentGroup = '';
let currentSubgroup = '';

for (const line of source.split(/\r?\n/)) {
  const groupMatch = line.match(/^# group: (.+)$/);
  if (groupMatch) {
    currentGroup = groupMatch[1];
    currentSubgroup = '';
    if (currentGroup !== 'Component') {
      const category = { name: currentGroup, slug: currentGroup.toLowerCase().replace(/[^a-z0-9]+/g, '-'), emojis: [] };
      groups.push(category);
      groupsByName.set(currentGroup, category);
    }
    continue;
  }

  const subgroupMatch = line.match(/^# subgroup: (.+)$/);
  if (subgroupMatch) {
    currentSubgroup = subgroupMatch[1];
    continue;
  }

  const emojiMatch = line.match(/^([0-9A-F ]+)\s*;\s*fully-qualified\s+#\s+\S+\s+E[\d.]+\s+(.+)$/);
  if (!emojiMatch || currentGroup === 'Component') continue;

  const codePoints = emojiMatch[1].trim().split(/\s+/).map(value => Number.parseInt(value, 16));
  const category = groupsByName.get(currentGroup);
  if (!category || codePoints.some(value => !Number.isInteger(value))) {
    throw new Error(`Invalid emoji record in Unicode Emoji ${unicodeVersion} data: ${line}`);
  }

  category.emojis.push({
    emoji: String.fromCodePoint(...codePoints),
    name: emojiMatch[2],
    subgroup: currentSubgroup,
  });
}

const emojiCount = groups.reduce((count, group) => count + group.emojis.length, 0);
if (groups.length !== 9 || emojiCount < 3900) {
  throw new Error(`Unexpected Unicode Emoji ${unicodeVersion} data: ${groups.length} categories, ${emojiCount} emojis`);
}

const data = { unicodeVersion, sourceUrl, emojiCount, categories: groups };
await writeFile(new URL('../backoffice/emoji-data.json', import.meta.url), JSON.stringify(data));
