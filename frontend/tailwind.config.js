/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,jsx}"],
  theme: {
    extend: {
      colors: {
        navy: {
          50: "#f2f6fc",
          100: "#e2eaf7",
          200: "#c3d4ee",
          300: "#94b3e0",
          400: "#5d8ccd",
          500: "#3a6cb8",
          600: "#2a549b",
          700: "#23447e",
          800: "#1c3563",
          900: "#122640",
          950: "#0a182c",
        },
        brand: {
          50: "#eef5ff",
          100: "#d9e8ff",
          200: "#bcd7ff",
          300: "#8ebbff",
          400: "#5993fd",
          500: "#346ef7",
          600: "#1f4fec",
          700: "#1a3cd9",
          800: "#1b33b0",
          900: "#1c308b",
        },
        cyanbrand: {
          300: "#67e8f9",
          400: "#22d3ee",
          500: "#06b6d4",
        },
        mint: {
          400: "#34d399",
          500: "#10b981",
          600: "#059669",
        },
      },
      fontFamily: {
        sans: ["Inter", "ui-sans-serif", "system-ui", "-apple-system", "Segoe UI", "sans-serif"],
        display: ["Sora", "Inter", "ui-sans-serif", "system-ui", "sans-serif"],
      },
      boxShadow: {
        soft: "0 1px 2px rgba(10,24,44,0.04), 0 8px 24px -12px rgba(10,24,44,0.18)",
        lift: "0 2px 4px rgba(10,24,44,0.04), 0 18px 40px -18px rgba(10,24,44,0.28)",
        ring: "0 0 0 1px rgba(18,38,64,0.06)",
      },
      borderRadius: { xl2: "1.125rem" },
      keyframes: {
        "fade-up": { "0%": { opacity: 0, transform: "translateY(8px)" }, "100%": { opacity: 1, transform: "none" } },
        "fade-in": { "0%": { opacity: 0 }, "100%": { opacity: 1 } },
        shimmer: { "100%": { transform: "translateX(100%)" } },
      },
      animation: {
        "fade-up": "fade-up .5s cubic-bezier(.22,.61,.36,1) both",
        "fade-in": "fade-in .35s ease both",
      },
    },
  },
  plugins: [],
};
