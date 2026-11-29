globalThis.initTavernSettings = ({ save, settings, ensureSaved, activeRun }) => {
  const get = id => document.getElementById(id);
  const quality = get('v2Quality');
  const status = get('v2SaveStatus');
  const file = get('v2SaveFile');
  quality.value = settings.quality;
  quality.addEventListener('change', () => {
    settings.quality = quality.value;
    settings.light = quality.value !== 'low';
    settings.grain = quality.value === 'high';
    try { save.storage().setItem('dark-tavern-quality', quality.value); } catch {}
    document.dispatchEvent(new Event('tavern-quality'));
  });
  function operate(callback) {
    try {
      if (activeRun()) throw Error('回到酒馆后再导入或恢复，当前冒险进度会保留。');
      callback();
      location.reload();
    } catch (error) {
      status.textContent = error.message;
    }
  }
  get('v2Export').onclick = () => {
    try {
      ensureSaved();
      const url = URL.createObjectURL(new Blob([save.exportText()], { type: 'application/json' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = 'dark-tavern-save-' + new Date().toISOString().slice(0, 10) + '.json';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      status.textContent = '存档已导出。';
    } catch (error) {
      status.textContent = error.message;
    }
  };
  file.addEventListener('change', async () => {
    const selected = file.files[0];
    file.value = '';
    if (!selected) return;
    try {
      if (selected.size > 1024 * 1024) throw Error('存档文件超过 1 MB。');
      const text = await selected.text();
      operate(() => save.replace(text));
    } catch (error) {
      status.textContent = error.message;
    }
  });
  get('v2Import').onclick = () => {
    if (activeRun()) {
      status.textContent = '回到酒馆后即可导入存档。';
      return;
    }
    file.click();
  };
  get('v2Backup').onclick = () => {
    try {
      if (activeRun()) throw Error('回到酒馆后即可备份存档。');
      ensureSaved();
      const data = save.exportText();
      save.storage().setItem(save.backup, data);
      status.textContent = '已备份当前存档。';
    } catch (error) {
      status.textContent = error.message;
    }
  };
  get('v2Restore').onclick = () => operate(() => save.restore());
};
