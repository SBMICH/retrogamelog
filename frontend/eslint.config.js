// Configuración plana de ESLint: las reglas recomendadas de ESLint, typescript-eslint y
// eslint-plugin-react-hooks, sin ampliarlas. Solo se desactiva la regla nueva de React
// Compiler que se indica abajo.
import js from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
import { defineConfig } from "eslint/config";
import tseslint from "typescript-eslint";

export default defineConfig(
  { ignores: ["dist", "node_modules"] },
  js.configs.recommended,
  tseslint.configs.recommended,
  reactHooks.configs.flat.recommended,
  {
    rules: {
      // Desactivada: obligaría a reescribir la forma de cargar datos de casi todas las
      // pantallas (setState al empezar a cargar dentro de un efecto), con riesgo de cambiar
      // su comportamiento. Queda pendiente de un issue aparte.
      "react-hooks/set-state-in-effect": "off",
    },
  },
);
