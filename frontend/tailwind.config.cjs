/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      screens: { xs: '400px' },
      fontFamily: {
        sans: ['"Rethink Sans Variable"', 'Inter', 'system-ui', 'sans-serif'],
        serif: ['"STIX Two Text Variable"', 'Georgia', 'serif'],
        mono: ['ui-monospace', 'Consolas', 'monospace'],
        display: ['"Space Grotesk"', 'Inter', 'system-ui', 'sans-serif'],
        signature: ['Caveat', 'cursive'],
      },
      // The landing page uses Tailwind 4-style integer opacity modifiers (e.g. border-white/8, bg-volt/12).
      opacity: Object.fromEntries(Array.from({ length: 101 }, (_, i) => [i, String(i / 100)])),
      colors: {
        canvas: '#080809',
        surface: { DEFAULT: '#121315', raised: '#1a1d21', edge: '#34383e' },
        accent: { DEFAULT: '#8ed8ff', light: '#c5ecff' },
        gray: { 300: '#e1e5ea', 400: '#c1c8d0', 500: '#aab3bf', 600: '#8d97a5' },
        risk: { critical: '#ff8b9b', high: '#f6c578', medium: '#9fc4fa', low: '#6bdbad' },
        volt: { DEFAULT: '#b8f14d', soft: '#d7ff8a', deep: '#7fb32a' },
        flame: { DEFAULT: '#f97316', soft: '#ffa14d', deep: '#c2410c' },
        ink: '#16181d',
        coal: '#060607',
      },
    },
  },
  plugins: [],
};
