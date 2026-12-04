/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      screens: { xs: '400px' },
      fontFamily: {
        // One family, as on the landing page: Inter 800-900 for headings and figures, 400-600 for UI.
        sans: ['Inter', 'system-ui', '-apple-system', '"Segoe UI"', 'sans-serif'],
        serif: ['"STIX Two Text Variable"', 'Georgia', 'serif'],
        mono: ['ui-monospace', 'Consolas', 'monospace'],
        display: ['"Space Grotesk"', 'Inter', 'system-ui', 'sans-serif'],
        signature: ['Caveat', 'cursive'],
      },
      // The landing page uses Tailwind 4-style integer opacity modifiers (e.g. border-white/8, bg-volt/12).
      opacity: Object.fromEntries(Array.from({ length: 101 }, (_, i) => [i, String(i / 100)])),
      colors: {
        // The landing page's night: coal ground, graphite panels, volt for action and the live signal.
        canvas: '#060607',
        surface: { DEFAULT: '#0e0f11', raised: '#16181c', edge: '#24272c' },
        accent: { DEFAULT: '#b8f14d', light: '#d7ff8a', ink: '#101502' },
        gray: { 300: '#e4e4e7', 400: '#c4c4cb', 500: '#a1a1aa', 600: '#8b8b94' },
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
