import { describe, expect, it } from 'vitest';
import { generalSkins, preferences, validChoice } from './petSkin';

describe('Ice wardrobe', () => {
  it('only offers general outfits and rejects stale or scene IDs', () => {
    expect(Object.keys(generalSkins)).toEqual(['cloud','bear','penguin','sakura','space']);
    for (const id of ['listen','night','academy','toString',null]) expect(validChoice(id)).toBe('cloud');
  });
  it('keeps the chosen pet even with legacy scene settings', () => {
    localStorage.setItem('lo.ice.pet.skin', 'bear');
    localStorage.setItem('lo.ice.pet.scene', 'coach');
    try { expect(preferences().current).toBe('bear'); }
    finally { localStorage.clear(); }
  });
});
