export const chartColors = {
  accent: '#b8f14d',
  accentLight: '#d7ff8a',
  blue: '#78a8f4',
  green: '#6bdbad',
  red: '#ff8b9b',
  amber: '#f6c578',
  grid: 'rgba(255,255,255,0.07)',
  surface: '#16181c',
  text: '#a1a1aa',
};

export function baseGridOptions(overrides = {}) {
  const axis = {
    grid: { color: chartColors.grid, drawTicks: false },
    border: { display: false },
    ticks: { color: chartColors.text, font: { family: 'Inter', size: 12 } },
  };

  return {
    maintainAspectRatio: false,
    interaction: { mode: 'index', intersect: false },
    plugins: {
      legend: { labels: { color: chartColors.text, font: { family: 'Inter', size: 12 }, usePointStyle: true, boxWidth: 7 } },
      tooltip: {
        backgroundColor: chartColors.surface,
        borderColor: 'rgba(255,255,255,0.12)',
        borderWidth: 1,
        titleColor: '#fff',
        bodyColor: '#e0e5eb',
        padding: 10,
        cornerRadius: 10,
        titleFont: { family: 'Inter', weight: '600' },
        bodyFont: { family: 'Inter' },
      },
    },
    scales: { x: axis, y: axis },
    ...overrides,
  };
}
