// A small YAML reader and writer for one configuration file.
// It handles the subset this file uses: maps, lists, strings, numbers, booleans, and null.
// It does not support anchors, tags, or multiline strings.

const CONFIG_FILE_MAX = 256 * 1024;
const CONFIG_DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function configQuote(value) {
  const text = String(value);
  if (text === '' || /[:#{}[\],&*!|>'"%@`\n\r\\]|^\s|\s$/.test(text) || /^(true|false|null|yes|no|~|-?\d+)$/i.test(text)) {
    return `"${text.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n|\r/g, '\\n')}"`;
  }
  return text;
}

function emitConfigYaml(config, name) {
  const lines = [
    '# Itsa Tab Switcher',
    '# Load this file from Advanced options on another computer to apply the same settings.',
    '# Loading it also saves it in the preset list under the name below.',
    '# Page addresses are the site and path only. The part after ? or # is dropped on load.',
    '# An image or video entry is the file name only. The file stays on the computer where it was chosen.',
    '# This file does not include whether switching is on, or which window it runs in.',
    '',
  ];
  const field = (key, value) => {
    if (value === null) lines.push(`${key}: null`);
    else if (typeof value === 'string') lines.push(`${key}: ${configQuote(value)}`);
    else lines.push(`${key}: ${value}`);
  };
  if (name) field('name', name);
  field('intervalSec', config.intervalSec);
  field('transition', config.transition);
  field('transitionSec', config.transitionSec);
  field('keepAwake', config.keepAwake === true);
  field('fullscreenOnStart', config.fullscreenOnStart === true);
  field('startOnStartup', config.startOnStartup === true);
  field('reloadOnLeave', config.reloadOnLeave === true);
  field('hideCursor', config.hideCursor === true);
  field('imageBg', config.imageBg);
  if (config.imageBgCustom) field('imageBgCustom', config.imageBgCustom);
  field('muteAudio', config.muteAudio === true);
  field('resistMouse', config.resistMouse === true);
  lines.push('randomPool:');
  for (const id of config.randomPool || []) lines.push(`  - ${configQuote(id)}`);
  field('hoursOn', config.hoursOn === true);
  field('hoursMode', 'advanced');
  field('hoursStart', config.hoursStart);
  field('hoursEnd', config.hoursEnd);
  lines.push('hoursDays:');
  for (const day of config.hoursDays || []) lines.push(`  - ${day}`);
  lines.push('hoursWeek:');
  (config.hoursWeek || []).forEach((day, index) => {
    lines.push(`  # ${CONFIG_DAYS[index]}`);
    lines.push(`  - on: ${day.on === true}`);
    lines.push(`    start: ${configQuote(day.start)}`);
    lines.push(`    end: ${configQuote(day.end)}`);
  });
  if (config.playlist === null) {
    lines.push('# No saved page list. Loading this keeps whatever tabs are open.');
    lines.push('playlist: null');
  } else {
    lines.push('playlist:');
    for (const key of config.playlist) {
      const kind = typeof key === 'string' ? ['image', 'video'].find((word) => key.startsWith(`${word}:`)) : null;
      if (kind) lines.push(`  - ${kind}: "${key.slice(kind.length + 1).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`);
      else lines.push(`  - ${configQuote(key)}`);
    }
  }
  lines.push('tabTimes:');
  for (const [key, sec] of Object.entries(config.tabTimes || {})) {
    lines.push(`  ${configQuote(key)}: ${sec}`);
  }
  lines.push('tabMuted:');
  for (const [key, on] of Object.entries(config.tabMuted || {})) {
    if (on === true) lines.push(`  ${configQuote(key)}: true`);
  }
  field('zoomPerPage', config.zoomPerPage === true);
  lines.push('tabZoom:');
  for (const [key, percent] of Object.entries(config.tabZoom || {})) {
    lines.push(`  ${configQuote(key)}: ${percent}`);
  }
  field('perTabTimes', config.perTabTimes === true);
  lines.push('');
  return lines.join('\n');
}

function stripConfigComment(line) {
  let quote = null;
  for (let i = 0; i < line.length; i += 1) {
    const c = line[i];
    if (quote) {
      if (c === '\\' && quote === '"') { i += 1; continue; }
      if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'") { quote = c; continue; }
    if (c === '#') return line.slice(0, i);
  }
  return line;
}

function unquoteConfig(text) {
  const body = text.slice(1, -1);
  if (text[0] === "'") return body.replace(/''/g, "'");
  return body.replace(/\\([n"\\])/g, (all, c) => (c === 'n' ? '\n' : c));
}

function parseConfigScalar(raw) {
  const text = raw.trim();
  if (text === '' || text === '~' || /^null$/i.test(text)) return null;
  if (/^(true|yes)$/i.test(text)) return true;
  if (/^(false|no)$/i.test(text)) return false;
  if (text === '[]') return [];
  if (text === '{}') return {};
  if (/^-?\d+(\.\d+)?$/.test(text)) return Number(text);
  if ((text.startsWith('"') && text.endsWith('"') && text.length >= 2) || (text.startsWith("'") && text.endsWith("'") && text.length >= 2)) {
    return unquoteConfig(text);
  }
  return text;
}

// A colon ends the key only when a space or the end of the line follows it, so a URL can contain colons.
function splitConfigKey(text) {
  let quote = null;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (quote) {
      if (c === '\\' && quote === '"') { i += 1; continue; }
      if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'") { quote = c; continue; }
    if (c === ':' && (text[i + 1] === undefined || text[i + 1] === ' ')) {
      return [text.slice(0, i).trim(), text.slice(i + 1).trim()];
    }
  }
  return null;
}

function configKey(raw) {
  const text = raw.trim();
  if ((text.startsWith('"') && text.endsWith('"')) || (text.startsWith("'") && text.endsWith("'"))) return unquoteConfig(text);
  return text;
}

function parseConfigYaml(text) {
  if (typeof text !== 'string' || !text.trim()) throw new Error('empty');
  if (text.length > CONFIG_FILE_MAX) throw new Error('large');
  const lines = [];
  for (const raw of text.split(/\r?\n/)) {
    if (raw.includes('\t')) throw new Error('tabs');
    const visible = stripConfigComment(raw);
    if (!visible.trim()) continue;
    const indent = visible.match(/^ */)[0].length;
    lines.push({ indent, text: visible.trim() });
  }
  const [value, next] = parseConfigNode(lines, 0);
  if (next !== lines.length || !value || typeof value !== 'object' || Array.isArray(value)) throw new Error('shape');
  return value;
}

function parseConfigNode(lines, i) {
  if (i >= lines.length) return [null, i];
  if (lines[i].text.startsWith('-')) return parseConfigSeq(lines, i, lines[i].indent);
  return parseConfigMap(lines, i, lines[i].indent);
}

function takeConfigValue(lines, i, keyIndent, valueText) {
  if (valueText === '') {
    if (i < lines.length && lines[i].indent > keyIndent) return parseConfigNode(lines, i);
    return [null, i];
  }
  return [parseConfigScalar(valueText), i];
}

function parseConfigMap(lines, i, indent) {
  const out = {};
  while (i < lines.length && lines[i].indent === indent && !lines[i].text.startsWith('-')) {
    const parts = splitConfigKey(lines[i].text);
    if (!parts || !parts[0]) throw new Error('key');
    const key = configKey(parts[0]);
    i += 1;
    const [value, next] = takeConfigValue(lines, i, indent, parts[1]);
    out[key] = value;
    i = next;
  }
  return [out, i];
}

function parseConfigSeq(lines, i, indent) {
  const out = [];
  const keyIndent = indent + 2;
  while (i < lines.length && lines[i].indent === indent && lines[i].text.startsWith('-')) {
    const rest = lines[i].text.slice(1).trim();
    i += 1;
    if (rest === '') {
      const [value, next] = i < lines.length && lines[i].indent > indent ? parseConfigNode(lines, i) : [null, i];
      out.push(value);
      i = next;
      continue;
    }
    const parts = splitConfigKey(rest);
    if (!parts) {
      out.push(parseConfigScalar(rest));
      continue;
    }
    const map = {};
    let key = configKey(parts[0]);
    let valueText = parts[1];
    for (;;) {
      const [value, next] = takeConfigValue(lines, i, keyIndent, valueText);
      map[key] = value;
      i = next;
      if (i >= lines.length || lines[i].indent !== keyIndent || lines[i].text.startsWith('-')) break;
      const more = splitConfigKey(lines[i].text);
      if (!more || !more[0]) throw new Error('key');
      key = configKey(more[0]);
      valueText = more[1];
      i += 1;
    }
    out.push(map);
  }
  return [out, i];
}

globalThis.parseConfigYaml = parseConfigYaml;
globalThis.emitConfigYaml = emitConfigYaml;
