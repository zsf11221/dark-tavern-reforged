/* Shared rune rules. Effects are applied through the original damage and ability entry points. */
globalThis.TavernCombat = (() => {
  function augmentedChain(original, rune, inCircle, thunder) {
    return rune === 'storm' ? original + 1 + Number(inCircle || thunder) : original;
  }

  function frostDuration(rune, enemy, hasTower) {
    if (rune !== 'winter' || enemy.boss || enemy.miniBoss || enemy.kind === 'boss') return 0;
    if (enemy.slowT <= 0 || enemy.runeFreezeUntil > 0) return 0;
    return hasTower ? .9 : .55;
  }

  function summonLimit(hero, hasAltar) {
    return 2 + Number(hero === 'beast') + Number(hasAltar);
  }

  function energyCost(weapon) {
    return weapon.type === 'staff' ? Math.round(weapon.cost * 3) / 4 : weapon.cost;
  }

  return Object.freeze({ augmentedChain, frostDuration, summonLimit, energyCost });
})();
