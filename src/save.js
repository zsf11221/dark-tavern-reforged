/* Dark Tavern portable saves. The original key remains readable by V1. */
globalThis.TavernSave = (() => {
  const key = 'xiang-su-di-lao-she-ji-save-v1';
  const backup = key + ':v2-backup';
  const format = 'dark-tavern';
  const version = 2;
  const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const safeNumber = value => typeof value === 'number' && Number.isFinite(value) && value >= 0;
  const forbidden = new Set(['__proto__', 'constructor', 'prototype']);
  const heroIds = ['knight', 'assassin', 'mage', 'ranger', 'beast', 'cleric'];
  const weaponRecord = value => object(value) && typeof value.name === 'string' &&
    ['bow', 'ranged', 'melee', 'staff'].includes(value.type) && safeNumber(value.dmg) &&
    safeNumber(value.rate) && value.rate > 0 && Number.isInteger(value.rar) && value.rar >= 0 && value.rar <= 4;

  function inspect(text) {
    if (typeof text !== 'string' || text.length > 1024 * 1024) throw Error('存档文件超过 1 MB。');
    let value;
    try {
      value = JSON.parse(text, (name, entry) => {
        if (forbidden.has(name) || /[<>"']/.test(name) ||
            (typeof entry === 'string' && /[<>]/.test(entry))) throw Error('非法属性');
        return entry;
      });
    } catch {
      throw Error('JSON 损坏或含有无效属性。');
    }
    if (!object(value)) throw Error('无法识别此存档。');
    if ('format' in value || 'version' in value) {
      if (value.format !== format || value.version !== version) throw Error('不支持此存档格式或版本。');
      value = value.data;
    }
    if (!object(value) || !object(value.meta)) throw Error('缺少存档进度记录。');
    const { meta, checkpoint = null } = value;
    const counters = ['bank', 'gems', 'tdBest', 'best', 'total', 'runs', 'totalKills', 'bossKills'];
    const legacyCounter = counters.some(name => name in meta);
    if (!legacyCounter || counters.some(name => name in meta && !safeNumber(meta[name]))) {
      throw Error('进度数据缺失或金币、魔晶、层数无效。');
    }
    for (const name of ['forged', 'seen', 'ach', 'board', 'mainClaimed']) {
      if (name in meta && !Array.isArray(meta[name])) throw Error('进度列表损坏。');
    }
    for (const name of ['lv', 'mats', 'mirror', 'forms']) {
      if (name in meta && !object(meta[name])) throw Error('强化数据损坏。');
    }
    if (checkpoint !== null) {
      const vital = ['maxhp', 'maxar', 'maxen', 'speed', 'coins', 'kills', 'coinTotal', 'time'];
      if (!object(checkpoint) || checkpoint.floor !== 6 || !weaponRecord(checkpoint.weapon) ||
          (checkpoint.backupWeapon != null && !weaponRecord(checkpoint.backupWeapon)) ||
          !object(checkpoint.buffs) || !safeNumber(checkpoint.buffs.dmg) ||
          vital.some(name => !safeNumber(checkpoint[name])) ||
          checkpoint.maxhp <= 0 || checkpoint.maxen <= 0 || checkpoint.speed <= 0 ||
          (checkpoint.heroId && !heroIds.includes(checkpoint.heroId)) ||
          (!checkpoint.heroId && (!Number.isInteger(checkpoint.heroIdx) || checkpoint.heroIdx < 0 || checkpoint.heroIdx > 4))) {
        throw Error('检查点损坏。');
      }
    }
    return { meta, checkpoint };
  }

  function storage() {
    const platform = globalThis.wx;
    if (typeof platform?.getStorageSync !== 'function' ||
        typeof platform?.setStorageSync !== 'function') return globalThis.localStorage;
    return {
      getItem(name) {
        // WeChat returns an empty string for a missing key.
        const value = platform.getStorageSync(name);
        return value === '' || value == null ? null : value;
      },
      setItem(name, value) {
        platform.setStorageSync(name, value);
      }
    };
  }

  function exportText(adapter = storage()) {
    const data = inspect(adapter.getItem(key));
    return JSON.stringify({ format, version, data }, null, 2);
  }

  function replace(text, adapter = storage()) {
    const data = inspect(text);
    const current = adapter.getItem(key);
    if (current !== null) adapter.setItem(backup, current);
    adapter.setItem(key, JSON.stringify(data));
    return data;
  }

  function restore(adapter = storage()) {
    const previous = adapter.getItem(backup);
    if (!previous) throw Error('尚无可恢复的备份。');
    return replace(previous, adapter);
  }

  return Object.freeze({ key, backup, storage, inspect, exportText, replace, restore });
})();
