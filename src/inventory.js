globalThis.TavernInventory = (() => {
  const runes = Object.freeze({
    ember: { name: '余烬', build: '烈焰爆破', color: '#ff8a5c', text: '燃烧击杀触发爆破，烈焰塔扩大爆破范围。' },
    winter: { name: '霜心', build: '极寒控制', color: '#99ddf6', text: '命中已减速的普通敌人可使其冻结，寒冰塔延长冻结。' },
    storm: { name: '雷痕', build: '雷霆连锁', color: '#ffe28f', text: '攻击会连锁；在法阵中或靠近雷霆塔时多跳一次。' },
    grave: { name: '墓契', build: '亡灵召唤', color: '#bcadff', text: '击杀可唤出近卫，驭兽师与亡灵祭坛提高召唤上限。' },
    ward: { name: '金誓', build: '圣盾反伤', color: '#f2d8a0', text: '骑士或牧师施法获得反伤圣盾；圣光祭坛强化反伤。' },
    blade: { name: '夜刃', build: '暴击刺杀', color: '#f297aa', text: '暴击给敌人留下索命印记；盗贼可延长印记和恢复技能。' }
  });
  const ids = Object.keys(runes);

  function imbue(weapon, rng = Math.random) {
    if (weapon.rar < 1 || rng() >= .42) return weapon;
    const weighted = [weapon.burn ? 'ember' : null, weapon.slow ? 'winter' : null,
      weapon.chain ? 'storm' : null, weapon.summon ? 'grave' : null,
      weapon.type === 'melee' ? 'ward' : null, weapon.crit ? 'blade' : null].filter(Boolean);
    const pool = weighted.length ? ids.concat(weighted, weighted) : ids;
    const rune = pool[Math.floor(rng() * pool.length)];
    return { ...weapon, rune, trait: weapon.trait + ' · ' + runes[rune].name };
  }

  return Object.freeze({ runes, imbue });
})();
