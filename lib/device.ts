export type Device = { os: 'iOS' | 'Android' | 'Desktop' | 'Outro'; browser: 'WebView Instagram' | 'WebView Facebook' | 'Chrome' | 'Safari' | 'Outro' }

/** Parser leve de user agent: so o que importa pra saber onde o trafego de anuncio abre. */
export function parseUserAgent(ua?: string | null): Device {
  const s = String(ua || '')
  const os = /iPhone|iPad|iPod/i.test(s) ? 'iOS' : /Android/i.test(s) ? 'Android' : /Windows NT|Macintosh|X11|CrOS|Linux/i.test(s) ? 'Desktop' : 'Outro'
  const browser = /Instagram/i.test(s) ? 'WebView Instagram'
    : /FBAN|FBAV|FB_IAB|FBIOS/i.test(s) ? 'WebView Facebook'
    : /CriOS|Chrome\//i.test(s) && !/Edg|OPR\/|SamsungBrowser/i.test(s) ? 'Chrome'
    : /Safari\//i.test(s) && !/Chrome|CriOS|Android/i.test(s) ? 'Safari'
    : 'Outro'
  return { os, browser }
}
