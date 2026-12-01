/* Shared comparison and dungeon progression rules. */
globalThis.TavernReforged = (() => {
  const paths = Object.freeze([
    { id: 'break', name: '破阵', before: '架势伤害', base: 100, step: 30, unit: '%', detail: '更快打出 Boss 踉跄和处决窗口' },
    { id: 'chain', name: '连锁', before: '额外连锁', base: 0, step: 1, unit: ' 个目标', detail: '命中可以再电击附近目标' },
    { id: 'flow', name: '汲能', before: '击杀回能', base: 0, step: 5, unit: ' 点', detail: '从击杀中取回能量，维持持续输出' }
  ]);

  const floors = [
    ['监牢外环', '近身小群 · 练习翻滚反击', ['slime','goblin','bat']],
    ['监牢外环', '快怪突进 · 留出退路', ['wolf','bat','goblin']],
    ['监牢外环', '蛮王冲锋 · 引它撞柱', ['orc','skeleton','goblin']],
    ['刑廊与墓园', '远近混合 · 优先清理远程', ['skeleton','mage','orc']],
    ['刑廊与墓园', '狭窄火线 · 借石柱切断弹道', ['mage','skeleton','slimeBig']],
    ['刑廊与墓园', '蛤蟆毒池 · 翻滚离开落点', ['priest','slimeBig','orc']],
    ['王庭深部', '减速与护卫 · 优先打断支援', ['priest','spider','skeleton']],
    ['王庭深部', '飞龙俯冲 · 从预警线侧面离开', ['fly','bat','mage']],
    ['王庭深部', '多方向进攻 · 先到补给点整备', ['wolf','mage','priest','orc']],
    ['王庭深部', '蓄力破掩 · 利用发射后的空当', ['skeleton','mage','orc']]
  ];
  const region = floor => floors[Math.max(0, Math.min(floors.length - 1, floor - 1))];
  const loadPathRanks = ranks => Object.fromEntries(paths.map(({id}) => {
    const value = ranks?.[id];
    return [id, Number.isInteger(value) ? Math.max(0, Math.min(3, value)) : 0];
  }));

  function compareWeapon(weapon, buffs = {}) {
    const melee = weapon.type === 'melee';
    const shots = 1 / (weapon.rate * (buffs.rate || 1));
    const hit = weapon.dmg * (buffs.dmg || 1);
    const energy = TavernCombat.energyCost(weapon);
    const regen = (weapon.type === 'staff' ? 13 : 11) * (buffs.enRegen || 1);
    const crit = Math.max(0, Math.min(1, (buffs.crit ?? .1) + (weapon.crit || 0)));
    const pellets = melee ? 1 : Math.max(1, weapon.pellets + (buffs.split || 0));
    // The comparison assumes one projectile lands per shot. Extra projectiles are shown separately.
    return {
      hit, shots, pellets, energy,
      output: hit * (1 + crit * ((buffs.critMul || 2) - 1)) * Math.min(shots, energy ? regen / energy : Infinity),
      type: melee ? 'melee' : weapon.type === 'staff' ? 'staff' : 'bow'
    };
  }

  function weaponVerdict(current, candidate) {
    if (current.type !== candidate.type) return candidate.pellets > current.pellets ? '更多弹丸' : '不同打法';
    if (candidate.output >= current.output * 1.06 && candidate.energy * candidate.shots <= current.energy * current.shots + .1)
      return '持续输出提升';
    if (candidate.output >= current.output * 1.06) return '输出 ↑ · 耗能 ↑';
    if (candidate.pellets > current.pellets) return '覆盖 ↑';
    if (candidate.energy * candidate.shots < current.energy * current.shots - .1) return '耗能更低';
    return '参数对照';
  }

  return Object.freeze({ paths, region, loadPathRanks, compareWeapon, weaponVerdict });
})();
