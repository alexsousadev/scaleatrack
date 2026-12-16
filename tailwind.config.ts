import type { Config } from 'tailwindcss'

/* As cores vivem em app/globals.css (:root). Aqui so damos nome a elas. */
export default {
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: 'color-mix(in srgb, var(--ink) calc(<alpha-value> * 100%), transparent)',
        panel: 'color-mix(in srgb, var(--panel) calc(<alpha-value> * 100%), transparent)',
        'panel-2': 'color-mix(in srgb, var(--panel-2) calc(<alpha-value> * 100%), transparent)',
        fg: 'color-mix(in srgb, var(--text) calc(<alpha-value> * 100%), transparent)',
        accent: 'color-mix(in srgb, var(--accent) calc(<alpha-value> * 100%), transparent)',
        line: 'color-mix(in srgb, var(--line) calc(<alpha-value> * 100%), transparent)',
        muted: 'color-mix(in srgb, var(--muted) calc(<alpha-value> * 100%), transparent)',
        brand: 'color-mix(in srgb, var(--brand) calc(<alpha-value> * 100%), transparent)',
        sky: 'color-mix(in srgb, var(--sky) calc(<alpha-value> * 100%), transparent)',
        good: 'color-mix(in srgb, var(--good) calc(<alpha-value> * 100%), transparent)',
        bad: 'color-mix(in srgb, var(--bad) calc(<alpha-value> * 100%), transparent)',
        warn: 'color-mix(in srgb, var(--warn) calc(<alpha-value> * 100%), transparent)',
      },
    },
  },
  plugins: [],
} satisfies Config
