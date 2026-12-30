import './index.css';
import { GameManager } from './game/core/GameManager.ts';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
const uiRoot = document.getElementById('ui-layer') as HTMLElement | null;

if (canvas && uiRoot) {
  try {
    const game = new GameManager(canvas, uiRoot);
    window.addEventListener('beforeunload', () => game.dispose());
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    uiRoot.innerHTML = `
      <div class="end-screen gameover" style="pointer-events:auto;">
        <div class="end-title" style="font-size:24px;">WEBGL INDISPONÍVEL</div>
        <p class="end-subtitle">Não foi possível iniciar o motor 3D neste visualizador (${message}). Abra o arquivo em um navegador como Chrome ou Safari.</p>
      </div>
    `;
  }
}
