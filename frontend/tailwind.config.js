/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        bg: {
          primary: '#070d1a',
          secondary: '#0d1526',
          card: '#111c30',
          elevated: '#162035',
          border: '#1e2d45',
        },
        accent: {
          blue: '#2563eb',
          'blue-light': '#3b82f6',
          'blue-dim': '#1d4ed8',
          green: '#10b981',
          'green-dim': '#059669',
          amber: '#f59e0b',
          red: '#ef4444',
          purple: '#8b5cf6',
          cyan: '#06b6d4',
        },
        text: {
          primary: '#f1f5f9',
          secondary: '#b0bfd0',
          muted: '#94a3b8',
          disabled: '#64748b',
        },
      },
      fontFamily: {
        sans: ['"Inter"', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'Menlo', 'monospace'],
      },
      animation: {
        'pulse-slow': 'pulse 3s cubic-bezier(0.4, 0, 0.6, 1) infinite',
        'spin-slow': 'spin 2s linear infinite',
        'fade-in': 'fadeIn 0.3s ease-out',
        'slide-up': 'slideUp 0.3s ease-out',
      },
      keyframes: {
        fadeIn: { from: { opacity: '0' }, to: { opacity: '1' } },
        slideUp: { from: { transform: 'translateY(12px)', opacity: '0' }, to: { transform: 'translateY(0)', opacity: '1' } },
      },
      boxShadow: {
        card: '0 1px 3px rgba(0,0,0,0.5), 0 0 0 1px rgba(30,45,69,0.8)',
        glow: '0 0 20px rgba(37,99,235,0.3)',
        'glow-green': '0 0 20px rgba(16,185,129,0.3)',
        modal: '0 25px 60px rgba(0,0,0,0.8)',
      },
    },
  },
  plugins: [],
}
