import { useEffect, useRef } from "react";
import { useAuth } from "./auth/AuthContext";
import { Switch } from "./components/Switch";
import { Window } from "./components/Window";
import { AccountPage } from "./pages/AccountPage";
import { HomePage } from "./pages/HomePage";
import { LoginPage } from "./pages/LoginPage";
import { RegisterPage } from "./pages/RegisterPage";
import { useRoute } from "./router/useRoute";
import { useTheme } from "./theme/useTheme";

const NOT_FOUND_TITLE = "Página no encontrada";
const TITLES: Record<string, string> = {
  "/": "Bienvenido",
  "/registro": "Crear cuenta",
  "/entrar": "Iniciar sesión",
  "/cuenta": "Mi cuenta",
};

export function App() {
  const [path, navigate] = useRoute();
  const { token, signOut } = useAuth();
  const [theme, toggleTheme] = useTheme();

  function logOut() {
    signOut();
    navigate("/entrar");
  }

  let page;
  switch (path) {
    case "/":
      page = <HomePage />;
      break;
    case "/registro":
      page = <RegisterPage navigate={navigate} />;
      break;
    case "/entrar":
      page = <LoginPage navigate={navigate} />;
      break;
    case "/cuenta":
      page = <AccountPage navigate={navigate} />;
      break;
    default:
      page = (
        <Window title="Página no encontrada" titleId="notfound-title" level={1}>
          <p>
            <a href="#/">Volver al inicio</a>
          </p>
        </Window>
      );
  }

  // Al cambiar de pantalla: título de la pestaña y foco en el encabezado (no al cargar).
  const firstRender = useRef(true);
  useEffect(() => {
    document.title = `${TITLES[path] ?? NOT_FOUND_TITLE} · RetroGameLog`;
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    document.querySelector<HTMLElement>("main h1")?.focus();
  }, [path]);

  return (
    <div className="shell">
      <header className="topbar">
        <a href="#/" className="logo">
          RETROGAMELOG
        </a>
        <nav aria-label="Principal" className="nav">
          {token ? (
            <>
              <a href="#/cuenta">Mi cuenta</a>
              <button type="button" className="btn" onClick={logOut}>
                Cerrar sesión
              </button>
            </>
          ) : (
            <>
              <a href="#/entrar">Entrar</a>
              <a href="#/registro">Registrarse</a>
            </>
          )}
        </nav>
        <Switch
          label="Modo oscuro"
          checked={theme === "dark"}
          onChange={toggleTheme}
        />
      </header>
      <main className="page">{page}</main>
    </div>
  );
}
