import type {
  GameSettings,
  HUDStateSnapshot,
  InventoryItem,
  QualityPreset,
  ToastMessage,
} from '../types.ts';
import type { LocalePack } from '../i18n/ptBR.ts';

export interface UICallbacks {
  onContinue: () => void;
  onNewGame: () => void;
  onLoadGame: () => void;
  onResume: () => void;
  onReloadCheckpoint: () => void;
  onMainMenu: () => void;
  onInteract: () => void;
  onToggleFlashlight: () => void;
  onToggleCrouch: () => void;
  onToggleInventory: () => void;
  onTogglePause: () => void;
  onUseItem: (itemId: string) => void;
  onInspectDoc: (item: InventoryItem) => void;
  onCloseModal: () => void;
  onSubmitKeypad: (code: string) => boolean;
  onUpdateSettings: (partial: Partial<GameSettings>) => void;
  onResetSettings: () => void;
  onTouchMove: (x: number, y: number) => void;
  onTouchLook: (dx: number, dy: number) => void;
  onTouchRun: (running: boolean) => void;
  onRequestPointerLock: () => void;
}

export class UIManager {
  private readonly root: HTMLElement;
  private readonly cb: UICallbacks;
  private locale: LocalePack;
  private settings: GameSettings;

  private activeDoc: InventoryItem | null = null;
  private showSettingsOverlay = false;
  private showCreditsOverlay = false;
  private keypadBuffer = '';
  private keypadError = false;
  private toasts: ToastMessage[] = [];
  private nextToastId = 1;

  // Dynamic overlay elements
  private fxDanger: HTMLElement | null;
  private fxHiding: HTMLElement | null;
  private fxFlash: HTMLElement | null;

  // Cached HUD DOM refs for zero-jank updates
  private hudZoneEl: HTMLElement | null = null;
  private hudPowerDotEl: HTMLElement | null = null;
  private hudObjTitleEl: HTMLElement | null = null;
  private hudObjDescEl: HTMLElement | null = null;
  private hudReticleEl: HTMLElement | null = null;
  private hudPromptEl: HTMLElement | null = null;
  private hudPromptTextEl: HTMLElement | null = null;
  private hudBatteryFillEl: HTMLElement | null = null;
  private hudBatteryValEl: HTMLElement | null = null;
  private hudStaminaFillEl: HTMLElement | null = null;
  private hudSaveEl: HTMLElement | null = null;
  private hudHidingBannerEl: HTMLElement | null = null;
  private touchLayerEl: HTMLElement | null = null;
  private toastContainerEl: HTMLElement | null = null;

  private lastPhase: HUDStateSnapshot['phase'] | null = null;
  private lastModalKey = '';

  constructor(
    root: HTMLElement,
    locale: LocalePack,
    settings: GameSettings,
    callbacks: UICallbacks
  ) {
    this.root = root;
    this.locale = locale;
    this.settings = settings;
    this.cb = callbacks;
    this.fxDanger = document.getElementById('fx-danger');
    this.fxHiding = document.getElementById('fx-hiding');
    this.fxFlash = document.getElementById('fx-flash');
    this.applyTouchCssVars();
  }

  public setLocale(locale: LocalePack): void {
    this.locale = locale;
    this.lastModalKey = '';
  }

  public setSettings(settings: GameSettings): void {
    this.settings = settings;
    this.applyTouchCssVars();
    this.lastModalKey = '';
  }

  private applyTouchCssVars(): void {
    document.documentElement.style.setProperty('--touch-scale', String(this.settings.touchScale));
    document.documentElement.style.setProperty('--touch-opacity', String(this.settings.touchOpacity));
  }

  public openDocument(item: InventoryItem): void {
    this.activeDoc = item;
    this.lastModalKey = '';
  }

  public triggerFlash(color = '#ffffff', peakOpacity = 0.55): void {
    if (!this.fxFlash) return;
    this.fxFlash.style.background = color;
    this.fxFlash.style.opacity = String(peakOpacity);
    setTimeout(() => {
      if (this.fxFlash) this.fxFlash.style.opacity = '0';
    }, 140);
  }

  public pushToast(text: string, kind: ToastMessage['kind'] = 'info', durationMs = 3600): void {
    const id = this.nextToastId++;
    this.toasts.push({ id, text, kind, durationMs });
    this.renderToasts();
    setTimeout(() => {
      this.toasts = this.toasts.filter((t) => t.id !== id);
      this.renderToasts();
    }, durationMs);
  }

