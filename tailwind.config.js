/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        serif: ['"Cinzel"', '"EB Garamond"', 'Georgia', 'serif'],
        body: ['"Crimson Pro"', 'Georgia', 'serif'],
        sans: ['"Inter"', 'system-ui', 'sans-serif'],
      },
      colors: {
        granite: {
          950: '#101417',
          900: '#182025',
          800: '#253037',
          700: '#39474f',
          400: '#88989f',
        },
        amberLantern: '#f2a93b',
        annwnCyan: '#4cf2df',
        heather: '#94628d',
        gorse: '#cfa034',
        parchment: '#e7dcc8',
      },
    },
  },
  plugins: [],
};
