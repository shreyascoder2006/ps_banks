export const chartColors = {
  accent: '#8ed8ff',
  accentLight: '#c5ecff',
  blue: '#78a8f4',
  green: '#6bdbad',
  red: '#ff8b9b',
  amber: '#f6c578',
  grid: 'rgba(255,255,255,0.1)',
  surface: '#181a1e',
  text: '#c3c9d1',
};

export function baseGridOptions(overrides = {}) {
  const axis = {
    grid: { color: chartColors.grid, drawTicks: false },
    border: { display: false },
    ticks: { color: chartColors.text, font: { family: 'Rethink Sans Variable', size: 12 } },
  };

  return {
    maintainAspectRatio: false,
    interaction: { mode: 'index', intersect: false },
    plugins: {
      legend: { labels: { color: chartColors.text, font: { family: 'Rethink Sans Variable', size: 12 }, usePointStyle: true, boxWidth: 7 } },
      tooltip: {
        backgroundColor: chartColors.surface,
        borderColor: '#48515a',
        borderWidth: 1,
        titleColor: '#fff',
        bodyColor: '#e0e5eb',
        padding: 10,
        cornerRadius: 5,
        titleFont: { family: 'Rethink Sans Variable', weight: '600' },
        bodyFont: { family: 'Rethink Sans Variable' },
      },
    },
    scales: { x: axis, y: axis },
    ...overrides,
  };
}
