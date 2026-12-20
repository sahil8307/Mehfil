/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        obsidian: '#0D1015',
        panel: '#13171F',
        elevated: '#1A202B',
        panelHover: '#232B38',
        line: '#252C38',
        warmGold: '#E5A93C',
        draftBlue: '#4BA3E3',
        djPurple: '#9D6CE8',
        safeGreen: '#34C78D',
        conflictRed: '#F05252',
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'],
      },
      keyframes: {
        radarPulse: {
          '0%, 100%': { opacity: '1' },
          '50%': { opacity: '0.32' },
        },
      },
      animation: {
        radarPulse: 'radarPulse 1.15s ease-in-out infinite',
      },
    },
  },
  plugins: [],
};
