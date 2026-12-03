/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      screens: { xs: '400px' },
      fontFamily: {
        sans: ['"Rethink Sans Variable"', 'system-ui', 'sans-serif'],
        serif: ['"STIX Two Text Variable"', 'Georgia', 'serif'],
        mono: ['ui-monospace', 'Consolas', 'monospace'],
      },
      colors: {
        canvas: '#080809',
        surface: { DEFAULT: '#121315', raised: '#1a1d21', edge: '#34383e' },
        accent: { DEFAULT: '#8ed8ff', light: '#c5ecff' },
        gray: { 300: '#e1e5ea', 400: '#c1c8d0', 500: '#aab3bf', 600: '#8d97a5' },
        risk: { critical: '#ff8b9b', high: '#f6c578', medium: '#9fc4fa', low: '#6bdbad' },
      },
    },
  },
  plugins: [],
};
