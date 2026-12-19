import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  // O painel nao abre dentro de outro site (clique falso em publicar/excluir).
  headers: async () => [{
    source: '/:path*',
    headers: [
      { key: 'X-Frame-Options', value: 'DENY' },
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
      // So HTTPS no navegador (ignorado em http://localhost).
      ...(process.env.NODE_ENV === 'production' ? [{ key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' }] : []),
    ],
  }],
  typescript: { ignoreBuildErrors: false },
  // O projeto pode viver fora de um repo git; sem isso o Next sobe procurando
  // lockfile na home e avisa no console.
  outputFileTracingRoot: __dirname,
}

export default nextConfig
