import type { MetadataRoute } from 'next'

/** Instalar como app e obrigatorio para receber push no iPhone. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'ScaleTrack', short_name: 'ScaleTrack', start_url: '/dashboard', display: 'standalone',
    background_color: '#0a111d', theme_color: '#0a111d',
    icons: [
      { src: '/icon-192-v2.png', sizes: '192x192', type: 'image/png' },
      { src: '/icon-512-v2.png', sizes: '512x512', type: 'image/png' },
    ],
  }
}
