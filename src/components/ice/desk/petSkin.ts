export const generalSkins = {
  cloud: '云朵奶娃', bear: '小熊冰', penguin: '企鹅冰', sakura: '樱花冰', space: '太空冰'
} as const;
export type Choice = keyof typeof generalSkins;
export type Skin = Choice;

export function validChoice(value: string | null): Choice {
  return value && Object.prototype.hasOwnProperty.call(generalSkins, value) ? value as Choice : 'cloud';
}

const prefix = 'lo.ice.pet.';
function read(key: string) {
  try { return localStorage.getItem(prefix + key); } catch { return null; }
}
function save(key: string, value: string) {
  try {
    localStorage.setItem(prefix + key, value);
    window.dispatchEvent(new Event('ice-skin-change'));
    return true;
  } catch { return false; }
}
export const chooseSkin = (choice: Choice) => save('skin', validChoice(choice));
export function preferences() {
  const choice = validChoice(read('skin'));
  return { choice, current: choice };
}

export function watchSkin(update: () => void) {
  const storage = (e: StorageEvent) => { if (!e.key || e.key === prefix + 'skin') update(); };
  window.addEventListener('storage', storage);
  window.addEventListener('ice-skin-change', update);
  window.addEventListener('focus', update);
  update();
  return () => {
    window.removeEventListener('storage', storage);
    window.removeEventListener('ice-skin-change', update);
    window.removeEventListener('focus', update);
  };
}