  private renderToasts(): void {
    if (!this.toastContainerEl) return;
    this.toastContainerEl.innerHTML = '';
    for (const t of this.toasts) {
      const el = document.createElement('div');
      el.className = `toast ${t.kind}`;
      el.textContent = t.text;
      this.toastContainerEl.appendChild(el);
    }
  }

  public isTouchVisible(): boolean {
    if (this.settings.showTouchControls === 'always') return true;
    if (this.settings.showTouchControls === 'never') return false;
    return 'ontouchstart' in window || navigator.maxTouchPoints > 0 || window.innerWidth <= 900;
  }

  public update(snapshot: HUDStateSnapshot, utilityItems: InventoryItem[], docs: InventoryItem[]): void {
    // Update atmospheric post-overlays smoothly
    if (this.fxDanger) {
      const showDanger = snapshot.phase === 'playing' || snapshot.phase === 'hiding' || snapshot.phase === 'dying';
      this.fxDanger.style.opacity = showDanger ? String(Math.min(0.95, snapshot.dangerLevel * 0.9)) : '0';
    }
    if (this.fxHiding) {
      this.fxHiding.style.opacity = snapshot.phase === 'hiding' ? '1' : '0';
    }

    const modalKey = `${snapshot.phase}|${this.showSettingsOverlay}|${this.showCreditsOverlay}|${this.activeDoc?.id ?? ''}|${this.keypadBuffer}|${this.keypadError}|${snapshot.hasSave}|${utilityItems.length}|${docs.length}|${this.settings.quality}|${this.settings.language}|${this.settings.showTouchControls}`;

    if (this.lastPhase !== snapshot.phase || this.lastModalKey !== modalKey) {
      this.lastPhase = snapshot.phase;
      this.lastModalKey = modalKey;
      this.renderFull(snapshot, utilityItems, docs);
      return;
    }

    // Fast path: update live HUD meters & prompts without rebuilding DOM
    if (snapshot.phase === 'playing' || snapshot.phase === 'hiding') {
      this.updateHudFast(snapshot);
    }
  }

  private renderFull(
    snapshot: HUDStateSnapshot,
    utilityItems: InventoryItem[],
    docs: InventoryItem[]
  ): void {
    this.root.innerHTML = '';

    // Always mount toast layer on active views
    if (snapshot.phase !== 'menu') {
      this.toastContainerEl = document.createElement('div');
      this.toastContainerEl.className = 'toast-container';
      this.root.appendChild(this.toastContainerEl);
      this.renderToasts();
    }

    if (snapshot.phase === 'menu') {
      this.renderMenu(snapshot);
    } else if (snapshot.phase === 'playing' || snapshot.phase === 'hiding' || snapshot.phase === 'dying') {
      this.renderHud(snapshot);
    } else if (snapshot.phase === 'paused') {
      this.renderHud(snapshot);
      this.renderPause();
    } else if (snapshot.phase === 'inventory') {
      this.renderHud(snapshot);
      this.renderInventory(utilityItems, docs);
    } else if (snapshot.phase === 'document') {
      this.renderHud(snapshot);
      this.renderDocumentModal();
    } else if (snapshot.phase === 'keypad') {
      this.renderHud(snapshot);
      this.renderKeypadModal();
    } else if (snapshot.phase === 'gameover') {
      this.renderGameOver();
    } else if (snapshot.phase === 'victory') {
      this.renderVictory(snapshot);
    }

    if (this.showSettingsOverlay) {
      this.renderSettingsModal();
    } else if (this.showCreditsOverlay) {
      this.renderCreditsModal();
    }
  }

  private renderMenu(snapshot: HUDStateSnapshot): void {
    const l = this.locale;
    const screen = document.createElement('div');
    screen.className = 'menu-screen';
    screen.innerHTML = `
      <div class="menu-content">
        <div class="menu-eyebrow">${l.chapter1}</div>
        <h1 class="menu-title">${l.gameTitle}</h1>
        <div class="menu-subtitle">${l.subtitle}</div>
        <p class="menu-tagline">${l.menu.tagline}</p>
        <div class="menu-actions">
          ${snapshot.hasSave ? `<button id="btn-continue" class="menu-btn primary">${l.menu.continueGame}</button>` : ''}
          <button id="btn-new-game" class="menu-btn ${snapshot.hasSave ? '' : 'primary'}">${l.menu.newGame}</button>
          <button id="btn-load-game" class="menu-btn" ${snapshot.hasSave ? '' : 'disabled'}>${l.menu.loadGame}</button>
          <button id="btn-settings" class="menu-btn">${l.menu.settings}</button>
          <button id="btn-credits" class="menu-btn">${l.menu.credits}</button>
        </div>
        <div class="menu-footer">${l.menu.audioHint}</div>
      </div>
    `;
    this.root.appendChild(screen);

    screen.querySelector('#btn-continue')?.addEventListener('click', () => this.cb.onContinue());
    screen.querySelector('#btn-new-game')?.addEventListener('click', () => this.cb.onNewGame());
    screen.querySelector('#btn-load-game')?.addEventListener('click', () => this.cb.onLoadGame());
    screen.querySelector('#btn-settings')?.addEventListener('click', () => {
      this.showSettingsOverlay = true;
      this.lastModalKey = '';
    });
    screen.querySelector('#btn-credits')?.addEventListener('click', () => {
      this.showCreditsOverlay = true;
      this.lastModalKey = '';
    });
  }

