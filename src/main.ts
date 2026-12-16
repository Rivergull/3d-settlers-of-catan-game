import './ui/style.css';
import { Controller } from './controller';
import { BoardScene } from './scene/BoardScene';

const app = document.getElementById('app')!;
const popups = document.getElementById('popups')!;
const hud = document.getElementById('hud')!;

function fatal(msg: string) {
  document.body.innerHTML = `<div style="color:#f6ecd9;font:16px Georgia,serif;padding:40px;max-width:600px">
    <h2>Hexhaven could not start</h2><p>${msg}</p><p>A WebGL-capable browser is required.</p></div>`;
}

try {
  const scene = new BoardScene(app, popups);
  const controller = new Controller(scene, hud);
  // A saved match in progress resumes with its own rules; otherwise a board is visible behind the start screen.
  if (!controller.resume()) {
    controller.newGame(Math.floor(Math.random() * 1e6));
    controller.showStart();
  }
  (window as unknown as Record<string, unknown>).__hexhaven = controller.debug();
} catch (e) {
  console.error(e);
  fatal(String(e));
}
