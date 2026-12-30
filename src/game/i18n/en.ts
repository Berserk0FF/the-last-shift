import { ptBR, type LocalePack } from './ptBR.ts';

// Structure prepared for future full English translation
export const en: LocalePack = {
  ...ptBR,
  subtitle: 'Santa Helena Hospital',
  chapter1: 'Chapter I — The Night Shift',
  menu: {
    ...ptBR.menu,
    continueGame: 'Continue',
    newGame: 'New Game',
    loadGame: 'Load Game',
    settings: 'Settings',
    credits: 'Credits',
    noSave: 'No save data found',
    saveSlotLabel: 'Autosave',
    tagline: 'Abandoned for 18 years. Power still hums through the halls.',
    audioHint: 'Use headphones for 3D spatial audio.',
  },
  pause: {
    title: 'Paused',
    resume: 'Resume',
    reloadCheckpoint: 'Last Checkpoint',
    settings: 'Settings',
    mainMenu: 'Main Menu',
  },
  hud: {
    ...ptBR.hud,
    flashlight: 'Flashlight',
    battery: 'Battery',
    stamina: 'Stamina',
    crouch: 'Crouch',
    run: 'Run',
    inventory: 'Inventory',
    pause: 'Pause',
    saved: 'Progress saved',
    hidingHint: 'Press E or button to exit locker',
    desktopHint: 'WASD Move · Mouse Look · Shift Run · C Crouch · F Light · E Interact · Tab Inventory',
    clickToLook: 'Click screen to lock camera',
    powerOff: 'Partial Power',
    powerOn: 'Power Restored',
    objectiveLabel: 'OBJECTIVE',
  },
};

export function getLocale(lang: 'pt-BR' | 'en'): LocalePack {
  return lang === 'en' ? en : ptBR;
}