  private renderHud(snapshot: HUDStateSnapshot): void {
    const l = this.locale;
    const hud = document.createElement('div');
    hud.className = 'hud-root';

    const showTouch = this.isTouchVisible() && (snapshot.phase === 'playing' || snapshot.phase === 'hiding');

    hud.innerHTML = `
      <div class="hud-top-left">
        <div class="hud-zone">
          <span class="hud-power-dot ${snapshot.powerRestored ? 'on' : ''}" id="hud-power-dot"></span>
          <span id="hud-zone-name">${snapshot.zoneName}</span>
        </div>
        <div class="hud-objective">
          <div class="hud-obj-label">${l.hud.objectiveLabel}</div>
          <div class="hud-obj-title" id="hud-obj-title">${snapshot.missionTitle}</div>
          <div class="hud-obj-desc" id="hud-obj-desc">${snapshot.missionDescription}</div>
        </div>
      </div>

      <div class="hud-top-right">
        <button id="hud-btn-inv" class="hud-icon-btn" title="${l.hud.inventory}">
          🎒 ${snapshot.inventoryCount}/${snapshot.inventoryMax}
        </button>
        <button id="hud-btn-pause" class="hud-icon-btn" title="${l.hud.pause}">
          ❚❚
        </button>
      </div>

      <div class="hud-save-badge ${snapshot.saveIndicator ? 'visible' : ''}" id="hud-save-badge">
        ● ${l.hud.saved}
      </div>

      <div class="hud-reticle" id="hud-reticle"></div>

      <div class="hud-prompt" id="hud-prompt">
        <div class="hud-prompt-row">
          <span class="hud-prompt-key">${l.hud.interactPrefix}</span>
          <span class="hud-prompt-text" id="hud-prompt-text"></span>
        </div>
      </div>

      <div class="hud-bottom-left">
        <div class="hud-meter">
          <div class="hud-meter-label">
            <span>${l.hud.flashlight}</span>
            <span id="hud-batt-val">${Math.round(snapshot.battery)}%</span>
          </div>
          <div class="hud-meter-track">
            <div class="hud-meter-fill" id="hud-batt-fill" style="width:${snapshot.battery}%"></div>
          </div>
        </div>
        <div class="hud-meter">
          <div class="hud-meter-label">
            <span>${l.hud.stamina}</span>
          </div>
          <div class="hud-meter-track">
            <div class="hud-meter-fill stamina" id="hud-stam-fill" style="width:${snapshot.stamina}%"></div>
          </div>
        </div>
      </div>

      <div class="hud-hiding-banner" id="hud-hiding-banner" style="display:${snapshot.hiding ? 'block' : 'none'}">
        ${l.hud.hidingHint}
      </div>

      ${!showTouch ? `<div class="hud-desktop-hint">${l.hud.desktopHint}</div>` : ''}

      <div class="touch-layer ${showTouch ? 'visible' : ''}" id="touch-layer">
        <div class="touch-look-zone" id="touch-look-zone"></div>
        <div class="touch-joystick-base" id="touch-joy-base">
          <div class="touch-joystick-knob" id="touch-joy-knob"></div>
        </div>
        <div class="touch-action-grid">
          <button class="touch-btn" id="tb-light">💡</button>
          <button class="touch-btn interact" id="tb-interact">${l.hud.interactPrefix}</button>
          <button class="touch-btn" id="tb-crouch">${l.hud.crouch}</button>
          <button class="touch-btn" id="tb-run">${l.hud.run}</button>
        </div>
      </div>
    `;

    this.root.appendChild(hud);

    // Cache refs
    this.hudZoneEl = hud.querySelector('#hud-zone-name');
    this.hudPowerDotEl = hud.querySelector('#hud-power-dot');
    this.hudObjTitleEl = hud.querySelector('#hud-obj-title');
    this.hudObjDescEl = hud.querySelector('#hud-obj-desc');
    this.hudReticleEl = hud.querySelector('#hud-reticle');
    this.hudPromptEl = hud.querySelector('#hud-prompt');
    this.hudPromptTextEl = hud.querySelector('#hud-prompt-text');
    this.hudBatteryFillEl = hud.querySelector('#hud-batt-fill');
    this.hudBatteryValEl = hud.querySelector('#hud-batt-val');
    this.hudStaminaFillEl = hud.querySelector('#hud-stam-fill');
    this.hudSaveEl = hud.querySelector('#hud-save-badge');
    this.hudHidingBannerEl = hud.querySelector('#hud-hiding-banner');
    this.touchLayerEl = hud.querySelector('#touch-layer');

    const stopCanvasCapture = (e: Event) => e.stopPropagation();
    const invBtn = hud.querySelector('#hud-btn-inv');
    const pauseBtn = hud.querySelector('#hud-btn-pause');
    invBtn?.addEventListener('mousedown', stopCanvasCapture);
    invBtn?.addEventListener('pointerdown', stopCanvasCapture);
    pauseBtn?.addEventListener('mousedown', stopCanvasCapture);
    pauseBtn?.addEventListener('pointerdown', stopCanvasCapture);
    this.hudPromptEl?.addEventListener('mousedown', stopCanvasCapture);
    this.hudPromptEl?.addEventListener('pointerdown', stopCanvasCapture);

    invBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.cb.onToggleInventory();
    });
    pauseBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.cb.onTogglePause();
    });
    this.hudPromptEl?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.cb.onInteract();
    });

    this.bindTouchControls(hud);
    this.updateHudFast(snapshot);
  }

  private bindTouchControls(hud: HTMLElement): void {
    const joyBase = hud.querySelector<HTMLElement>('#touch-joy-base');
    const joyKnob = hud.querySelector<HTMLElement>('#touch-joy-knob');
    const lookZone = hud.querySelector<HTMLElement>('#touch-look-zone');

    if (joyBase && joyKnob) {
      let joyId: number | null = null;
      let cx = 0;
      let cy = 0;
      const maxR = 42;

      joyBase.addEventListener('touchstart', (e) => {
        e.preventDefault();
        const t = e.changedTouches[0];
        if (!t) return;
        joyId = t.identifier;
        const rect = joyBase.getBoundingClientRect();
        cx = rect.left + rect.width / 2;
        cy = rect.top + rect.height / 2;
      }, { passive: false });

      joyBase.addEventListener('touchmove', (e) => {
        e.preventDefault();
        for (let i = 0; i < e.changedTouches.length; i++) {
          const t = e.changedTouches[i];
          if (t.identifier !== joyId) continue;
          const dx = t.clientX - cx;
          const dy = t.clientY - cy;
          const dist = Math.hypot(dx, dy);
          const clamped = Math.min(dist, maxR);
          const angle = Math.atan2(dy, dx);
          const kx = Math.cos(angle) * clamped;
          const ky = Math.sin(angle) * clamped;
          joyKnob.style.transform = `translate(${kx}px, ${ky}px)`;
          this.cb.onTouchMove(kx / maxR, ky / maxR);
        }
      }, { passive: false });

      const endJoy = () => {
        joyId = null;
        joyKnob.style.transform = 'translate(0px, 0px)';
        this.cb.onTouchMove(0, 0);
      };
      joyBase.addEventListener('touchend', endJoy);
      joyBase.addEventListener('touchcancel', endJoy);
    }

    if (lookZone) {
      let lookId: number | null = null;
      let lx = 0;
      let ly = 0;
      lookZone.addEventListener('touchstart', (e) => {
        const t = e.changedTouches[0];
        if (!t) return;
        lookId = t.identifier;
        lx = t.clientX;
        ly = t.clientY;
      }, { passive: true });
      lookZone.addEventListener('touchmove', (e) => {
        e.preventDefault();
        for (let i = 0; i < e.changedTouches.length; i++) {
          const t = e.changedTouches[i];
          if (t.identifier !== lookId) continue;
          this.cb.onTouchLook((t.clientX - lx) * 1.45, (t.clientY - ly) * 1.45);
          lx = t.clientX;
          ly = t.clientY;
        }
      }, { passive: false });
      const endLook = () => {
        lookId = null;
      };
      lookZone.addEventListener('touchend', endLook);
      lookZone.addEventListener('touchcancel', endLook);
    }

    hud.querySelector('#tb-light')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.cb.onToggleFlashlight();
    });
    hud.querySelector('#tb-interact')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.cb.onInteract();
    });
    const crouchBtn = hud.querySelector('#tb-crouch');
    crouchBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.cb.onToggleCrouch();
      crouchBtn.classList.toggle('active');
    });
    const runBtn = hud.querySelector('#tb-run');
    if (runBtn) {
      runBtn.addEventListener('touchstart', (e) => {
        e.preventDefault();
        runBtn.classList.add('active');
        this.cb.onTouchRun(true);
      }, { passive: false });
      runBtn.addEventListener('touchend', () => {
        runBtn.classList.remove('active');
        this.cb.onTouchRun(false);
      });
      runBtn.addEventListener('mousedown', () => this.cb.onTouchRun(true));
      runBtn.addEventListener('mouseup', () => this.cb.onTouchRun(false));
    }
  }

  private updateHudFast(snapshot: HUDStateSnapshot): void {
    if (this.hudZoneEl) this.hudZoneEl.textContent = snapshot.zoneName;
    if (this.hudPowerDotEl) this.hudPowerDotEl.classList.toggle('on', snapshot.powerRestored);
    if (this.hudObjTitleEl) this.hudObjTitleEl.textContent = snapshot.missionTitle;
    if (this.hudObjDescEl) this.hudObjDescEl.textContent = snapshot.missionDescription;
    if (this.hudSaveEl) this.hudSaveEl.classList.toggle('visible', snapshot.saveIndicator);
    if (this.hudHidingBannerEl) {
      this.hudHidingBannerEl.style.display = snapshot.hiding ? 'block' : 'none';
    }

    if (this.hudBatteryFillEl && this.hudBatteryValEl) {
      const pct = Math.max(0, Math.min(100, snapshot.battery));
      this.hudBatteryFillEl.style.width = `${pct}%`;
      this.hudBatteryFillEl.classList.toggle('low', pct < 22);
      this.hudBatteryFillEl.classList.toggle('off', !snapshot.flashlightOn);
      this.hudBatteryValEl.textContent = `${Math.round(pct)}%`;
    }
    if (this.hudStaminaFillEl) {
      this.hudStaminaFillEl.style.width = `${Math.max(0, Math.min(100, snapshot.stamina))}%`;
    }

    const hasTarget = snapshot.interactTarget !== null && !snapshot.hiding;
    if (this.hudReticleEl) {
      this.hudReticleEl.classList.toggle('active', hasTarget);
    }
    if (this.hudPromptEl && this.hudPromptTextEl) {
      this.hudPromptEl.classList.toggle('visible', hasTarget);
      if (snapshot.interactTarget) {
        this.hudPromptTextEl.textContent = snapshot.interactTarget.label;
      }
    }
    if (this.touchLayerEl) {
      this.touchLayerEl.classList.toggle(
        'visible',
        this.isTouchVisible() && (snapshot.phase === 'playing' || snapshot.phase === 'hiding')
      );
    }
  }

  private renderPause(): void {
    const l = this.locale;
    const back = document.createElement('div');
    back.className = 'modal-backdrop';
    back.innerHTML = `
      <div class="modal-card">
        <div class="modal-header">
          <div class="modal-title">${l.pause.title}</div>
        </div>
        <div class="menu-actions">
          <button id="p-resume" class="menu-btn primary">${l.pause.resume}</button>
          <button id="p-reload" class="menu-btn">${l.pause.reloadCheckpoint}</button>
          <button id="p-settings" class="menu-btn">${l.pause.settings}</button>
          <button id="p-menu" class="menu-btn">${l.pause.mainMenu}</button>
        </div>
      </div>
    `;
    this.root.appendChild(back);

    back.querySelector('#p-resume')?.addEventListener('click', () => this.cb.onResume());
    back.querySelector('#p-reload')?.addEventListener('click', () => this.cb.onReloadCheckpoint());
    back.querySelector('#p-settings')?.addEventListener('click', () => {
      this.showSettingsOverlay = true;
      this.lastModalKey = '';
    });
    back.querySelector('#p-menu')?.addEventListener('click', () => this.cb.onMainMenu());
  }

  private renderInventory(utilityItems: InventoryItem[], docs: InventoryItem[]): void {
    const l = this.locale;
    const back = document.createElement('div');
    back.className = 'modal-backdrop';

    const itemsHtml =
      utilityItems.length === 0
        ? `<div class="inv-item-desc">${l.inventory.emptyItems}</div>`
        : utilityItems
            .map(
              (item) => `
          <div class="inv-item">
            <div class="inv-item-info">
              <div class="inv-item-name">${item.icon} ${item.name} ${item.quantity > 1 ? `×${item.quantity}` : ''}</div>
              <div class="inv-item-desc">${item.description}</div>
            </div>
            ${
              item.consumable
                ? `<button class="btn primary" data-use="${item.id}">${l.inventory.useItem}</button>`
                : ''
            }
          </div>`
            )
            .join('');

    const docsHtml =
      docs.length === 0
        ? `<div class="inv-item-desc">${l.inventory.emptyDocs}</div>`
        : docs
            .map(
              (doc) => `
          <div class="inv-item">
            <div class="inv-item-info">
              <div class="inv-item-name">${doc.icon} ${doc.name}</div>
              <div class="inv-item-desc">${doc.documentDate ?? ''}</div>
            </div>
            <button class="btn" data-doc="${doc.id}">${l.inventory.inspect}</button>
          </div>`
            )
            .join('');

    back.innerHTML = `
      <div class="modal-card wide">
        <div class="modal-header">
          <div class="modal-title">${l.inventory.title} (${utilityItems.length}/8)</div>
          <button id="inv-close" class="btn">${l.inventory.close}</button>
        </div>
        <div class="inv-grid">
          <div>
            <div class="inv-section-title">${l.inventory.slots}</div>
            <div class="inv-list">${itemsHtml}</div>
          </div>
          <div>
            <div class="inv-section-title">${l.inventory.documents}</div>
            <div class="inv-list">${docsHtml}</div>
          </div>
        </div>
      </div>
    `;
    this.root.appendChild(back);

    back.querySelector('#inv-close')?.addEventListener('click', () => this.cb.onCloseModal());
    back.querySelectorAll<HTMLButtonElement>('[data-use]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.use;
        if (id) this.cb.onUseItem(id);
      });
    });
    back.querySelectorAll<HTMLButtonElement>('[data-doc]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.doc;
        const found = docs.find((d) => d.id === id);
        if (found) this.cb.onInspectDoc(found);
      });
    });
  }

  private renderDocumentModal(): void {
    const doc = this.activeDoc;
    const back = document.createElement('div');
    back.className = 'modal-backdrop';
    back.innerHTML = `
      <div class="doc-paper">
        <div class="doc-title">${doc?.name ?? ''}</div>
        <div class="doc-meta">
          <span>${doc?.documentAuthor ?? ''}</span>
          <span>${doc?.documentDate ?? ''}</span>
        </div>
        <div class="doc-body">${doc?.documentText ?? ''}</div>
        <div class="btn-row">
          <button id="doc-close" class="btn primary">${this.locale.inventory.close}</button>
        </div>
      </div>
    `;
    this.root.appendChild(back);
    back.querySelector('#doc-close')?.addEventListener('click', () => {
      this.activeDoc = null;
      this.cb.onCloseModal();
    });
  }

  private renderKeypadModal(): void {
    const l = this.locale;
    const padded = this.keypadBuffer.padEnd(4, '•');
    const back = document.createElement('div');
    back.className = 'modal-backdrop';
    back.innerHTML = `
      <div class="modal-card" style="max-width:340px">
        <div class="modal-header">
          <div class="modal-title" style="font-size:15px">${l.keypad.title}</div>
        </div>
        <div class="inv-item-desc">${l.keypad.hint}</div>
        <div class="keypad-display ${this.keypadError ? 'error' : ''}">${padded}</div>
        <div class="keypad-grid">
          ${['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => `<button class="keypad-btn" data-k="${d}">${d}</button>`).join('')}
          <button class="keypad-btn clear" data-k="C">${l.keypad.clear}</button>
          <button class="keypad-btn" data-k="0">0</button>
          <button class="keypad-btn ok" data-k="OK">${l.keypad.enter}</button>
        </div>
        <div class="btn-row">
          <button id="kp-cancel" class="btn">${l.keypad.cancel}</button>
        </div>
      </div>
    `;
    this.root.appendChild(back);

    back.querySelector('#kp-cancel')?.addEventListener('click', () => {
      this.keypadBuffer = '';
      this.keypadError = false;
      this.cb.onCloseModal();
    });

    back.querySelectorAll<HTMLButtonElement>('[data-k]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.k!;
        this.keypadError = false;
        if (key === 'C') {
          this.keypadBuffer = '';
        } else if (key === 'OK') {
          const ok = this.cb.onSubmitKeypad(this.keypadBuffer);
          if (ok) {
            this.keypadBuffer = '';
          } else {
            this.keypadError = true;
            setTimeout(() => {
              this.keypadBuffer = '';
              this.keypadError = false;
              this.lastModalKey = '';
            }, 650);
          }
        } else if (this.keypadBuffer.length < 4) {
          this.keypadBuffer += key;
        }
        this.lastModalKey = '';
      });
    });
  }

  private renderSettingsModal(): void {
    const l = this.locale.settings;
    const s = this.settings;
    const back = document.createElement('div');
    back.className = 'modal-backdrop';
    back.style.zIndex = '50';

    const seg = (attr: string, items: Array<[string, string]>, current: string) =>
      `<div class="segmented">${items
        .map(
          ([val, label]) =>
            `<button data-${attr}="${val}" class="${current === val ? 'active' : ''}">${label}</button>`
        )
        .join('')}</div>`;

    back.innerHTML = `
      <div class="modal-card">
        <div class="modal-header">
          <div class="modal-title">${l.title}</div>
          <button id="set-close" class="btn">${l.back}</button>
        </div>
        <div class="setting-row">
          <span class="setting-label">${l.quality}</span>
          ${seg('q', [['low', l.qualityLow], ['medium', l.qualityMedium], ['high', l.qualityHigh]], s.quality)}
        </div>
        <div class="setting-row">
          <span class="setting-label">${l.sensitivity} (${s.sensitivity.toFixed(1)})</span>
          <div class="setting-control"><input id="set-sens" type="range" min="0.4" max="2.0" step="0.1" value="${s.sensitivity}" /></div>
        </div>
        <div class="setting-row">
          <span class="setting-label">${l.masterVolume} (${Math.round(s.masterVolume * 100)}%)</span>
          <div class="setting-control"><input id="set-master" type="range" min="0" max="1" step="0.05" value="${s.masterVolume}" /></div>
        </div>
        <div class="setting-row">
          <span class="setting-label">${l.sfxVolume} (${Math.round(s.sfxVolume * 100)}%)</span>
          <div class="setting-control"><input id="set-sfx" type="range" min="0" max="1" step="0.05" value="${s.sfxVolume}" /></div>
        </div>
        <div class="setting-row">
          <span class="setting-label">${l.musicVolume} (${Math.round(s.musicVolume * 100)}%)</span>
          <div class="setting-control"><input id="set-music" type="range" min="0" max="1" step="0.05" value="${s.musicVolume}" /></div>
        </div>
        <div class="setting-row">
          <span class="setting-label">${l.touchControls}</span>
          ${seg('tc', [['auto', l.touchAuto], ['always', l.touchAlways], ['never', l.touchNever]], s.showTouchControls)}
        </div>
        <div class="setting-row">
          <span class="setting-label">${l.touchScale} (${Math.round(s.touchScale * 100)}%)</span>
          <div class="setting-control"><input id="set-tscale" type="range" min="0.8" max="1.3" step="0.05" value="${s.touchScale}" /></div>
        </div>
        <div class="setting-row">
          <span class="setting-label">${l.vibration}</span>
          <button id="set-vib" class="btn ${s.vibration ? 'primary' : ''}">${s.vibration ? l.on : l.off}</button>
        </div>
        <div class="setting-row">
          <span class="setting-label">${l.language}</span>
          ${seg('lang', [['pt-BR', 'PT-BR'], ['en', 'EN']], s.language)}
        </div>
        <div class="btn-row">
          <button id="set-reset" class="btn">${l.resetControls}</button>
        </div>
      </div>
    `;
    this.root.appendChild(back);

    back.querySelector('#set-close')?.addEventListener('click', () => {
      this.showSettingsOverlay = false;
      this.lastModalKey = '';
    });
    back.querySelector('#set-reset')?.addEventListener('click', () => {
      this.cb.onResetSettings();
      this.lastModalKey = '';
    });
    back.querySelectorAll<HTMLButtonElement>('[data-q]').forEach((b) =>
      b.addEventListener('click', () => this.cb.onUpdateSettings({ quality: b.dataset.q as QualityPreset }))
    );
    back.querySelectorAll<HTMLButtonElement>('[data-tc]').forEach((b) =>
      b.addEventListener('click', () => this.cb.onUpdateSettings({ showTouchControls: b.dataset.tc as GameSettings['showTouchControls'] }))
    );
    back.querySelectorAll<HTMLButtonElement>('[data-lang]').forEach((b) =>
      b.addEventListener('click', () => this.cb.onUpdateSettings({ language: b.dataset.lang as GameSettings['language'] }))
    );
    back.querySelector('#set-vib')?.addEventListener('click', () =>
      this.cb.onUpdateSettings({ vibration: !s.vibration })
    );
    back.querySelector<HTMLInputElement>('#set-sens')?.addEventListener('input', (e) =>
      this.cb.onUpdateSettings({ sensitivity: Number((e.target as HTMLInputElement).value) })
    );
    back.querySelector<HTMLInputElement>('#set-master')?.addEventListener('input', (e) =>
      this.cb.onUpdateSettings({ masterVolume: Number((e.target as HTMLInputElement).value) })
    );
    back.querySelector<HTMLInputElement>('#set-sfx')?.addEventListener('input', (e) =>
      this.cb.onUpdateSettings({ sfxVolume: Number((e.target as HTMLInputElement).value) })
    );
    back.querySelector<HTMLInputElement>('#set-music')?.addEventListener('input', (e) =>
      this.cb.onUpdateSettings({ musicVolume: Number((e.target as HTMLInputElement).value) })
    );
    back.querySelector<HTMLInputElement>('#set-tscale')?.addEventListener('input', (e) =>
      this.cb.onUpdateSettings({ touchScale: Number((e.target as HTMLInputElement).value) })
    );
  }

  private renderCreditsModal(): void {
    const l = this.locale.credits;
    const back = document.createElement('div');
    back.className = 'modal-backdrop';
    back.style.zIndex = '50';
    back.innerHTML = `
      <div class="modal-card">
        <div class="modal-header">
          <div class="modal-title">${l.title}</div>
          <button id="cred-close" class="btn">${l.close}</button>
        </div>
        <div class="setting-row"><span class="setting-label">${l.role1}</span><span>${l.val1}</span></div>
        <div class="setting-row"><span class="setting-label">${l.role2}</span><span>${l.val2}</span></div>
        <div class="setting-row"><span class="setting-label">${l.role3}</span><span>${l.val3}</span></div>
        <div class="setting-row"><span class="setting-label">${l.role4}</span><span>${l.val4}</span></div>
      </div>
    `;
    this.root.appendChild(back);
    back.querySelector('#cred-close')?.addEventListener('click', () => {
      this.showCreditsOverlay = false;
      this.lastModalKey = '';
    });
  }

  private renderGameOver(): void {
    const l = this.locale.gameover;
    const el = document.createElement('div');
    el.className = 'end-screen gameover';
    el.innerHTML = `
      <div class="end-title">${l.title}</div>
      <p class="end-subtitle">${l.subtitle}</p>
      <div class="btn-row">
        <button id="go-retry" class="btn primary">${l.retry}</button>
        <button id="go-menu" class="btn">${l.menu}</button>
      </div>
    `;
    this.root.appendChild(el);
    el.querySelector('#go-retry')?.addEventListener('click', () => this.cb.onReloadCheckpoint());
    el.querySelector('#go-menu')?.addEventListener('click', () => this.cb.onMainMenu());
  }

  private renderVictory(snapshot: HUDStateSnapshot): void {
    const l = this.locale.victory;
    const mins = Math.floor(snapshot.playTimeSeconds / 60);
    const secs = Math.floor(snapshot.playTimeSeconds % 60);
    const timeStr = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

    const el = document.createElement('div');
    el.className = 'end-screen victory';
    el.innerHTML = `
      <div class="menu-eyebrow">${this.locale.subtitle}</div>
      <div class="end-title">${l.title}</div>
      <p class="end-subtitle">${l.subtitle}</p>
      <div class="end-stats">
        <div class="end-stat"><strong>${timeStr}</strong>${l.timeLabel}</div>
        <div class="end-stat"><strong>${snapshot.documentsRead}/${snapshot.totalDocuments}</strong>${l.docsLabel}</div>
        <div class="end-stat"><strong>${snapshot.encounters}</strong>${l.encountersLabel}</div>
      </div>
      <div class="btn-row">
        <button id="vic-again" class="btn primary">${l.playAgain}</button>
        <button id="vic-menu" class="btn">${l.menu}</button>
      </div>
    `;
    this.root.appendChild(el);
    el.querySelector('#vic-again')?.addEventListener('click', () => this.cb.onNewGame());
    el.querySelector('#vic-menu')?.addEventListener('click', () => this.cb.onMainMenu());
  }
}
