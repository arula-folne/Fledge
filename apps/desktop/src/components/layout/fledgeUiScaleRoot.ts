/** タイトルバー以外の UI を乗せるルート（CSS zoom 対象）。ポータル先にも使う。 */
export const FLEDGE_UI_SCALE_ROOT_ID = 'fledge-ui-scale-root'

export function getFledgeUiScaleRoot(): HTMLElement {
  if (typeof document === 'undefined') {
    throw new Error('getFledgeUiScaleRoot requires document')
  }
  return document.getElementById(FLEDGE_UI_SCALE_ROOT_ID) ?? document.body
}

let currentUiZoom = 1

/** WindowChrome が毎レンダーで反映する（子の測定より先に値を揃えるため） */
export function setFledgeUiZoom(zoom: number): void {
  currentUiZoom = Number.isFinite(zoom) && zoom > 0 ? zoom : 1
}

/** タイトルバー以外に掛かっている CSS zoom 倍率（ノーマル＝1） */
export function getFledgeUiZoom(): number {
  return currentUiZoom
}

/**
 * 画面（viewport）上の px を、zoom 配下の CSS px に直す。
 * `getBoundingClientRect` / `clientX` / `innerWidth` などは見た目の px で返る一方、
 * `left` / `top` / `width` / `transform` は zoom 倍されるため、位置合わせ時に必ず通す。
 */
export function viewportToLocalPx(px: number): number {
  return px / currentUiZoom
}

export type LocalRect = {
  top: number
  left: number
  right: number
  bottom: number
  width: number
  height: number
}

/** `getBoundingClientRect` を zoom 配下のローカル px に直したもの（`position: fixed` の座標用） */
export function getLocalRect(el: Element): LocalRect {
  const r = el.getBoundingClientRect()
  const z = currentUiZoom
  return {
    top: r.top / z,
    left: r.left / z,
    right: r.right / z,
    bottom: r.bottom / z,
    width: r.width / z,
    height: r.height / z,
  }
}

/** ビューポート全体のサイズ（zoom 配下のローカル px） */
export function getLocalViewport(): { width: number; height: number } {
  return { width: window.innerWidth / currentUiZoom, height: window.innerHeight / currentUiZoom }
}
