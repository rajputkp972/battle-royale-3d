import './style.css'
import GameConfig from './core/GameConfig'
import { Game } from './core/Game'

function getCanvas(): HTMLCanvasElement {
  const canvas = document.querySelector<HTMLCanvasElement>(`#${GameConfig.canvasId}`)
  if (!canvas) {
    throw new Error(
      `Render canvas (#${GameConfig.canvasId}) not found in the document.`,
    )
  }
  return canvas
}

new Game(getCanvas())
